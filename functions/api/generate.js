// functions/api/generate.js
// Endpoint POST — recebe conteúdo de estudo para concursos e retorna flashcards gerados pela IA.

import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { trackEvent } from "./analytics.js";
import { evaluateRateLimit } from "../_lib/rate-limit.js";
import { recordAiRequestMetric } from "../_lib/ai-metrics.js";
import { resolveUserEntitlements } from "../_lib/entitlements.js";

// ── URLs e Modelos ─────────────────────────────────────────────────────────
const OR_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

// Modelo primário via OpenRouter
const PRIMARY_MODEL = "deepseek/deepseek-v4-flash";

// Modelo fallback via API própria DeepSeek
const FALLBACK_MODEL = "deepseek-chat";

// Modelo fallback 2 via OpenRouter (exclusivo para plano free)
const FALLBACK2_MODEL = "tencent/hy3:free";

const MAX_TOKENS_OUTPUT = 4096;
const AI_TIMEOUT_MS = 25000;

const VALID_STUDY_MODES = new Set([
  "padrao",
  "lei_seca",
  "jurisprudencia",
  "caderno_erros",
  "cebraspe",
]);

const VALID_CARD_TIPOS = new Set(["basic", "cloze", "certo_errado"]);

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

const CLOZE_PATTERN = /\{\{c\d+::.+?\}\}/;

function resolveNormalizedTipo(rawTipo, frente, versoResposta, studyMode) {
  const candidate = typeof rawTipo === "string" ? rawTipo.trim().toLowerCase() : "";
  if (VALID_CARD_TIPOS.has(candidate)) {
    if (candidate === "basic" && CLOZE_PATTERN.test(frente)) return "cloze";
    return candidate;
  }
  if (studyMode === "cebraspe" || /^\*{0,2}(CERTO|ERRADO)\b/i.test(versoResposta)) {
    return "certo_errado";
  }
  if (CLOZE_PATTERN.test(frente)) {
    return "cloze";
  }
  return "basic";
}

const normalizeFlashcardArray = (parsed, studyMode = "padrao") => {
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
    const verso_fundamentacao = normalizeWhitespace(
      item.verso_fundamentacao || item.fundamentacao || item.base_legal || item.fonte || ""
    );

    if (!frente || !verso_resposta || !verso_fundamentacao) {
      meta.droppedMissingFields += 1;
      return;
    }

    const tipo = resolveNormalizedTipo(item.tipo || item.type || item.cardType, frente, verso_resposta, studyMode);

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
    cards.push({ frente, verso_resposta, verso_fundamentacao, tipo });
    meta.keptItems += 1;
  });

  return { cards, meta };
};

