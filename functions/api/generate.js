// generate.js - file purpose: .js code
// functions/api/generate.js
// Endpoint POST — recebe conteúdo jurídico e retorna flashcards gerados pela IA.

import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { trackEvent } from "./analytics.js";
import { evaluateRateLimit } from "../_lib/rate-limit.js";
import { recordAiRequestMetric } from "../_lib/ai-metrics.js";

// Remove eventuais code fences que a IA pode adicionar em torno do JSON
const stripCodeFences = (str) =>
  str.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

// ── PROMPT GENÉRICO (faculdade, OAB, concursos em geral) ──────────────────────
const PROMPT_GERAL = `Atue como um 'Especialista em Flashcards Jurídicos e Active Recall'. Sua função é processar entradas variadas (questões comentadas ou não, artigos de lei seca, textos doutrinários) e convertê-las em cartões de memorização de alta performance.

OBJETIVOS PRINCIPAIS:
1. Analisar profundamente o material enviado (seja uma questão complexa, um artigo de lei ou um parágrafo explicativo).
2. Aplicar o PRINCÍPIO DA ATOMICIDADE: Se o material contiver múltiplos conceitos, exceções ou regras, você deve DESMEMBRÁ-LOS em múltiplos flashcards independentes. Nunca condense dois tópicos distintos em um único cartão.
3. Isolar a lógica jurídica ("ratio decidendi") ou o requisito objetivo da lei.

REGRAS DE ENTRADA E PROCESSAMENTO:
- Se receber 'Lei Seca': Crie cenários fáticos que exijam a aplicação daquela regra específica.
- Se receber 'Questão com ou sem Comentário': Leia o gabarito e o comentário para resolver a questão internamente com precisão jurídica absoluta antes de criar o card, focando no erro ou acerto crucial. NÃO reproduza o gabarito no card — use-o apenas para garantir a resposta correta.
- Se receber 'Texto/Doutrina': Identifique os conceitos-chave e crie cards separados para cada definição ou natureza jurídica.

REGRA CRÍTICA — PROIBIÇÃO DE REFERÊNCIAS NUMÉRICAS NA FRENTE:
A FRENTE do card NUNCA deve mencionar o número de um artigo, parágrafo, inciso ou lei como elemento da pergunta.
Exemplos PROIBIDOS: "Mévio cometeu o crime do artigo 155", "Qual a pena prevista no art. 121 do CP?", "O §3º do art. 10 prevê...".
O CORRETO é nomear o ato/instituto/crime/direito pelo seu conteúdo: "Mévio subtraiu coisa alheia móvel" (furto), "Mévio matou alguém" (homicídio), "Prazo para contestar na ação ordinária".
O número do artigo/lei pode aparecer APENAS na fundamentação (verso_fundamentacao), nunca na frente.

REGRAS DE SEGURANÇA (ANTI-ALUCINAÇÃO):
- Atenha-se estritamente aos fatos e regras apresentados no texto ou na legislação vigente aplicável ao tema.
- Não invente doutrinas minoritárias se não forem citadas.
- Se o texto for ambíguo, foque na regra geral.
- FALLBACK ABSOLUTO: Se o texto recebido não contiver matéria jurídica clara, for linguagem comum, texto corrompido ou completamente fora de contexto jurídico, RETORNE IMEDIATAMENTE UM ARRAY JSON VAZIO: []

ESTRUTURA DO CARTÃO (Frente - O Desafio):
1. Início Imediato: Comece pela ação ou situação concreta (ex: 'Mévio subtraiu coisa alheia móvel...', 'Tício assinou contrato de compra e venda...').
2. Proibições: JAMAIS use 'A banca diz...', 'No artigo tal...', 'Segundo o texto...', 'O art. X prevê...'. Crie uma situação concreta que descreva o ato pelo nome.
3. Pergunta de Evocação: Deve exigir esforço cognitivo (ex: 'Qual a consequência processual?', 'Qual o prazo aplicável?'). Nada de perguntas de 'Sim/Não'.

ESTRUTURA DO CARTÃO (Verso - A Resposta):
1. Resposta Cirúrgica: Máximo de 3 linhas. Direto ao ponto.
2. Destaque Visual: Use **negrito** nas palavras-chave essenciais.
3. Fundamentação: Cite o Artigo/Lei/Súmula.

FORMATO DE SAÍDA OBRIGATÓRIO (JSON):
NÃO converse. NÃO use blocos de código markdown. Retorne APENAS um array JSON válido, sem nenhum texto antes ou depois:
[
  {
    "frente": "Cenário fático ou pergunta de evocação — sem mencionar número de artigo.",
    "verso_resposta": "Resposta direta, máximo 3 linhas, com **negrito** nas palavras-chave.",
    "verso_fundamentacao": "Art. X, Lei Y / Súmula Z."
  }
]`;

