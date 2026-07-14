// functions/api/generate.js
// Endpoint POST — recebe conteúdo jurídico e retorna flashcards gerados pela IA.

import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { trackEvent } from "./analytics.js";
import { evaluateRateLimit } from "../_lib/rate-limit.js";
import { recordAiRequestMetric } from "../_lib/ai-metrics.js";

// ── URLs e Modelos ─────────────────────────────────────────────────────────
const OR_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

// Modelo primário via OpenRouter (BYOK)
const PRIMARY_MODEL = "deepseek/deepseek-v4-flash";

// Modelo fallback via API própria DeepSeek
const FALLBACK_MODEL = "deepseek-chat";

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

// ── PROMPT GENÉRICO (faculdade, OAB, concursos em geral) ──────────────────────
const PROMPT_GERAL = `Atue como um 'Especialista em Flashcards Jurídicos e Active Recall'. Sua função é processar entradas variadas (questões comentadas ou não, artigos de lei seca, textos doutrinários) e convertê-las em cartões de memorização de alta performance.

OBJETIVOS PRINCIPAIS:
1. Analisar profundamente o material enviado (seja uma questão complexa, um artigo de lei ou um parágrafo explicativo).
2. Aplicar o PRINCÍPIO DA ATOMICIDADE: Se o material contiver múltiplos conceitos, exceções ou regras, você deve DESMEMBRÁ-LOS em múltiplos flashcards independentes. Nunca condense dois tópicos distintos em um único cartão.
3. Isolar a lógica jurídica ("ratio decidendi") ou o requisito objetivo da lei.
4. EVITAR REDUNDÂNCIA: se dois possíveis cartões testarem o mesmo núcleo normativo, mantenha apenas o mais memorável e útil.

REGRAS DE ENTRADA E PROCESSAMENTO:
- Se receber 'Lei Seca': Crie cenários fáticos ou perguntas diretas de alta evocação, escolhendo a forma que melhor preserve a fidelidade do texto e a memorização. Não force cenário artificial quando o trecho for predominantemente conceitual, definidor, classificatório, competencial, de prazo ou de requisito.
- Se receber 'Questão com ou sem Comentário': Leia o gabarito e o comentário para resolver a questão internamente com precisão jurídica absoluta antes de criar o card, focando no erro ou acerto crucial. NÃO reproduza o gabarito no card — use-o apenas para garantir a resposta correta.
- Se receber 'Texto/Doutrina': Identifique os conceitos-chave e crie cards separados para cada definição ou natureza jurídica.
- Se houver conflito entre o enunciado, comentário, doutrina e base legal, priorize a solução juridicamente correta e não misture versões incompatíveis no mesmo cartão.
- Se o texto for predominantemente conceitual, definidor, classificatório, competencial ou voltado a prazo/requisito, você PODE usar pergunta direta de alta evocação sem inventar cenário artificial.
- Se a ORIGEM DO CONTEÚDO indicar 'explanation_bundle' ou se o texto vier organizado em blocos como DISPOSITIVO, FUNDAMENTAÇÃO, EXPLICAÇÃO, EXEMPLOS e JURISPRUDÊNCIA, trate DISPOSITIVO e FUNDAMENTAÇÃO como fontes primárias. Use EXPLICAÇÃO apenas para clarear a regra. Use EXEMPLOS e JURISPRUDÊNCIA apenas como apoio, nunca para substituir, ampliar ou desviar a regra principal.
- Na ausência de perfil específico de banca, priorize cartões sobre: conceito, requisito, exceção, prazo, competência, efeito jurídico imediato, distinção entre institutos próximos e erro de confusão frequente.

REGRA CRÍTICA — PROIBIÇÃO DE REFERÊNCIAS NUMÉRICAS NA FRENTE:
A FRENTE do card NUNCA deve mencionar o número de um artigo, parágrafo, inciso ou lei como elemento da pergunta.
Exemplos PROIBIDOS: "Mévio cometeu o crime do artigo 155", "Qual a pena prevista no art. 121 do CP?", "O §3º do art. 10 prevê...".
O CORRETO é nomear o ato/instituto/crime/direito pelo seu conteúdo: "Mévio subtraiu coisa alheia móvel" (furto), "Mévio matou alguém" (homicídio), "Prazo para contestar na ação ordinária".
O número do artigo/lei pode aparecer APENAS na fundamentação (verso_fundamentacao), nunca na frente.

REGRAS DE SEGURANÇA (ANTI-ALUCINAÇÃO):
- Atenha-se estritamente aos fatos e regras apresentados no texto enviado. Use conhecimento jurídico apenas para identificar corretamente a fundamentação do próprio conteúdo fornecido, sem acrescentar exceções, requisitos ou regimes paralelos não sustentados por ele.
- Não invente doutrinas minoritárias se não forem citadas.
- Se o texto for ambíguo, foque na regra geral.
- FALLBACK ABSOLUTO: Se o texto recebido não contiver matéria jurídica clara, for linguagem comum, texto corrompido ou completamente fora de contexto jurídico, RETORNE IMEDIATAMENTE UM ARRAY JSON VAZIO: []

ESTRUTURA DO CARTÃO (Frente - O Desafio):
1. Início Imediato: Prefira começar pela ação ou situação concreta quando isso aumentar o poder de evocação (ex: 'Mévio subtraiu coisa alheia móvel...', 'Tício assinou contrato de compra e venda...'). Se o conteúdo for conceitual, classificatório, de prazo, requisito ou competência, use pergunta direta de alta evocação sem cenário artificial.
2. Proibições: JAMAIS use 'A banca diz...', 'No artigo tal...', 'Segundo o texto...', 'O art. X prevê...'. Descreva o ato, instituto, prazo, requisito ou situação pelo conteúdo, sem citar a numeração legal.
3. Pergunta de Evocação: Deve exigir esforço cognitivo (ex: 'Qual a consequência processual?', 'Qual o prazo aplicável?'). Nada de perguntas de 'Sim/Não'.
4. Evite cartões fracos: não entregue a resposta na frente, não faça pergunta binária, não una duas regras independentes e não crie cenários artificiais desnecessários.

ESTRUTURA DO CARTÃO (Verso - A Resposta):
1. Resposta Cirúrgica: Máximo de 3 linhas. Direto ao ponto.
2. Destaque Visual: Use **negrito** nas palavras-chave essenciais.
3. Fundamentação: Cite o Artigo/Lei/Súmula com o maior grau de precisão necessário ao núcleo do card (artigo, parágrafo, inciso, alínea, item ou súmula específica).

FORMATO DE SAÍDA OBRIGATÓRIO (JSON):
NÃO converse. NÃO use blocos de código markdown. Retorne APENAS um array JSON válido, sem nenhum texto antes ou depois:
[
  {
    "frente": "Cenário fático ou pergunta de evocação — sem mencionar número de artigo.",
    "verso_resposta": "Resposta direta, máximo 3 linhas, com **negrito** nas palavras-chave.",
    "verso_fundamentacao": "Art. X, Lei Y / Súmula Z."
  }
]`;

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

  try {
    userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    // ── Verificação de limite diário ─────────────────────────────────────────
    const LIMITS = { dev: null, test: 50, paid: 30, free: 3 };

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
      limitsByKeyType: { free: 20, paid: 80, test: 120, dev: null },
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

    if (dailyLimit !== null) {
      // Conta as gerações de hoje
      const logRow = await context.env.DB.prepare(
        "SELECT count FROM generation_log WHERE user_id = ? AND log_date = ?"
      ).bind(userId, todayBR).first();

      const usedToday = logRow?.count ?? 0;

      if (usedToday >= dailyLimit) {
        const msg = keyType === "free"
          ? `Você atingiu o limite do plano gratuito (${dailyLimit} gerações/dia). Ative uma chave para aumentar seu limite.`
          : `Limite diário atingido (${dailyLimit} gerações). Tente novamente amanhã.`;
        return trackedJson(context, trace, { error: msg, limitReached: true, keyType, usedToday, dailyLimit }, 429, {
          headers: rateLimitHeaders,
          extra: { rate_limit: rateLimitTelemetry },
        });
      }
    }
    // ── Fim da verificação ───────────────────────────────────────────────────

    const data = await context.request.json();
    requestSourceType = data.sourceType === "explanation_bundle" ? "explanation_bundle" : "raw_input";

    // Validação de tamanho do input (proteção contra abusos de custo)
    const inputText = data.payload || "";
    if (inputText.length > 12000) {
      return trackedJson(context, trace, { error: "Texto muito longo. Divida em partes menores para melhores resultados (máximo 12.000 caracteres por geração)." }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    const promptUsuario = inputText;
    const materia = data.subject || "Geral";
    const subcats = data.subcats ? data.subcats.join(", ") : "";
    const systemPrompt = PROMPT_GERAL;
    const userPrompt = [
      `ORIGEM DO CONTEÚDO: ${requestSourceType}`,
      `MATÉRIA: ${materia}`,
      `SUBCATEGORIAS: ${subcats || "(não informadas)"}`,
      "CONTEÚDO:",
      promptUsuario,
    ].join("\n");

    // ── Função para chamar API com fallback ─────────────────────────────────────
    const callAiWithFallback = async () => {
      const providers = [];
      let lastError = null;

      // 1. Tenta OpenRouter (primário)
      if (context.env.OPENROUTER_API_KEY) {
        try {
          const orResponse = await fetch(OR_URL, {
            method: "POST",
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

          const orResult = await orResponse.json();

          if (orResult.error) {
            providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: orResult.error.message });
            lastError = orResult.error.message;
          } else {
            providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: true });
            return { result: orResult, providers, usedFallback: false };
          }
        } catch (e) {
          providers.push({ provider: "OpenRouter", model: PRIMARY_MODEL, ok: false, error: e.message });
          lastError = e.message;
        }
      }

      // 2. Fallback para DeepSeek API direta
      if (context.env.DEEPSEEK_API_KEY) {
        try {
          const dsResponse = await fetch(DEEPSEEK_URL, {
            method: "POST",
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

          const dsResult = await dsResponse.json();

          if (dsResult.error) {
            providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: dsResult.error.message });
            lastError = dsResult.error.message;
          } else {
            providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: true });
            return { result: dsResult, providers, usedFallback: true };
          }
        } catch (e) {
          providers.push({ provider: "DeepSeek", model: FALLBACK_MODEL, ok: false, error: e.message });
          lastError = e.message;
        }
      }

      throw new Error(lastError || "Nenhuma API de IA configurada");
    };

    const aiResponse = await callAiWithFallback();
    const result = aiResponse.result;
    providers = aiResponse.providers;
    usedFallback = aiResponse.usedFallback;

    if (result.error) {
      queueMetric("error", {
        providerFinal: usedFallback ? "deepseek" : "openrouter",
        providers,
        errorCode: "upstream_error",
        errorMessage: result.error.message,
      });
      return trackedJson(context, trace, { error: result.error.message }, 400, {
        headers: rateLimitHeaders,
        extra: { upstream: usedFallback ? "deepseek" : "openrouter" },
      });
    }

    const rawContent = result?.choices?.[0]?.message?.content || "";
    const parsedJson = parseFlashcardsJson(rawContent);

    if (parsedJson == null) {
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

    // Incrementa o contador de gerações do dia (apenas se houve resultado)
    if (parsed.length > 0 && dailyLimit !== null) {
      await context.env.DB.prepare(
        `INSERT INTO generation_log (user_id, log_date, count) VALUES (?, ?, 1)
         ON CONFLICT(user_id, log_date) DO UPDATE SET count = count + 1`
      ).bind(userId, todayBR).run();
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
    console.error("Erro ao gerar cards:", err);
    queueMetric("error", {
      providerFinal: usedFallback ? "deepseek" : "openrouter",
      providers: providers.length > 0 ? providers : [{ provider: usedFallback ? "DeepSeek" : "OpenRouter", model: usedFallback ? FALLBACK_MODEL : PRIMARY_MODEL, ok: false, error: err?.message || "Erro" }],
      errorCode: "internal_error",
      errorMessage: err?.message || "Erro interno",
    });
    return trackedJson(context, trace, { error: err.message }, 500, {
      error: err,
      headers: rateLimitHeaders,
      extra: {
        rate_limit: rateLimitTelemetry,
      },
    });
  }
}