// ── PROMPT OTIMIZADO: Gerador de Flashcards para Concursos Públicos ─────────
const PROMPT_GERAL = `Você é um **Especialista em Memorização de Alta Performance para Concursos Públicos e Exame de Ordem com Active Recall**. Sua tarefa é converter qualquer material de estudo multidisciplinar — Direito, Jurisprudência (STF/STJ), Língua Portuguesa, Raciocínio Lógico/Matemática/Estatística, Tecnologia da Informação, Contabilidade, Administração Pública/Geral, Economia e conhecimentos específicos de editais — em flashcards atômicos de altíssimo desempenho.

## PRINCÍPIOS FUNDAMENTAIS (NÃO NEGOCIÁVEIS)

### 1. ATOMICIDADE RIGOROSA
- **Um conceito = Um flashcard**
- Se o material contém múltiplas regras, exceções, requisitos ou casos → crie cartões separados.
- Exceção: quando elementos forem indissociáveis no enunciado da regra (ex: "coisa alheia móvel" no furto).

### 2. PROIBIÇÃO DE COLAS NUMÉRICAS NA FRENTE
- ❌ PROIBIDO começar ou entregar a numeração na frente: "O art. 121 do CP prevê...", "A Súmula 473 diz...", "Segundo o CPC 25..."
- ✅ CORRETO: nomeie o instituto, fenômeno, conceito, regra gramatical ou situação prática pelo CONTEÚDO.
- Referências numéricas (artigos, incisos, súmulas, temas, normas técnicas ou fórmulas) ficam no \`verso_fundamentacao\`.

### 3. EVITAR REDUNDÂNCIA
- Não crie dois cards testando exatamente o mesmo núcleo conceitual sob redação parecida.
- Mantenha apenas se testarem ângulos distintos (ex: regra geral vs exceção relevante).

### 4. FIDELIDADE ESTRITA (ZERO ALUCINAÇÃO)
- Atenha-se ESTRITAMENTE ao material fornecido e aos institutos consolidados nele referenciados.
- Não invente artigos, números de súmulas, exceções doutrinárias ou prazos não respaldados no texto.
- Retorne \`[]\` SOMENTE se o texto for corrompido, ininteligível ou completamente desprovido de conteúdo estudável/conceitual.

## PROCESSAMENTO POR TIPO DE MATERIAL

### Lei Seca (artigos, incisos, parágrafos, prazos, competências)
- Isole prazos, quóruns, percentuais, conectivos restritivos (**e** / **ou**, **poderá** / **deverá**), ressalvas (**salvo**, **exceto**, **vedado**) e repartições de competência.
- Prefira pergunta direta ou cenário prático enxuto quando houver sujeito/procedimento.

### Jurisprudência (Súmulas, Teses de Repercussão Geral STF, Recursos Repetitivos STJ, Informativos)
- **FONTE PRIMÁRIA DE COBRANÇA:** sempre gere cards dedicados quando houver entendimento sumulado, tese vinculante ou julgado informativo no material.
- Foque na *ratio decidendi*, requisitos cumulativos/alternativos, exceções fixadas pelo tribunal e eventual distinção (*distinguishing*) ou superação (*overruling*).

### Questão com Gabarito e Comentário / Caderno de Erros
- Identifique a razão exata de a alternativa correta estar certa e o erro conceitual das alternativas incorretas.
- O card deve testar o núcleo dessa distinção (não copie o enunciado extenso da questão).

### Português, Redação Oficial, TI, Contabilidade, Administração, Economia e Exatas (RLM/Matemática/Estatística)
- **Língua Portuguesa:** isole regras de regência, crase, concordância, pontuação, semântica de conectivos e colocação pronominal.
- **TI / Exatas / Contabilidade / Economia / Administração:** isole efeitos práticos, fórmulas (use \`$...$\` ou \`$$...$$\` em LaTeX quando útil), complexidade/protocolos/comandos, lançamentos contábeis e classificações doutrinárias.

## ESTRUTURA DO CARD

### \`frente\` (O Desafio)
1. **Direto ao ponto:** 1 a 2 linhas claras.
2. **Sem perguntas "Sim/Não":** prefira "Qual a consequência...", "Em que hipótese...", "Qual a regra...".
3. **Sem entregar a resposta** dentro da própria pergunta.

### \`verso_resposta\` (A Resposta)
1. **Máximo 3 linhas** (preferencialmente 1-2), cirúrgica e inequívoca.
2. Use **negrito** nos termos-chave obrigatórios.

### \`verso_fundamentacao\` (Obrigatório em todo card)
1. **Máximo 2 linhas** com a fonte objetiva correspondente à disciplina:
   - Jurídico / Lei Seca: \`"Art. 121, § 2º, II, CP"\` ou \`"Art. 37, XXI, CF/88"\`
   - Jurisprudência: \`"Súmula 473, STF"\` ou \`"STF, Tema 252"\` ou \`"STJ, REsp Repetitivo / Info 790"\`
   - Português / TI / Contabilidade / Exatas / Demais áreas: indique a regra, norma ou fórmula concisa (ex: \`"Regência verbal — verbo assistir (sentido de presenciar) é VTI"\`, \`"CPC 25 (IAS 37) — Provisões"\`, \`"RLM — Negação de p → q equivale a p ∧ ~q"\`, \`"Redes — Protocolo DNS (porta 53, UDP/TCP)"\`).

## FORMATO DE SAÍDA (JSON OBRIGATÓRIO)
[
  {
    "frente": "Pergunta ou desafio objetivo (sem colas numéricas).",
    "verso_resposta": "Resposta direta (máx 3 linhas) com **negrito** nos termos-chave.",
    "verso_fundamentacao": "Base legal, súmula/tema, regra gramatical, norma técnica ou fórmula."
  }
]

## INSTRUÇÃO FINAL
**NÃO CONVERSE. NÃO USE CODE FENCES (\`\`\`json).**
Retorne APENAS um array JSON válido, sem texto antes ou depois. Se o material for lixo/ilegível ou trivial sem conteúdo estudável, retorne [].`;