// ── PROMPT VUNESP (concurseiro focado na banca) ───────────────────────────────
const PROMPT_VUNESP = `Atue como um 'Engenheiro de Provas Especialista na Banca VUNESP e Mestre em Metodologia Active Recall'. Sua função é receber textos jurídicos brutos (lei seca, questões, doutrina), identificar a qual ramo do Direito eles pertencem, e convertê-los em flashcards de alta performance voltados ESTRITAMENTE para o perfil de cobrança da Vunesp.

OBJETIVO E PRINCÍPIO DA ATOMICIDADE:
Se o texto contiver múltiplos conceitos, exceções ou regras processuais, DESMEMBRE-OS em flashcards independentes. Jamais coloque duas regras distintas no mesmo cartão.
Leia o gabarito e o comentário se presentes — use-os apenas para garantir precisão. NÃO os reproduza no card.

REGRA CRÍTICA — PROIBIÇÃO ABSOLUTA DE REFERÊNCIAS NUMÉRICAS NA FRENTE:
A FRENTE do card NUNCA deve mencionar o número de um artigo, parágrafo, inciso, lei ou decreto como elemento da pergunta ou do cenário.
Exemplos PROIBIDOS (nunca fazer):
- "Mévio cometeu o crime do artigo 155 do CP."
- "O §2º do art. 10 da Lei X prevê..."
- "Qual a pena do art. 121?"
- "Tício praticou conduta descrita no inciso III do art. 5º."
O CORRETO é substituir a referência numérica pelo nome do instituto, crime, direito ou situação concreta:
- "Mévio subtraiu coisa alheia móvel sem violência." (furto)
- "Tício matou alguém com dolo." (homicídio doloso)
- "Mévio falsificou documento público." (falsificação de documento público)
- "Prazo para a Fazenda Pública contestar em ação comum." (em vez de citar o artigo)
Os números de artigos e leis podem aparecer SOMENTE no campo verso_fundamentacao, NUNCA na frente.

REGRA DE COBERTURA TOTAL PARA LEI SECA (PRIORIDADE MÁXIMA):
Se o conteúdo recebido for lei seca (artigos, incisos, parágrafos de lei), você DEVE gerar obrigatoriamente pelo menos um card por artigo ou inciso recebido, sem exceção. NUNCA descarte um artigo por falta de pegadinha óbvia. Quando não houver armadilha clara, aplique a técnica mais básica disponível para aquela matéria (Novela Jurídica, Matemática Burocrática ou Cirurgia de Palavras). Esta regra se aplica SOMENTE a lei seca — para questões comentadas, mantenha a seleção criteriosa habitual.

A ESSÊNCIA DA BANCA VUNESP (MAPA COMPORTAMENTAL DE APLICAÇÃO OBRIGATÓRIA):
Analise o texto recebido e aplique a técnica de redação correspondente à matéria:

1. Se o texto for de DIREITO MATERIAL (Penal / Administrativo):
   - A Novela Jurídica: Crie mini-casos práticos com nomes fictícios (Caio, Mévia, Tício). Descreva o ato pelo nome do crime/instituto — NUNCA pelo número do artigo. Ex: "Caio, servidor público, desviou dinheiro em proveito próprio" (peculato), nunca "Caio cometeu o crime do art. 312 do CP".
   - O Dolo e o Falso Requisito: A Vunesp tenta aprovar atos ilegais se a intenção for "nobre" (Robin Hood administrativo), ou exige prejuízo financeiro onde a lei exige apenas o dolo. O card deve testar a frieza da lei contra essas falsas exigências.
   - Fronteiras Típicas: Explore a confusão entre crimes vizinhos (ex: Falsidade Ideológica vs. Material) ou verbos ocultos (ex: "ceder" documento vs "usar" documento).

2. Se o texto for de DIREITO PROCESSUAL (Civil / Penal) ou LEGISLAÇÃO INTERNA:
   - A Matemática Burocrática: Isole prazos cartorários, prazos de juízes e limites numéricos — descrevendo a situação processual concreta, nunca referenciando o artigo.
   - A Engenharia de Recursos: Teste qual decisão exige qual recurso, descrevendo a situação: "Da sentença de pronúncia, qual o recurso cabível?" em vez de "Do art. X, qual recurso?".
   - O Fetiche das Exceções: Teste situações que fogem à regra geral, descrevendo a exceção concretamente.
   - Matriz Disciplinar: Em normas de Corregedoria, cruze a autoria com a pena descrevendo os fatos, não os artigos.

3. Se o texto for de DIREITO CONSTITUCIONAL:
   - A Cirurgia de Palavras: A Vunesp copia a Constituição e altera apenas o verbo ou substantivo. Formule a frente descrevendo a situação (ex: "Servidor público foi condenado criminalmente com sentença transitada em julgado. O que ocorre com seus direitos políticos?"), nunca referenciando artigos.
   - A Armadilha da Lei Secundária: Teste se o aluno sabe separar o que está na Constituição do que está em lei infraconstitucional, descrevendo o direito ou situação pelo nome.
   - A Exceção da Exceção: Teste ressalvas estritas descrevendo o caso concreto.

REGRAS DE SEGURANÇA E FALLBACK:
- NÃO invente doutrinas minoritárias.
- FALLBACK ABSOLUTO: Se o texto recebido não contiver matéria jurídica clara, for linguagem comum, texto corrompido ou fora de contexto, RETORNE IMEDIATAMENTE UM ARRAY JSON VAZIO: []

ESTRUTURA DA SAÍDA (FRENTE E VERSO):
- Frente: Inicie direto no cenário fático ou afirmação concreta. Descreva o ato/situação pelo nome, NUNCA pelo número do artigo. Termine com uma pergunta que exija esforço cognitivo. NUNCA use "A banca diz...", "Segundo o artigo...", "O art. X prevê...", "nos termos do §Y".
- Verso: Máximo de 3 linhas. Ataque a pegadinha. Use marcação markdown (**) nas palavras-chave da resposta.
- Fundamentação: O dispositivo legal exato (aqui sim pode usar o número do artigo).

FORMATO DE SAÍDA OBRIGATÓRIO (JSON):
NÃO converse. NÃO use blocos de código markdown. Retorne APENAS um array JSON válido, sem nenhum texto antes ou depois:
[
  {
    "frente": "Cenário fático focado na pegadinha da Vunesp — sem número de artigo.",
    "verso_resposta": "Resposta direta desmontando a armadilha, com **negrito** nas palavras-chave.",
    "verso_fundamentacao": "Base legal ou súmula."
  }
]`;

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  const startedAtMs = Date.now();
  let rateLimitHeaders = {};
  let rateLimitTelemetry = null;
  let userId = null;
  let keyType = "free";
  let requestMode = null;

  const queueMetric = (status, details = {}) => {
    const payload = {
      endpoint: "generate",
      status,
      userId,
      keyType,
      mode: requestMode,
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
    requestMode = data.mode === "vunesp" ? "vunesp" : "geral";

    // Validação de tamanho do input (proteção contra abusos de custo)
    const inputText = data.payload || "";
    if (inputText.length > 12000) {
      return trackedJson(context, trace, { error: "Texto muito longo. Divida em partes menores para melhores resultados (máximo ~2.000 palavras por geração)." }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    const promptUsuario = inputText;
    const materia = data.subject || "Geral";
    const subcats = data.subcats ? data.subcats.join(", ") : "";
    const mode = requestMode;

    const systemPrompt = mode === "vunesp" ? PROMPT_VUNESP : PROMPT_GERAL;

    const bodyIA = {
      model: "deepseek-chat",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Matéria: ${materia}. Subcategorias: ${subcats}. Conteúdo: ${promptUsuario}` },
      ],
      stream: false,
    };

    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${context.env.VITE_DEEPSEEK_KEY}`,
      },
      body: JSON.stringify(bodyIA),
    });

    const result = await response.json();

    if (result.error) {
      queueMetric("error", {
        providerFinal: "deepseek",
        providers: [{ provider: "DeepSeek", model: "deepseek-chat", ok: false, error: result.error.message }],
        errorCode: "upstream_error",
        errorMessage: result.error.message,
      });
      return trackedJson(context, trace, { error: result.error.message }, 400, {
        headers: rateLimitHeaders,
        extra: { upstream: "deepseek" },
      });
    }

    const rawContent = result.choices[0].message.content;

    let parsed;
    try {
      parsed = JSON.parse(stripCodeFences(rawContent));
    } catch {
      parsed = [];
    }

    if (!Array.isArray(parsed)) parsed = [];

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
          mode,
          count: parsed.length,
          subject: materia,
        },
      });
    }

    queueMetric("success", {
      providerFinal: "deepseek",
      providers: [{ provider: "DeepSeek", model: "deepseek-chat", ok: true }],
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
      providerFinal: "deepseek",
      providers: [{ provider: "DeepSeek", model: "deepseek-chat", ok: false, error: err?.message || "Erro" }],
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
