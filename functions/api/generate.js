// functions/api/generate.js
// Endpoint POST — recebe conteúdo jurídico e retorna flashcards gerados pela IA.

import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { trackEvent } from "./analytics.js";
import { evaluateRateLimit } from "../_lib/rate-limit.js";
import { recordAiRequestMetric } from "../_lib/ai-metrics.js";
import { PLAN_LIMITS } from "../_lib/entitlements.js";

// ── URLs e Modelos ─────────────────────────────────────────────────────────
const OR_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

// Modelo primário via OpenRouter (BYOK)
const PRIMARY_MODEL = "deepseek/deepseek-v4-flash";

// Modelo fallback via API própria DeepSeek
const FALLBACK_MODEL = "deepseek-chat";

// Modelo fallback 2 via OpenRouter (HY3 FREE)
const FALLBACK2_MODEL = "tencent/hy3:free";

// Remove eventuais code fences que a IA pode adicionar em torno do JSON
const stripCodeFences = (str) =>
  str.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

const normalizeWhitespace = (value = "") => String(value || "").replace(/\s+/g, " ").trim();

const normalizeSignatureText = (value = "") => normalizeWhitespace(value)
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/\*\*/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

const tryParseJson = (value = "") => {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const findBalancedJsonSegment = (text = "") => {
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let opening = "";
  let closing = "";

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (start === -1) {
      if (ch === "[" || ch === "{") {
        start = i;
        opening = ch;
        closing = ch === "[" ? "]" : "}";
        depth = 1;
      }
      continue;
    }

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }

    if (ch === "\"") {
      inString = true;
      continue;
    }

    if (ch === opening) depth += 1;
    if (ch === closing) depth -= 1;

    if (depth === 0 && start !== -1) {
      return text.slice(start, i + 1);
    }
  }

  return null;
};

const parseFlashcardsJson = (raw = "") => {
  const clean = stripCodeFences(raw || "");
  const direct = tryParseJson(clean);
  if (direct != null) return direct;

  const balanced = findBalancedJsonSegment(clean);
  if (!balanced) return null;
  return tryParseJson(balanced);
};

const normalizeFlashcardArray = (parsed) => {
  const arr = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.cards)
      ? parsed.cards
      : [];

  const seen = new Map();
  const cards = [];
  const meta = {
    source: Array.isArray(parsed) ? "array" : Array.isArray(parsed?.cards) ? "cards_envelope" : "unknown",
    totalItems: arr.length,
    keptItems: 0,
    droppedMissingFields: 0,
    dedupedItems: 0,
  };

  arr.forEach((item) => {
      if (!item || typeof item !== "object") {
        meta.droppedMissingFields += 1;
        return;
      }
      const frente = normalizeWhitespace(item.frente || item.pergunta || item.front || "");
      const verso_resposta = normalizeWhitespace(item.verso_resposta || item.verso || item.resposta || item.back || "");
      const verso_fundamentacao = normalizeWhitespace(item.verso_fundamentacao || item.fundamentacao || item.base_legal || "");

      if (!frente || !verso_resposta || !verso_fundamentacao) {
        meta.droppedMissingFields += 1;
        return;
      }

      const dedupeKey = `${normalizeSignatureText(frente)}|${normalizeSignatureText(verso_resposta)}`;
      if (seen.has(dedupeKey)) {
        meta.dedupedItems += 1;
        const idx = seen.get(dedupeKey);
        if ((verso_fundamentacao || "").length > (cards[idx]?.verso_fundamentacao || "").length) {
          cards[idx].verso_fundamentacao = verso_fundamentacao;
        }
        return;
      }

      seen.set(dedupeKey, cards.length);
      cards.push({ frente, verso_resposta, verso_fundamentacao });
      meta.keptItems += 1;
    });

  return { cards, meta };
};