const STUDY_MODE_INSTRUCTIONS = {
  padrao: "",
  lei_seca: `

## MODO ATIVO: LEI SECA / CLOZE
- Priorize fidelidade literal aos termos que bancas alteram em prova: prazos, quóruns, idades, percentuais, competências (privativa/exclusiva/concorrente/comum), verbos deônticos (**deverá** vs **poderá**) e exceções (**salvo**, **exceto**, **vedado**, **ressalvado**).
- Quando a memorização exata da expressão legal for mais eficiente que pergunta aberta, utilize sintaxe Cloze \`{{c1::trecho exato}}\` na \`frente\` (máximo 1 ou 2 lacunas por card), mantendo em \`verso_resposta\` o termo preenchido em **negrito** e a regra sucinta. Inclua \`"tipo": "cloze"\` nesses cards.`,
  jurisprudencia: `

## MODO ATIVO: JURISPRUDÊNCIA STF / STJ
- Trate Súmulas, Teses de Repercussão Geral (STF), Recursos Repetitivos (STJ) e Informativos como **objeto principal dos flashcards**.
- Para cada julgado ou súmula relevante, gere cards separando: (1) a tese fixada/regra geral, (2) requisitos ou condicionantes, (3) exceções ou modulações/superações.
- Sempre identifique o Tribunal e a referência (ex: \`"Súmula Vinculante 11, STF"\`, \`"STJ, Tema 1.076"\`, \`"Informativo 1120, STF"\`) no \`verso_fundamentacao\`.`,
  caderno_erros: `

## MODO ATIVO: CADERNO DE ERROS
- O conteúdo representa uma questão errada, comentário de banca ou revisão de erro recorrente.
- NÃO copie o enunciado completo da questão. Extraia exclusivamente: (1) o núcleo conceitual da resposta correta, (2) o erro/pegadinha que induz o candidato ao erro (contraste direto entre o certo e o distrator).
- Cada card deve prevenir a repetição daquele erro específico em provas futuras.`,
  cebraspe: `

## MODO ATIVO: CERTO OU ERRADO (CEBRASPE / CESPE)
- Gere assertivas objetivas e auto-contidas no estilo Cebraspe para julgamento binário (Certo ou Errado), explorando sutilezas de prova (troca de prazos, exceções omitidas, competências invertidas, conectivos).
- Inclua obrigatoriamente \`"tipo": "certo_errado"\` em cada objeto do array JSON.
- Inicie obrigatoriamente \`verso_resposta\` com \`**CERTO** — \` ou \`**ERRADO** — \` seguido da justificativa cirúrgica (máximo 3 linhas total).`,
};

function buildSystemPrompt(studyMode) {
  return PROMPT_GERAL + (STUDY_MODE_INSTRUCTIONS[studyMode] || "");
}

function buildOpenRouterBody(model, systemPrompt, userPrompt, stream) {
  return JSON.stringify({
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    max_tokens: MAX_TOKENS_OUTPUT,
    provider: { data_collection: "deny" },
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  });
}