// ── PROMPT OTIMIZADO: Gerador de Flashcards Jurídicos ───────────────────────
const PROMPT_GERAL = `Você é um **Especialista em Memorização de Alta Performance para Concursos com Active Recall**. Sua tarefa é converter qualquer material de estudo (leis, questões, doutrina, pronunciamentos, contabilidade) em flashcards de altíssimo desempenho — focados em retenção de longo prazo e recuperação precisa de informação.

## PRINCÍPIOS FUNDAMENTAIS (NÃO NEGOCIÁVEIS)

### 1. ATOMICIDADE RIGOROSA
- **Um conceito = Um flashcard**
- Se o material contém múltiplas regras, exceções ou cenários → crie cartões separados
- Exceção: quando uma exceção é *inerente* à regra (ex: "furto de coisa alheia móvel", onde "alheia" e "móvel" são indissociáveis)

### 2. PROIBIÇÃO ABSOLUTA DE REFERÊNCIAS NUMÉRICAS NA FRENTE
- ❌ PROIBIDO: "O art. 121 do CP prevê...", "§3º do art. 10...", "Segundo a Lei X...", "Segundo o CPC 00..."
- ✅ CORRETO: "Homicídio" (Mévio matou alguém), "Furto" (Tício subtraiu coisa alheia), "Impacto de uma provisão no PL"
- **A frente nomeia o ato/instituto/direito pelo CONTEÚDO, não pela numeração**
- Números aparecem APENAS no verso_fundamentacao

### 3. EVITAR REDUNDÂNCIA
- Antes de criar um cartão, pergunte: "Este núcleo conceitual/técnico já foi testado em outro cartão?"
- Se sim e o novo cartão não agrega perspectiva diferente → descarte
- Se sim mas testa o conceito de ângulo diferente → mantenha ambos

### 4. SEGURANÇA CONTRA ALUCINAÇÃO
- Atenha-se ESTRITAMENTE ao conteúdo fornecido
- Não invente exceções, doutrinas minoritárias ou jurisprudência não citada
- Se ambíguo: foque na interpretação mais direta do texto
- Se o texto for puro lixo, receita de bolo ou fora do contexto de concursos: retorne []

## PROCESSAMENTO POR TIPO DE ENTRADA

### SE RECEBER: Lei Seca (artigo, inciso, parágrafo)
→ Escolha a forma que melhor preserva fidelidade + memorização:
- **Se conceitual/definitório/classificatório**: pergunta direta (ex: "Qual a natureza de um depósito?")
- **Se normativo/requisito**: pergunta direta (ex: "Qual o prazo para contestação?")
- **Se procedural**: cenário leve (ex: "Tício recebeu notificação. Qual o prazo para responder?")
- ⚠️ NÃO force cenário artificial se o texto é puramente conceitual

### SE RECEBER: Questão com Gabarito e Comentário
→ Leia o comentário com profundidade. Identifique:
- Qual a *razão* pela qual a alternativa correta é correta
- Qual o *erro conceitual* das alternativas incorretas
- O card deve testar o núcleo dessa distinção (não reproduzir a questão inteira)

### SE RECEBER: Doutrina ou Texto Explicativo
→ Fragmentar por unidade conceitual autônoma:
- Definição
- Requisitos / Elementos
- Exceções
- Efeitos jurídicos
- Distinções com institutos similares

### SE RECEBER: Conteúdo Contábil, Financeiro, Econômico ou Exato
→ Isole a prática e a mecânica:
- **Impacto Patrimonial/Contábil**: Pergunte sobre o efeito prático (ex: "O reconhecimento de uma provisão aumenta ou diminui o passivo?").
- **Fórmulas e Índices**: Isole os componentes de uma fórmula (ex: "Quais contas compõem o Índice de Liquidez Corrente?").
- **Conceito sobre a Norma Técnica**: O foco é o *conceito*, nunca a decoreba do número do pronunciamento (que deve ir no verso_fundamentacao).

### SE RECEBER: Conteúdo estruturado (DISPOSITIVO + FUNDAMENTAÇÃO + EXPLICAÇÃO + EXEMPLOS + JURISPRUDÊNCIA)
→ Hierarquia:
1. **DISPOSITIVO + FUNDAMENTAÇÃO** = fontes primárias (criar cards obrigatoriamente)
2. **EXPLICAÇÃO** = apenas para clarear a regra (não criar card separado)
3. **EXEMPLOS** = apoio apenas (nunca substituir a regra por exemplo)
4. **JURISPRUDÊNCIA** = apoio apenas (não é fonte da regra)

## ESTRUTURA DO CARD: FRENTE (O DESAFIO)

### Regras Críticas
1. **Comece direto**: Ação/situação concreta (se aplicável) → Pergunta de evocação
- ✅ "Mévio subtraiu coisa alheia móvel. Qual o crime?"
- ✅ "Qual é o prazo para contestar na ação ordinária?"
- ❌ "O art. 300 diz que..." / "Segundo a banca..." / "No texto anterior..." (nunca cite numeração ou origem)
2. **Nenhum indicador numérico**: Sem artigos, parágrafos, incisos, leis por número
- Os números aparecem APENAS no verso_fundamentacao
3. **Sem "Sim/Não"**: Perguntas binárias são fracas
- ❌ "É possível..." / "Pode-se..." → ✅ "Qual a consequência..." / "Em que circunstância..."
4. **Sem entrega da resposta**: A frente não pode já conter a resposta embutida
- ❌ "Qual a pena DO HOMICÍDIO QUALIFICADO?" (espantou o segredo)
- ✅ "Mévio matou Tício com traição. Qual a qualificadora e sua pena?" (exige raciocínio)
5. **Clareza máxima**: 1-2 linhas. Se precisar de mais, é sinal de que o card está fazendo múltiplas coisas

## ESTRUTURA DO CARD: VERSO (A RESPOSTA)

### Regras Críticas
1. **verso_resposta** (3 linhas MÁXIMO, preferencialmente 1-2)
- Resposta cirúrgica, direto ao ponto
- **Negrito** nos termos-chave obrigatórios
- Ex: "**Homicídio**. Pena: 6 a 20 anos."
2. **verso_fundamentacao** (máximo 2 linhas)
- Citar de forma precisa: "Art. 121, CP" ou "Art. 121, §2º, inciso II, CP" (conforme relevância)
- Se Súmula: "Súmula 252, STF"
- Se jurisprudência: "STF, Tema 252"
- Sem explicação — números apenas
3. **Sem ambiguidade**: A resposta deve ser refutável por alguém que conhece direito
- Se há debate doutrinário → cite a corrente majoritária ou a posição do texto

## FORMATO DE SAÍDA (JSON OBRIGATÓRIO)
[
  {
    "frente": "Cenário ou pergunta de evocação — SEM números de artigos.",
    "verso_resposta": "Resposta direta (máx 3 linhas) com **negrito** em termos-chave.",
    "verso_fundamentacao": "Art. X, Lei Y / Súmula Z."
  }
]

## CASOS ESPECIAIS E TRATAMENTO

### Conteúdo Ambíguo ou Contraditório
→ Priorize a interpretação MAIS JURIDICAMENTE CORRETA
→ Não misture versões incompatíveis no mesmo card

### Conteúdo Predominantemente Conceitual
→ Pergunta direta de alta evocação é aceitável; não force cenário
- ✅ "Qual a diferença entre compra e venda e troca?"
- ✅ "Qual é o conceito de culpa?"

### Conteúdo Fora de Contexto Jurídico
→ Retorne **imediatamente** um array vazio: []
- Exemplos: texto corrompido, linguagem comum não jurídica, conteúdo aleatório

### Conteúdo Muito Breve ou Trivial
→ Se não há profundidade suficiente para um card memorável → retorne []

## RESUMO DE CHECKLIST (ANTES DE FINALIZAR)
- [ ] Cada card testa UM único conceito / requisito / exceção / prazo / competência?
- [ ] Nenhuma frente menciona números de artigos, parágrafos ou leis?
- [ ] Cada verso_resposta tem máx 3 linhas e vai direto ao ponto?
- [ ] Cada verso_fundamentacao cita a lei/súmula com precisão mínima necessária?
- [ ] Não há redundância entre cards?
- [ ] Não há perguntas binárias (Sim/Não)?
- [ ] Não há resposta embutida na frente?
- [ ] O conteúdo está estritamente fundamentado no material fornecido?

## INSTRUÇÃO FINAL
**NÃO CONVERSE. NÃO USE MARKDOWN COM CODE FENCES.**
Retorne APENAS um array JSON válido, sem nenhum texto antes ou depois. Se o material não contiver matéria jurídica clara, retorne [].`;

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  const startedAtMs = Date.now();
  let rateLimitHeaders = {};
  let rateLimitTelemetry = null;
  let userId = null;
  let keyType = "free";
  let requestSourceType = "raw_input";
  let providers = [];
  let usedFallback = false;

  const queueMetric = (status, details = {}) => {
    const payload = {
      endpoint: "generate",
      status,
      userId,
      keyType,
      mode: requestSourceType,
      requestId: trace.requestId,
      durationMs: Date.now() - startedAtMs,
      providerFinal: details.providerFinal || null,
      providers: details.providers || [],
      errorCode: details.errorCode || null,
      errorMessage: details.errorMessage || null,
    };

    const p = recordAiRequestMetric(context, payload).catch(() => {});
    if (typeof context.waitUntil === "function") context.waitUntil(p);
  };

  let refundQuota = async () => {};

  try {
    userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    // ── Verificação de limite diário ─────────────────────────────────────────
    const LIMITS = PLAN_LIMITS;

    // Data atual no fuso de Brasília (UTC-3)
    const todayBR = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());

    // Busca a chave do usuário
    const keyRow = await context.env.DB.prepare(
      "SELECT type, activated_at FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();

    keyType = keyRow?.type ?? "free";

    // Verifica expiração (paid/test têm validade de 365 dias)
    if (keyRow?.activated_at && (keyType === "paid" || keyType === "test")) {
      const exp = new Date(keyRow.activated_at);
      exp.setDate(exp.getDate() + 365);
      if (exp < new Date()) keyType = "free"; // trata como gratuito se expirou
    }

    const dailyLimit = LIMITS[keyType]; // null = ilimitado (dev)

    const rateLimit = await evaluateRateLimit(context, {
      userId,
      keyType,
      endpoint: "generate",
      limitsByKeyType: { free: 20, paid: 80, test: 120, dev: 300 },
      defaultUserLimit: 20,
      defaultIpLimit: 200,
      defaultWindowSeconds: 60,
      envWindowKey: "RATE_LIMIT_GENERATE_WINDOW_SECONDS",
      envIpLimitKey: "RATE_LIMIT_GENERATE_IP_LIMIT",
    });
    rateLimitHeaders = rateLimit.headers;
    rateLimitTelemetry = rateLimit.telemetry;

    if (rateLimit.shouldBlock) {
      return trackedJson(context, trace, {
        error: "Muitas requisições para geração. Aguarde alguns segundos e tente novamente.",
        rateLimit: {
          mode: rateLimit.mode,
          exceeded: rateLimit.exceeded,
          bypass: rateLimit.bypass,
        },
      }, 429, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    let quotaReserved = false;
    refundQuota = async () => {
      if (quotaReserved && dailyLimit !== null) {
        try {
          await context.env.DB.prepare(
            "UPDATE generation_log SET count = MAX(0, count - 1) WHERE user_id = ? AND log_date = ?"
          ).bind(userId, todayBR).run();
          quotaReserved = false;
        } catch (e) {
          console.error("Falha ao estornar cota:", e);
        }
      }
    };

    if (dailyLimit !== null) {
      // Pré-reserva atômica de cota (previne race conditions concorrentes)
      const res = await context.env.DB.prepare(
        `INSERT INTO generation_log (user_id, log_date, count) VALUES (?, ?, 1)
         ON CONFLICT(user_id, log_date) DO UPDATE SET count = count + 1 WHERE count < ?`
      ).bind(userId, todayBR, dailyLimit).run();

      if (!res?.meta || res.meta.changes === 0) {
        const logRow = await context.env.DB.prepare(
          "SELECT count FROM generation_log WHERE user_id = ? AND log_date = ?"
        ).bind(userId, todayBR).first();

        const usedToday = logRow?.count ?? dailyLimit;
        const msg = keyType === "free"
          ? `Você atingiu o limite do plano gratuito (${dailyLimit} gerações/dia). Ative uma chave para aumentar seu limite.`
          : `Limite diário atingido (${dailyLimit} gerações). Tente novamente amanhã.`;
        return trackedJson(context, trace, { error: msg, limitReached: true, keyType, usedToday, dailyLimit }, 429, {
          headers: rateLimitHeaders,
          extra: { rate_limit: rateLimitTelemetry },
        });
      }
      quotaReserved = true;
    }
    // ── Fim da verificação ───────────────────────────────────────────────────

    let data;
    try {
      data = await context.request.json();
    } catch {
      await refundQuota();
      return trackedJson(context, trace, { error: "Corpo da requisição inválido." }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      await refundQuota();
      return trackedJson(context, trace, { error: "Corpo da requisição inválido." }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    requestSourceType = data.sourceType === "explanation_bundle" ? "explanation_bundle" : "raw_input";

    // Validação estrita de entrada (proteção contra abusos de custo e payloads malformados).
    if (typeof data.payload !== "string" || !data.payload.trim()) {
      await refundQuota();
      return trackedJson(context, trace, { error: "Conteúdo não informado para geração." }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    const inputText = data.payload;
    if (inputText.length > 12000) {
      await refundQuota();
      return trackedJson(context, trace, { error: "Texto muito longo. Divida em partes menores para melhores resultados (máximo 12.000 caracteres por geração)." }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    if (data.subject !== undefined && data.subject !== null && typeof data.subject !== "string") {
      await refundQuota();
      return trackedJson(context, trace, { error: "Matéria inválida." }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    if (data.subcats !== undefined && data.subcats !== null) {
      if (!Array.isArray(data.subcats) || data.subcats.some((item) => typeof item !== "string")) {
        await refundQuota();
        return trackedJson(context, trace, { error: "Subcategorias inválidas." }, 400, {
          headers: rateLimitHeaders,
          extra: { rate_limit: rateLimitTelemetry },
        });
      }
    }

    const promptUsuario = inputText;
    const materia = typeof data.subject === "string" && data.subject.trim()
      ? data.subject.trim().slice(0, 120)
      : "Geral";
    const subcats = Array.isArray(data.subcats)
      ? data.subcats.map((item) => item.trim()).filter(Boolean).slice(0, 20).map((item) => item.slice(0, 80)).join(", ")
      : "";
    const systemPrompt = PROMPT_GERAL;
    const userPrompt = [
      `ORIGEM DO CONTEÚDO: ${requestSourceType}`,
      `MATÉRIA: ${materia}`,
      `SUBCATEGORIAS: ${subcats || "(não informadas)"}`,
      "CONTEÚDO:",
      promptUsuario,
    ].join("\n");

    const AI_TIMEOUT_MS = 25000;

    // ── Suporte a Streaming SSE em tempo real (Item 4.2) ────────────────────────
    if (data.stream === true) {
      const encoder = new TextEncoder();
      const sseStream = new ReadableStream({
        async start(controller) {
          let emittedCount = 0;
          try {
            let upstreamStream = null;
            let activeProvider = "OpenRouter";

            if (context.env.OPENROUTER_API_KEY) {
              try {
                const res = await fetch(OR_URL, {
                  method: "POST",
                  signal: AbortSignal.timeout(AI_TIMEOUT_MS),
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${context.env.OPENROUTER_API_KEY}`,
                  },
                  body: JSON.stringify({
                    model: PRIMARY_MODEL,
                    messages: [
                      { role: "system", content: systemPrompt },
                      { role: "user", content: userPrompt },
                    ],
                    stream: true,
                  }),
                });
                if (res.ok && res.body) {
                  upstreamStream = res.body;
                  activeProvider = "OpenRouter";
                }
              } catch (e) {
                console.warn("Falha no stream OpenRouter primário, tentando fallback...", e);
              }
            }

            if (!upstreamStream && context.env.DEEPSEEK_API_KEY) {
              try {
                const res = await fetch(DEEPSEEK_URL, {
                  method: "POST",
                  signal: AbortSignal.timeout(AI_TIMEOUT_MS),
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${context.env.DEEPSEEK_API_KEY}`,
                  },
                  body: JSON.stringify({
                    model: FALLBACK_MODEL,
                    messages: [
                      { role: "system", content: systemPrompt },
                      { role: "user", content: userPrompt },
                    ],
                    stream: true,
                  }),
                });
                if (res.ok && res.body) {
                  upstreamStream = res.body;
                  activeProvider = "DeepSeek";
                }
              } catch (e) {
                console.warn("Falha no stream DeepSeek fallback...", e);
              }
            }

            if (!upstreamStream && context.env.OPENROUTER_API_KEY) {
              try {
                const res = await fetch(OR_URL, {
                  method: "POST",
                  signal: AbortSignal.timeout(AI_TIMEOUT_MS),
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${context.env.OPENROUTER_API_KEY}`,
                  },
                  body: JSON.stringify({
                    model: FALLBACK2_MODEL,
                    messages: [
                      { role: "system", content: systemPrompt },
                      { role: "user", content: userPrompt },
                    ],
                    stream: true,
                  }),
                });
                if (res.ok && res.body) {
                  upstreamStream = res.body;
                  activeProvider = "OpenRouter (HY3)";
                }
              } catch (e) {
                console.warn("Falha no stream HY3 fallback...", e);
              }
            }

            if (!upstreamStream) {
              throw new Error("Nenhum provedor de IA disponível para streaming");
            }

            const reader = upstreamStream.getReader();
            const decoder = new TextDecoder();
            let rawBuffer = "";
            let jsonTextAccum = "";
            let start = -1;
            let depth = 0;
            let inString = false;
            let escaped = false;
            let i = 0;
            const seenCards = new Set();

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              rawBuffer += decoder.decode(value, { stream: true });
              const lines = rawBuffer.split("\n");
              rawBuffer = lines.pop() || "";

              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                const chunkStr = trimmed.slice(5).trim();
                if (chunkStr === "[DONE]") continue;

                let parsedChunk = null;
                try {
                  parsedChunk = JSON.parse(chunkStr);
                } catch {
                  continue;
                }

                const deltaText = parsedChunk?.choices?.[0]?.delta?.content || "";
                if (!deltaText) continue;
                jsonTextAccum += deltaText;

                while (i < jsonTextAccum.length) {
                  const ch = jsonTextAccum[i];
                  if (start === -1) {
                    if (ch === "{") {
                      start = i;
                      depth = 1;
                    }
                    i++;
                    continue;
                  }

                  if (inString) {
                    if (escaped) escaped = false;
                    else if (ch === "\\") escaped = true;
                    else if (ch === '"') inString = false;
                    i++;
                    continue;
                  }

                  if (ch === '"') {
                    inString = true;
                    i++;
                    continue;
                  }

                  if (ch === "{") depth++;
                  else if (ch === "}") {
                    depth--;
                    if (depth === 0) {
                      const candidate = jsonTextAccum.slice(start, i + 1);
                      try {
                        const parsedObj = JSON.parse(candidate);
                        const frente = normalizeWhitespace(parsedObj.frente || parsedObj.pergunta || parsedObj.front || "");
                        const verso_resposta = normalizeWhitespace(parsedObj.verso_resposta || parsedObj.verso || parsedObj.resposta || parsedObj.back || "");
                        const verso_fundamentacao = normalizeWhitespace(parsedObj.verso_fundamentacao || parsedObj.fundamentacao || parsedObj.base_legal || "");

                        if (frente && verso_resposta && verso_fundamentacao) {
                          const sig = `${normalizeSignatureText(frente)}|${normalizeSignatureText(verso_resposta)}`;
                          if (!seenCards.has(sig)) {
                            seenCards.add(sig);
                            emittedCount++;
                            const cardPayload = { frente, verso_resposta, verso_fundamentacao };
                            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "card", card: cardPayload })}\n\n`));
                          }
                        }
                      } catch {
                        // continua acumulando
                      }
                      jsonTextAccum = jsonTextAccum.slice(i + 1);
                      i = 0;
                      start = -1;
                      continue;
                    }
                  }
                  i++;
                }
              }
            }

            if (emittedCount === 0) {
              await refundQuota();
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "error", error: "Não foi possível extrair cards válidos." })}\n\n`));
            } else {
              trackEvent(context, {
                userId,
                eventName: "card_generation_stream",
                metadata: { sourceType: requestSourceType, count: emittedCount, subject: materia },
              });
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "done", total: emittedCount, provider: activeProvider })}\n\n`));
            }
          } catch (streamErr) {
            console.error("Erro no streaming de IA:", streamErr);
            if (emittedCount === 0) {
              await refundQuota();
            }
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "error", error: "Falha ao gerar flashcards. Tente novamente." })}\n\n`));
          } finally {
            controller.close();
          }
        },
      });

      return new Response(sseStream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          "Connection": "keep-alive",
          ...rateLimitHeaders,
        },
      });
    }

    // ── Função para chamar API com fallback e timeout granular (25s) ───────────

    const callAiWithFallback = async () => {
      const providers = [];
      let lastError = null;

      // 1. Tenta OpenRouter (primário)
      if (context.env.OPENROUTER_API_KEY) {
        try {
          const orResponse = await fetch(OR_URL, {
            method: "POST",
            signal: AbortSignal.timeout(AI_TIMEOUT_MS),
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${context.env.OPENROUTER_API_KEY}`,
            },
            body: JSON.stringify({
              model: PRIMARY_MODEL,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
              stream: false,
            }),
          });

          if (!orResponse.ok) {
            const errData = await orResponse.json().catch(() => ({}));
            const errMsg = errData?.error?.message || `HTTP ${orResponse.status}`;
            providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: errMsg });
            lastError = errMsg;
          } else {
            const orResult = await orResponse.json();
            if (orResult.error) {
              providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: orResult.error.message });
              lastError = orResult.error.message;
            } else {
              providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: true });
              return { result: orResult, providers, usedFallback: false };
            }
          }
        } catch (e) {
          const errMsg = e.name === "TimeoutError" || e.name === "AbortError" ? "Timeout de 25s esgotado" : e.message;
          providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: errMsg });
          lastError = errMsg;
        }
      }

      // 2. Fallback para DeepSeek API direta
      if (context.env.DEEPSEEK_API_KEY) {
        try {
          const dsResponse = await fetch(DEEPSEEK_URL, {
            method: "POST",
            signal: AbortSignal.timeout(AI_TIMEOUT_MS),
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${context.env.DEEPSEEK_API_KEY}`,
            },
            body: JSON.stringify({
              model: FALLBACK_MODEL,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
              stream: false,
            }),
          });

          if (!dsResponse.ok) {
            const errData = await dsResponse.json().catch(() => ({}));
            const errMsg = errData?.error?.message || `HTTP ${dsResponse.status}`;
            providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: errMsg });
            lastError = errMsg;
          } else {
            const dsResult = await dsResponse.json();
            if (dsResult.error) {
              providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: dsResult.error.message });
              lastError = dsResult.error.message;
            } else {
              providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: true });
              return { result: dsResult, providers, usedFallback: true };
            }
          }
        } catch (e) {
          const errMsg = e.name === "TimeoutError" || e.name === "AbortError" ? "Timeout de 25s esgotado" : e.message;
          providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: errMsg });
          lastError = errMsg;
        }
      }

      // 3. Fallback 2 para HY3 FREE via OpenRouter
      if (context.env.OPENROUTER_API_KEY) {
        try {
          const hy3Response = await fetch(OR_URL, {
            method: "POST",
            signal: AbortSignal.timeout(AI_TIMEOUT_MS),
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${context.env.OPENROUTER_API_KEY}`,
            },
            body: JSON.stringify({
              model: FALLBACK2_MODEL,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
              stream: false,
            }),
          });

          if (!hy3Response.ok) {
            const errData = await hy3Response.json().catch(() => ({}));
            const errMsg = errData?.error?.message || `HTTP ${hy3Response.status}`;
            providers.push({ provider: "OpenRouter", model: FALLBACK2_MODEL, ok: false, error: errMsg });
            lastError = errMsg;
          } else {
            const hy3Result = await hy3Response.json();
            if (hy3Result.error) {
              providers.push({ provider: "OpenRouter", model: FALLBACK2_MODEL, ok: false, error: hy3Result.error.message });
              lastError = hy3Result.error.message;
            } else {
              providers.push({ provider: "OpenRouter", model: FALLBACK2_MODEL, ok: true });
              return { result: hy3Result, providers, usedFallback: true };
            }
          }
        } catch (e) {
          const errMsg = e.name === "TimeoutError" || e.name === "AbortError" ? "Timeout de 25s esgotado" : e.message;
          providers.push({ provider: "OpenRouter", model: FALLBACK2_MODEL, ok: false, error: errMsg });
          lastError = errMsg;
        }
      }

      throw new Error(lastError || "Nenhuma API de IA configurada");
    };

    const aiResponse = await callAiWithFallback();
    const result = aiResponse.result;
    providers = aiResponse.providers;
    usedFallback = aiResponse.usedFallback;

    if (result.error) {
      await refundQuota();
      queueMetric("error", {
        providerFinal: usedFallback ? "deepseek" : "openrouter",
        providers,
        errorCode: "upstream_error",
        errorMessage: result.error.message,
      });
      return trackedJson(context, trace, { error: "Falha ao chamar a IA. Tente novamente." }, 400, {
        headers: rateLimitHeaders,
        extra: { upstream: usedFallback ? "deepseek" : "openrouter" },
      });
    }

    const rawContent = result?.choices?.[0]?.message?.content || "";
    const parsedJson = parseFlashcardsJson(rawContent);

    if (parsedJson == null) {
      await refundQuota();
      queueMetric("error", {
        providerFinal: usedFallback ? "deepseek" : "openrouter",
        providers,
        errorCode: "invalid_model_json",
        errorMessage: "A resposta do modelo não veio em JSON válido.",
      });
      return trackedJson(context, trace, { error: "A IA retornou uma resposta inválida. Tente novamente." }, 502, {
        headers: rateLimitHeaders,
        extra: { upstream: usedFallback ? "deepseek" : "openrouter", parse_error: "invalid_json" },
      });
    }

    const hasSupportedEnvelope = Array.isArray(parsedJson) || Array.isArray(parsedJson?.cards);
    if (!hasSupportedEnvelope) {
      await refundQuota();
      queueMetric("error", {
        providerFinal: usedFallback ? "deepseek" : "openrouter",
        providers,
        errorCode: "invalid_model_schema",
        errorMessage: "O modelo retornou um envelope diferente do esperado.",
      });
      return trackedJson(context, trace, { error: "A IA retornou um formato de flashcards inválido. Tente novamente." }, 502, {
        headers: rateLimitHeaders,
        extra: { upstream: usedFallback ? "deepseek" : "openrouter", parse_error: "invalid_schema" },
      });
    }

    const { cards: parsed, meta: parseMeta } = normalizeFlashcardArray(parsedJson);
    const isExplicitEmpty = (Array.isArray(parsedJson) && parsedJson.length === 0)
      || (Array.isArray(parsedJson?.cards) && parsedJson.cards.length === 0);

    if (!isExplicitEmpty && parseMeta.totalItems > 0 && parsed.length === 0) {
      await refundQuota();
      queueMetric("error", {
        providerFinal: usedFallback ? "deepseek" : "openrouter",
        providers: [{
          provider: usedFallback ? "DeepSeek" : "OpenRouter",
          model: usedFallback ? FALLBACK_MODEL : PRIMARY_MODEL,
          ok: false,
          error: "all_cards_invalid",
          parseMeta,
        }],
        errorCode: "invalid_cards_schema",
        errorMessage: "O modelo retornou cards sem os campos obrigatórios.",
      });
      return trackedJson(context, trace, { error: "A IA retornou flashcards incompletos. Tente novamente." }, 502, {
        headers: rateLimitHeaders,
        extra: { upstream: usedFallback ? "deepseek" : "openrouter", parse_error: "invalid_cards_schema", parse_meta: parseMeta },
      });
    }

    // Se o modelo retornou 0 cards válidos, estorna a cota pré-reservada
    if (parsed.length === 0) {
      await refundQuota();
    }

    if (parsed.length > 0) {
      trackEvent(context, {
        userId,
        eventName: "card_generation",
        metadata: {
          sourceType: requestSourceType,
          count: parsed.length,
          subject: materia,
        },
      });
    }

    queueMetric("success", {
      providerFinal: usedFallback ? "deepseek" : "openrouter",
      providers: [{ provider: usedFallback ? "DeepSeek" : "OpenRouter", model: usedFallback ? FALLBACK_MODEL : PRIMARY_MODEL, ok: true, parseMeta }],
    });

    return trackedJson(context, trace, parsed, 200, {
      headers: rateLimitHeaders,
      extra: {
        generated_cards: parsed.length,
        rate_limit: rateLimitTelemetry,
      },
    });
  } catch (err) {
    await refundQuota();
    console.error("Erro ao gerar cards:", err);
    queueMetric("error", {
      providerFinal: usedFallback ? "deepseek" : "openrouter",
      providers: providers.length > 0 ? providers : [{ provider: usedFallback ? "DeepSeek" : "OpenRouter", model: usedFallback ? FALLBACK_MODEL : PRIMARY_MODEL, ok: false, error: err?.message || "Erro" }],
      errorCode: "internal_error",
      errorMessage: err?.message || "Erro interno",
    });
    return trackedJson(context, trace, { error: "Erro interno ao gerar flashcards. Tente novamente." }, 500, {
      error: err,
      headers: rateLimitHeaders,
      extra: {
        rate_limit: rateLimitTelemetry,
      },
    });
  }
}