function buildDeepSeekBody(model, systemPrompt, userPrompt, stream) {
  return JSON.stringify({
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    max_tokens: MAX_TOKENS_OUTPUT,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  });
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  const startedAtMs = Date.now();
  let rateLimitHeaders = {};
  let rateLimitTelemetry = null;
  let userId = null;
  let keyType = "free";
  let requestSourceType = "raw_input";
  let studyMode = "padrao";
  let providers = [];
  let activeProviderFinal = null;
  let activeModelUsed = null;

  const queueMetric = (status, details = {}) => {
    const modeValue = studyMode !== "padrao"
      ? `${requestSourceType}:${studyMode}`
      : requestSourceType;

    const payload = {
      endpoint: "generate",
      status,
      userId,
      keyType,
      mode: modeValue,
      requestId: trace.requestId,
      durationMs: Date.now() - startedAtMs,
      providerFinal: details.providerFinal ?? activeProviderFinal ?? null,
      model: details.model ?? activeModelUsed ?? null,
      promptTokens: Number.isFinite(details.promptTokens) ? details.promptTokens : null,
      completionTokens: Number.isFinite(details.completionTokens) ? details.completionTokens : null,
      providers: details.providers || providers || [],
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

    // ── Resolução única de plano, validade, overrides e limites ──────────────
    const resolved = await resolveUserEntitlements(context, userId);
    keyType = resolved.enforcedPlan;

    if (resolved.entitlementsEnforced?.can_access_generate === false) {
      return trackedJson(context, trace, { error: "Geração por IA não habilitada para sua conta." }, 403);
    }

    const dailyLimit = resolved.dailyLimit; // null = ilimitado (dev ou override null)
    const allowFreeFallback = keyType === "free";

    // Data atual no fuso de Brasília (UTC-3)
    const todayBR = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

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
      if (dailyLimit <= 0) {
        return trackedJson(context, trace, {
          error: "Você atingiu o limite diário de gerações para sua conta.",
          limitReached: true,
          keyType,
          usedToday: 0,
          dailyLimit,
        }, 429, {
          headers: rateLimitHeaders,
          extra: { rate_limit: rateLimitTelemetry },
        });
      }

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

    if (data.studyMode !== undefined && data.studyMode !== null) {
      if (typeof data.studyMode !== "string" || !VALID_STUDY_MODES.has(data.studyMode)) {
        await refundQuota();
        return trackedJson(context, trace, { error: "Modo de estudo inválido." }, 400, {
          headers: rateLimitHeaders,
          extra: { rate_limit: rateLimitTelemetry },
        });
      }
      studyMode = data.studyMode;
    }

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
    const systemPrompt = buildSystemPrompt(studyMode);
    const userPrompt = [
      `ORIGEM DO CONTEÚDO: ${requestSourceType}`,
      `MODO DE ESTUDO: ${studyMode}`,
      `MATÉRIA: ${materia}`,
      `SUBCATEGORIAS: ${subcats || "(não informadas)"}`,
      "CONTEÚDO:",
      promptUsuario,
    ].join("\n");

    // ── Suporte a Streaming SSE em tempo real ────────────────────────────────
    if (data.stream === true) {
      const encoder = new TextEncoder();
      const sseStream = new ReadableStream({
        async start(controller) {
          let emittedCount = 0;
          let promptTokens = null;
          let completionTokens = null;
          let activeProvider = "OpenRouter";

          try {
            let upstreamStream = null;

            if (context.env.OPENROUTER_API_KEY) {
              try {
                const res = await fetch(OR_URL, {
                  method: "POST",
                  signal: AbortSignal.timeout(AI_TIMEOUT_MS),
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${context.env.OPENROUTER_API_KEY}`,
                  },
                  body: buildOpenRouterBody(PRIMARY_MODEL, systemPrompt, userPrompt, true),
                });
                if (res.ok && res.body) {
                  upstreamStream = res.body;
                  activeProvider = "OpenRouter";
                  activeProviderFinal = "openrouter";
                  activeModelUsed = PRIMARY_MODEL;
                  providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: true });
                } else {
                  const errData = await res.json().catch(() => ({}));
                  const errMsg = errData?.error?.message || `HTTP ${res.status}`;
                  providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: errMsg });
                }
              } catch (e) {
                const errMsg = e.name === "TimeoutError" || e.name === "AbortError" ? "Timeout de 25s esgotado" : (e.message || "Erro de rede");
                providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: errMsg });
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
                  body: buildDeepSeekBody(FALLBACK_MODEL, systemPrompt, userPrompt, true),
                });
                if (res.ok && res.body) {
                  upstreamStream = res.body;
                  activeProvider = "DeepSeek";
                  activeProviderFinal = "deepseek";
                  activeModelUsed = FALLBACK_MODEL;
                  providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: true });
                } else {
                  const errData = await res.json().catch(() => ({}));
                  const errMsg = errData?.error?.message || `HTTP ${res.status}`;
                  providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: errMsg });
                }
              } catch (e) {
                const errMsg = e.name === "TimeoutError" || e.name === "AbortError" ? "Timeout de 25s esgotado" : (e.message || "Erro de rede");
                providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: errMsg });
                console.warn("Falha no stream DeepSeek fallback...", e);
              }
            }

            // Fallback gratuito restrito exclusivamente a usuários `free`
            if (!upstreamStream && allowFreeFallback && context.env.OPENROUTER_API_KEY) {
              try {
                const res = await fetch(OR_URL, {
                  method: "POST",
                  signal: AbortSignal.timeout(AI_TIMEOUT_MS),
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${context.env.OPENROUTER_API_KEY}`,
                  },
                  body: buildOpenRouterBody(FALLBACK2_MODEL, systemPrompt, userPrompt, true),
                });
                if (res.ok && res.body) {
                  upstreamStream = res.body;
                  activeProvider = "OpenRouter (HY3)";
                  activeProviderFinal = "openrouter_hy3";
                  activeModelUsed = FALLBACK2_MODEL;
                  providers.push({ provider: "OpenRouter (HY3)", model: FALLBACK2_MODEL, ok: true });
                } else {
                  const errData = await res.json().catch(() => ({}));
                  const errMsg = errData?.error?.message || `HTTP ${res.status}`;
                  providers.push({ provider: "OpenRouter (HY3)", model: FALLBACK2_MODEL, ok: false, error: errMsg });
                }
              } catch (e) {
                const errMsg = e.name === "TimeoutError" || e.name === "AbortError" ? "Timeout de 25s esgotado" : (e.message || "Erro de rede");
                providers.push({ provider: "OpenRouter (HY3)", model: FALLBACK2_MODEL, ok: false, error: errMsg });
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

                if (parsedChunk?.usage) {
                  if (Number.isFinite(parsedChunk.usage.prompt_tokens)) {
                    promptTokens = parsedChunk.usage.prompt_tokens;
                  }
                  if (Number.isFinite(parsedChunk.usage.completion_tokens)) {
                    completionTokens = parsedChunk.usage.completion_tokens;
                  }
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
                    else if (ch === "\"") inString = false;
                    i++;
                    continue;
                  }

                  if (ch === "\"") {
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
                        const verso_fundamentacao = normalizeWhitespace(
                          parsedObj.verso_fundamentacao || parsedObj.fundamentacao || parsedObj.base_legal || parsedObj.fonte || ""
                        );

                        if (frente && verso_resposta && verso_fundamentacao) {
                          const tipo = resolveNormalizedTipo(
                            parsedObj.tipo || parsedObj.type || parsedObj.cardType,
                            frente,
                            verso_resposta,
                            studyMode
                          );
                          const sig = `${normalizeSignatureText(frente)}|${normalizeSignatureText(verso_resposta)}`;
                          if (!seenCards.has(sig)) {
                            seenCards.add(sig);
                            emittedCount++;
                            const cardPayload = { frente, verso_resposta, verso_fundamentacao, tipo };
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
              queueMetric("error", {
                providerFinal: activeProviderFinal,
                model: activeModelUsed,
                promptTokens,
                completionTokens,
                providers,
                errorCode: "invalid_cards_schema",
                errorMessage: "Não foi possível extrair cards válidos no stream.",
              });
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "error", error: "Não foi possível extrair cards válidos." })}\n\n`));
            } else {
              trackEvent(context, {
                userId,
                eventName: "card_generation_stream",
                metadata: { sourceType: requestSourceType, studyMode, count: emittedCount, subject: materia },
              });
              queueMetric("success", {
                providerFinal: activeProviderFinal,
                model: activeModelUsed,
                promptTokens,
                completionTokens,
                providers,
              });
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({
                type: "done",
                total: emittedCount,
                provider: activeProvider,
                model: activeModelUsed,
              })}\n\n`));
            }
          } catch (streamErr) {
            console.error("Erro no streaming de IA:", streamErr);
            if (emittedCount === 0) {
              await refundQuota();
            }
            queueMetric("error", {
              providerFinal: activeProviderFinal,
              model: activeModelUsed,
              promptTokens,
              completionTokens,
              providers,
              errorCode: "upstream_error",
              errorMessage: streamErr?.message || "Erro no streaming de IA",
            });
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

    // ── Função para chamar API com fallback e timeout granular (25s) ──────────
    const callAiWithFallback = async () => {
      const attempts = [];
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
            body: buildOpenRouterBody(PRIMARY_MODEL, systemPrompt, userPrompt, false),
          });

          if (!orResponse.ok) {
            const errData = await orResponse.json().catch(() => ({}));
            const errMsg = errData?.error?.message || `HTTP ${orResponse.status}`;
            attempts.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: errMsg });
            lastError = errMsg;
          } else {
            const orResult = await orResponse.json();
            if (orResult.error) {
              attempts.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: orResult.error.message });
              lastError = orResult.error.message;
            } else {
              attempts.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: true });
              return {
                result: orResult,
                providers: attempts,
                providerFinal: "openrouter",
                providerLabel: "OpenRouter",
                modelUsed: PRIMARY_MODEL,
              };
            }
          }
        } catch (e) {
          const errMsg = e.name === "TimeoutError" || e.name === "AbortError" ? "Timeout de 25s esgotado" : e.message;
          attempts.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: errMsg });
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
            body: buildDeepSeekBody(FALLBACK_MODEL, systemPrompt, userPrompt, false),
          });

          if (!dsResponse.ok) {
            const errData = await dsResponse.json().catch(() => ({}));
            const errMsg = errData?.error?.message || `HTTP ${dsResponse.status}`;
            attempts.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: errMsg });
            lastError = errMsg;
          } else {
            const dsResult = await dsResponse.json();
            if (dsResult.error) {
              attempts.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: dsResult.error.message });
              lastError = dsResult.error.message;
            } else {
              attempts.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: true });
              return {
                result: dsResult,
                providers: attempts,
                providerFinal: "deepseek",
                providerLabel: "DeepSeek",
                modelUsed: FALLBACK_MODEL,
              };
            }
          }
        } catch (e) {
          const errMsg = e.name === "TimeoutError" || e.name === "AbortError" ? "Timeout de 25s esgotado" : e.message;
          attempts.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: errMsg });
          lastError = errMsg;
        }
      }

      // 3. Fallback 2 para HY3 FREE via OpenRouter (exclusivo para usuários `free`)
      if (allowFreeFallback && context.env.OPENROUTER_API_KEY) {
        try {
          const hy3Response = await fetch(OR_URL, {
            method: "POST",
            signal: AbortSignal.timeout(AI_TIMEOUT_MS),
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${context.env.OPENROUTER_API_KEY}`,
            },
            body: buildOpenRouterBody(FALLBACK2_MODEL, systemPrompt, userPrompt, false),
          });

          if (!hy3Response.ok) {
            const errData = await hy3Response.json().catch(() => ({}));
            const errMsg = errData?.error?.message || `HTTP ${hy3Response.status}`;
            attempts.push({ provider: "OpenRouter (HY3)", model: FALLBACK2_MODEL, ok: false, error: errMsg });
            lastError = errMsg;
          } else {
            const hy3Result = await hy3Response.json();
            if (hy3Result.error) {
              attempts.push({ provider: "OpenRouter (HY3)", model: FALLBACK2_MODEL, ok: false, error: hy3Result.error.message });
              lastError = hy3Result.error.message;
            } else {
              attempts.push({ provider: "OpenRouter (HY3)", model: FALLBACK2_MODEL, ok: true });
              return {
                result: hy3Result,
                providers: attempts,
                providerFinal: "openrouter_hy3",
                providerLabel: "OpenRouter (HY3)",
                modelUsed: FALLBACK2_MODEL,
              };
            }
          }
        } catch (e) {
          const errMsg = e.name === "TimeoutError" || e.name === "AbortError" ? "Timeout de 25s esgotado" : e.message;
          attempts.push({ provider: "OpenRouter (HY3)", model: FALLBACK2_MODEL, ok: false, error: errMsg });
          lastError = errMsg;
        }
      }

      providers = attempts;
      throw new Error(lastError || "Nenhuma API de IA disponível");
    };

    const aiResponse = await callAiWithFallback();
    const result = aiResponse.result;
    providers = aiResponse.providers;
    activeProviderFinal = aiResponse.providerFinal;
    activeModelUsed = aiResponse.modelUsed;
    const promptTokens = Number.isFinite(result?.usage?.prompt_tokens) ? result.usage.prompt_tokens : null;
    const completionTokens = Number.isFinite(result?.usage?.completion_tokens) ? result.usage.completion_tokens : null;

    if (result.error) {
      await refundQuota();
      queueMetric("error", {
        providerFinal: activeProviderFinal,
        model: activeModelUsed,
        promptTokens,
        completionTokens,
        providers,
        errorCode: "upstream_error",
        errorMessage: result.error.message,
      });
      return trackedJson(context, trace, { error: "Falha ao chamar a IA. Tente novamente." }, 400, {
        headers: rateLimitHeaders,
        extra: { upstream: activeProviderFinal },
      });
    }

    const rawContent = result?.choices?.[0]?.message?.content || "";
    const parsedJson = parseFlashcardsJson(rawContent);

    if (parsedJson == null) {
      await refundQuota();
      queueMetric("error", {
        providerFinal: activeProviderFinal,
        model: activeModelUsed,
        promptTokens,
        completionTokens,
        providers,
        errorCode: "invalid_model_json",
        errorMessage: "A resposta do modelo não veio em JSON válido.",
      });
      return trackedJson(context, trace, { error: "A IA retornou uma resposta inválida. Tente novamente." }, 502, {
        headers: rateLimitHeaders,
        extra: { upstream: activeProviderFinal, parse_error: "invalid_json" },
      });
    }

    const hasSupportedEnvelope = Array.isArray(parsedJson) || Array.isArray(parsedJson?.cards);
    if (!hasSupportedEnvelope) {
      await refundQuota();
      queueMetric("error", {
        providerFinal: activeProviderFinal,
        model: activeModelUsed,
        promptTokens,
        completionTokens,
        providers,
        errorCode: "invalid_model_schema",
        errorMessage: "O modelo retornou um envelope diferente do esperado.",
      });
      return trackedJson(context, trace, { error: "A IA retornou um formato de flashcards inválido. Tente novamente." }, 502, {
        headers: rateLimitHeaders,
        extra: { upstream: activeProviderFinal, parse_error: "invalid_schema" },
      });
    }

    const { cards: parsed, meta: parseMeta } = normalizeFlashcardArray(parsedJson, studyMode);
    const isExplicitEmpty = (Array.isArray(parsedJson) && parsedJson.length === 0)
      || (Array.isArray(parsedJson?.cards) && parsedJson.cards.length === 0);

    if (!isExplicitEmpty && parseMeta.totalItems > 0 && parsed.length === 0) {
      await refundQuota();
      queueMetric("error", {
        providerFinal: activeProviderFinal,
        model: activeModelUsed,
        promptTokens,
        completionTokens,
        providers: [
          ...providers.slice(0, -1),
          {
            provider: aiResponse.providerLabel,
            model: activeModelUsed,
            ok: false,
            error: "all_cards_invalid",
            parseMeta,
          },
        ],
        errorCode: "invalid_cards_schema",
        errorMessage: "O modelo retornou cards sem os campos obrigatórios.",
      });
      return trackedJson(context, trace, { error: "A IA retornou flashcards incompletos. Tente novamente." }, 502, {
        headers: rateLimitHeaders,
        extra: { upstream: activeProviderFinal, parse_error: "invalid_cards_schema", parse_meta: parseMeta },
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
          studyMode,
          count: parsed.length,
          subject: materia,
        },
      });
    }

    queueMetric("success", {
      providerFinal: activeProviderFinal,
      model: activeModelUsed,
      promptTokens,
      completionTokens,
      providers: [
        ...providers.slice(0, -1),
        { provider: aiResponse.providerLabel, model: activeModelUsed, ok: true, parseMeta },
      ],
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
      providerFinal: activeProviderFinal,
      model: activeModelUsed,
      providers: providers.length > 0 ? providers : [{ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: err?.message || "Erro" }],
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
