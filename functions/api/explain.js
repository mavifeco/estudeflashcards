// functions/api/explain.js
// Endpoint POST — recebe artigos de lei e retorna explicações detalhadas geradas pela IA.

import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import {
  captureException,
  createRequestTrace,
  logRequest,
  setTraceUserId,
  trackedJson,
  withRequestIdHeader,
} from "./observability.js";
import { evaluateRateLimit } from "../_lib/rate-limit.js";
import { recordAiRequestMetric } from "../_lib/ai-metrics.js";

// Extrai o primeiro array JSON válido da resposta — sobrevive a texto extra,
// múltiplos blocos de código e formatação inesperada do modelo
const extractJson = (str) => {
  const safe = (s) => (s || "").replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/m, "").trim();
  let s = safe(str);
  try { return JSON.parse(s); } catch { }
  // procura primeiro bloco JSON (array ou objeto)
  const arrMatch = s.match(/(\[[\s\S]*\])/) || s.match(/(\{[\s\S]*\})/);
  if (arrMatch) {
    try { return JSON.parse(arrMatch[1]); } catch { }
  }
  // tentativas de sanitização simples
  const sanitize = (text) => {
    if (!text) return null;
    let t = text.replace(/\r\n/g, "\n");
    t = t.replace(/[\x00-\x1F]+/g, "");
    const m = t.match(/(\[[\s\S]*\])/) || t.match(/(\{[\s\S]*\})/);
    if (m) {
      try { return JSON.parse(m[1]); } catch { }
    }
    // last resort: try replacing single quotes with double quotes
    try {
      const attempt = t.replace(/([\s,\{\[]|^)'([^']*)'(?=\s*[:,\]}]|$)/g, '$1"$2"').replace(/\"/g, '"');
      return JSON.parse(attempt);
    } catch { return null; }
  };
  return sanitize(s) || null;
};
const SYS = "Você é um professor de direito brasileiro, especialista em todas as áreas (penal, civil, constitucional, administrativo, tributário, trabalhista, etc.). Sua missão é ensinar de forma clara, didática e precisa. Retorne APENAS JSON válido, sem texto antes ou depois, sem blocos de código markdown. Nos campos 'explicacao' e 'exemplos' use texto absolutamente puro (sem asteriscos, negrito, itálico, HTML ou markdown). No campo 'dispositivo', use **negrito** apenas nos marcadores hierárquicos (Art., §, I, II, a), b), etc.)."; 

// System prompts split by phase: extração (dispositivo/exemplos) vs. fusão/validação
const SYS_EXTRACTION = SYS;
const SYS_FUSION = "Você é um Especialista em Doutrina Jurídica. Retorne APENAS JSON válido, sem texto antes ou depois, sem blocos de código markdown. Nos campos de texto retorne conteúdo em texto puro (sem markdown/HTML). NÃO exponha raciocínio, cadeia-de-pensamento ou comentários sobre A/B/modelos. Foque na fusão analítica e na produção do objeto JSON solicitado.";

// ── URLs e Modelos ─────────────────────────────────────────────────────────
const OR_URL = "https://openrouter.ai/api/v1/chat/completions";
const GOOGLE_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";

const OPENROUTER_STRUCTURE_MODELS = [
  "openai/gpt-oss-120b:free",
  "nvidia/nemotron-3-super-120b-a12b:free",
];

const GOOGLE_PRIMARY_MODELS = [
  "gemini-3-flash-preview",
  "gemini-2.5-flash",
  "gemma-4-31b-it",
  "gemma-4-26b-a4b-it",
];

const OPENROUTER_EXPLICACAO_B_MODELS = [
  "deepseek/deepseek-v3.2",
  "x-ai/grok-4.1-fast",
];

const OPENROUTER_FINAL_ANALYSIS_MODELS = [
  "deepseek/deepseek-r1",
  "deepseek/deepseek-v3.2",
  "x-ai/grok-4.1-fast",
];

const OPENROUTER_TOTAL_FALLBACK_MODELS = [
  "deepseek/deepseek-v3.2",
  "x-ai/grok-4.1-fast",
];

// ── Regras de granularidade ───────────────────────────────────────────────────
const GRANULARIDADE = `
REGRAS DE GRANULARIDADE — aplique com rigor:

GERE UM ÚNICO OBJETO quando:
- O dispositivo é um caput com incisos que apenas listam hipóteses ou exemplos do mesmo instituto jurídico (ex: Art. 5º + incisos sobre direitos fundamentais do mesmo eixo temático).
- Os incisos não têm pena, prazo ou efeito jurídico próprio — apenas especificam situações do caput.
- Separar os incisos geraria objetos com explicações quase idênticas.
- Os parágrafos contêm exclusivamente pena — incorpore em "consequencia" do dispositivo principal, nunca como objeto separado.

GERE OBJETOS SEPARADOS quando:
- Cada inciso cria um instituto jurídico distinto com nome próprio (ex: habeas corpus, mandado de segurança, ação popular).
- Cada inciso tem pena, prazo ou efeito jurídico diferente do outro.
- O inciso pode ser aplicado de forma completamente independente dos demais, sem referência ao caput.
- Regra prática: se você consegue nomear o inciso com um substantivo jurídico próprio, ele é um objeto separado.

TESTE RÁPIDO antes de decidir:
  Pergunta: "Um estudante lendo só este inciso entenderia um instituto jurídico completo e autônomo?"
  → SIM: objeto separado.
  → NÃO: incorpore ao objeto do caput.

NUNCA gere objetos separados para:
- Parágrafos que contenham exclusivamente pena (incorpore em "consequencia" do dispositivo principal).
- Incisos que apenas exemplificam ou listam hipóteses do caput.
- Alíneas que subdividem um inciso já tratado como objeto único.

Se o texto não contiver nenhum dispositivo legal identificável, retorne: []

EXCEÇÕES (OBRIGATÓRIAS) — ajuste automático para artigos com estrutura processual/administrativa:
- Quando o artigo tiver 3 ou mais parágrafos numerados (§), gere SEMPRE um objeto por parágrafo numerado, mesmo que o parágrafo não constitua um instituto jurídico autônomo. Parágrafos numerados em leis processuais e administrativas costumam criar efeitos processuais ou de eficácia distintos que merecem explicação individual.

- Quando o caput terminar com ":" e listar incisos, gere UM OBJETO por inciso (não um único objeto para o caput + todos os incisos). Cada objeto do inciso deve incluir o caput como contexto, usando [...] para abreviar o restante do caput quando necessário.

Essas exceções prevalecem sobre o teste rápido acima quando aplicáveis.
`;

// ══════════════════════════════════════════════════════════════════════════════
//  CHAMADA 1 — Estrutura: OpenRouter → Google API
// ══════════════════════════════════════════════════════════════════════════════

const estruturaUserPrompt = (text, cls = {}) => {
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoHeader = cls.ramo ? `\nRAMO DO DIREITO: ${cls.ramo.toUpperCase()}\n${contextoRamo}\n` : "";
  return `Dado os dispositivos legais abaixo, retorne um array JSON.
Para CADA dispositivo identificado, gere um objeto com estes campos:

[
  {
    "dispositivo": "Transcrição LITERAL do texto legal, palavra por palavra, com **negrito** nos marcadores hierárquicos. Ex: **Art. 12.** São brasileiros: [...] **I** – natos: [...] **a)** os nascidos na República Federativa do Brasil...",
    "fundamentacao": "Ex: Art. 312, Código Penal. Ou: Art. 5º, XXXV, CF/88."
  }
]

${ramoHeader}
REGRA CRÍTICA PARA O CAMPO "dispositivo" — TRANSCRIÇÃO LITERAL COM HIERARQUIA EM NEGRITO:
- Transcreva o texto da lei PALAVRA POR PALAVRA, sem acrescentar nenhuma palavra sua.
- Use **negrito** nos marcadores hierárquicos: **Art. 12.**, **§ 1º**, **Parágrafo único.**, **I**, **II**, **a)**, **b)** — qualquer marcador que indica posição na lei.
- SEMPRE inclua a cadeia hierárquica completa (artigo → inciso → alínea/parágrafo) usando [...] para abreviar os trechos intermediários.
- Exemplos de formatação correta:
  "**Art. 12.** São brasileiros: [...] **I** – natos: [...] **a)** os nascidos na República Federativa do Brasil, ainda que de pais estrangeiros, desde que estes não estejam a serviço de seu país;"
  "**Art. 5º** [...] **LXXIII** – qualquer cidadão é parte legítima para propor ação popular..."
  "**Art. 155** [...] **§ 2º** [...] **III** – poderá ser seletivo, em função da essencialidade das mercadorias e dos serviços;"
- Se o dispositivo é o caput do artigo (sem inciso/alínea), transcreva-o integralmente sem [...].
- PROIBIDO ABSOLUTAMENTE no campo "dispositivo": acrescentar qualquer palavra sua; análise, doutrina, jurisprudência; termos como 'tipo objetivo', 'bem jurídico', 'eficácia plena'; ultrapassar o ponto final do último trecho legal; exceder 400 caracteres após os [...].
- O campo termina onde o texto da lei termina. Nenhuma palavra sua.

FORMATAÇÃO POR CAMPO — OBRIGATÓRIO:
- Campo "dispositivo": negrito permitido e obrigatório nos marcadores hierárquicos (Art., §, I, II, a), b), etc.).
- Campos de texto adicionais: texto puro — sem markdown, HTML ou análise fora dos campos pedidos.

${GRANULARIDADE}

DISPOSITIVOS:
${text}`;
};

const exemplosUserPrompt = (items, cls = {}) => {
  const N = Array.isArray(items) ? items.length : 0;
  const list = items.map((it, i) => `--- Dispositivo ${i + 1} de ${N} ---\nDISPOSITIVO: ${(it.dispositivo || "").slice(0, 500)}\nFUNDAMENTAÇÃO: ${it.fundamentacao || "(não disponível)"}`).join("\n\n");
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nRAMO DO DIREITO: ${cls.ramo.toUpperCase()}\n${contextoRamo}\n` : "";
  return `Você é um professor de direito brasileiro e vai gerar APENAS exemplos práticos para os dispositivos abaixo.

CRÍTICO: O array retornado deve ter EXATAMENTE ${N} itens — um para cada dispositivo numerado acima, na mesma ordem.

RETORNE APENAS UM ARRAY JSON onde cada item é um objeto com a estrutura:
[
  {
    "exemplos": [
      "Texto corrido de 60 a 120 palavras. Narre a situação, indique se a regra se aplica ou não e explique o motivo — tudo em um único parágrafo contínuo, sem campos separados, sem chaves, sem JSON interno."
    ]
  }
]

${ramoSection}
REGRAS PARA EXEMPLOS — OBRIGATÓRIO:
- Gere de 2 a 5 exemplos, dependendo de quantas hipóteses/situações o dispositivo aborda.
- Cada exemplo deve ser uma STRING de texto puro, em um único parágrafo narrativo contínuo de 60 a 120 palavras.
- COMPRIMENTO MÍNIMO OBRIGATÓRIO: cada exemplo DEVE ter no mínimo 60 palavras e ao menos 3 frases completas. Exemplos de uma única frase serão rejeitados.
- NUNCA retorne objetos, chaves {}, campos "situacao"/"aplicacao"/"fundamento" ou qualquer estrutura JSON dentro do array de exemplos.
  Errado: {"situacao":"...","aplicacao":"..."}
  Correto: "Caio, empresário, ofereceu R$ 50 mil a Semprônio alegando ter influência sobre o fiscal. A regra se aplica porque..."
- Use nomes fictícios (Caio, Mévia, Tício, Semprônio, Lúcia, Públia, Quinto) e situações realistas do cotidiano.
- Os exemplos devem cobrir situações em que a regra SE APLICA e situações em que NÃO se aplica.
- Para cada exemplo, narre a situação e explique no mesmo parágrafo o PORQUÊ da regra se aplicar ou não.
- Se o dispositivo tem alíneas/incisos com hipóteses distintas, crie pelo menos um exemplo para cada hipótese.
- FORMATAÇÃO DOS EXEMPLOS: texto puro obrigatório — sem asteriscos, negrito, itálico, markdown ou HTML.

DISPOSITIVOS:
${list}`;
};

// ── Contexto dinâmico por ramo ────────────────────────────────────────────────
const CONTEXTO_RAMO = {
  penal: `
    - Identifique: tipo objetivo, tipo subjetivo, sujeitos, bem jurídico protegido.
    - Extraia a pena em campo separado "pena".
    - Mencione se é crime de ação pública ou privada, consumado/tentado.
    - Relacione com causas de aumento/diminuição no mesmo artigo.`,

  constitucional: `
    - NÃO existe "pena" neste contexto. Omita qualquer referência.
    - Identifique: natureza da norma (princípio, regra, garantia, direito fundamental).
    - Mencione eficácia (plena, contida, limitada) quando relevante.
    - Relacione com o bloco de constitucionalidade e eventuais ADIs/ADCs do STF.
    - Explique aplicabilidade direta vs. necessidade de regulamentação.
    - Quando o dispositivo for uma alínea ou inciso, explique como ele se diferencia das demais alíneas/incisos do mesmo artigo (ex: jus soli vs. jus sanguinis; critérios alternativos de aquisição de direito).`,

  tributário: `
    - NÃO existe "pena criminal" neste contexto (multas são sanções administrativas).
    - Identifique: hipótese de incidência, base de cálculo, alíquota, sujeitos.
    - Mencione princípios aplicáveis (legalidade, anterioridade, etc.).
    - Diferencie imunidade, isenção e não-incidência se o texto tocar nesses conceitos.`,

  trabalhista: `
    - NÃO existe "pena privativa de liberdade" neste contexto.
    - Identifique: direito do empregado, obrigação do empregador, prazo, exceções.
    - Mencione se a regra é derrogável por convenção/acordo coletivo (reforma trabalhista).
    - Relacione com OJs e Súmulas do TST quando relevante.`,

  civil: `
    - NÃO existe "pena" neste contexto. Sanções são cíveis (nulidade, indenização, etc.).
    - Identifique: natureza jurídica do instituto, requisitos, efeitos, prazo prescricional/decadencial.
    - Diferencie nulidade absoluta de relativa quando aplicável.`,

  administrativo: `
    - Sanções são administrativas, não penais.
    - Identifique: competência, ato administrativo, poder exercido, controle judicial.
    - Mencione princípios da administração pública aplicáveis.`,

  processual: `
    - Identifique: fase processual, legitimidade, prazo, recurso cabível.
    - Mencione se a regra é de processo civil ou penal.
    - Explique consequências processuais do descumprimento.`,

  misto: `
    - Trate cada dimensão separadamente na explicação.
    - Identifique explicitamente qual parte é de qual ramo.
    - NÃO aplique conceitos de um ramo ao outro (ex: não mencione pena penal se a parte penal não existir).`,
};

const getContextoRamo = (ramo) => CONTEXTO_RAMO[ramo] || CONTEXTO_RAMO.misto;

const normalizeRamoInput = (value) => {
  const txt = (value || "").toLowerCase();
  if (txt.includes("direito penal") || txt.includes("penal") || txt.includes("criminal")) return "penal";
  if (txt.includes("direito constitucional") || txt.includes("constitucional")) return "constitucional";
  if (txt.includes("direito administrativo") || txt.includes("administrativo")) return "administrativo";
  if (txt.includes("direito tributário") || txt.includes("tribut")) return "tributário";
  if (txt.includes("direito trabalhista") || txt.includes("trabalh")) return "trabalhista";
  if (txt.includes("direito processual civil") || txt.includes("processual civil")) return "processual";
  if (txt.includes("direito processual penal") || txt.includes("processual penal")) return "processual";
  if (txt.includes("direito civil") || txt.includes(" civil")) return "civil";
  return "misto";
};

// ══════════════════════════════════════════════════════════════════════════════
//  CHAMADAS 2 E 3 — Explicações A/B
// ══════════════════════════════════════════════════════════════════════════════

const teoricoExplicacaoPrompt = (items, cls = {}) => {
  const N = Array.isArray(items) ? items.length : 0;
  const list = items.map((it, i) => `--- Dispositivo ${i + 1} de ${N} ---\n${(it.dispositivo || "").slice(0, 300)}`).join("\n\n");
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nRAMO DO DIREITO: ${cls.ramo.toUpperCase()}\n${contextoRamo}\n` : "";
  return `Você é um professor de direito detalhista. Analise o artigo de lei fornecido e gere um material preparatório focado na compreensão textual e teórica.\n\nFaça uma síntese direta do que o dispositivo determina.\n\nDestrinche cada elemento do artigo. Se houver incisos, alíneas ou modalidades, explique cada um individualmente, definindo o que significa e quando se aplica, para que o aluno não precise ler a lei original para entender o conceito.\n\nNão se preocupe com formatação, apenas gere o conteúdo mais rico e didático possível.\n\nCRÍTICO: O array retornado deve ter EXATAMENTE ${N} itens — um para cada dispositivo numerado acima. Se recebeu ${N} dispositivos, retorne ${N} objetos. Não gere mais, não gere menos.\n\nRETORNE APENAS UM ARRAY JSON onde cada item é um objeto com o campo "explicacao" (string).\n\n${ramoSection}\nDISPOSITIVOS:\n${list}`;
};

const pragmaticoExplicacaoPrompt = (items, cls = {}) => {
  const N = Array.isArray(items) ? items.length : 0;
  const list = items.map((it, i) => `--- Dispositivo ${i + 1} de ${N} ---\n${(it.dispositivo || "").slice(0, 300)}`).join("\n\n");
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nRAMO DO DIREITO: ${cls.ramo.toUpperCase()}\n${contextoRamo}\n` : "";
  return `Você é um advogado prático e direto. Analise o texto de lei fornecido focando exclusivamente nos seus limites, exceções e aplicação real.\n\nATENÇÃO CRÍTICA: Suas explicações devem ser ESPECÍFICAS ao texto do dispositivo fornecido. NÃO mencione princípios jurídicos genéricos (legalidade, impessoalidade, moralidade, etc.) SALVO se eles estiverem explicitamente citados ou forem consequência direta do texto. NÃO fale sobre "poder de polícia", "controle judicial do mérito" ou "ato administrativo" se essas expressões não aparecerem no dispositivo.\n\nPara cada dispositivo, responda objetivamente: O que exatamente este texto proíbe, permite ou exige? Quando esta regra NÃO se aplica? Qual é a consequência prática de descumpri-la ou aplicá-la?\n\nCRÍTICO: O array retornado deve ter EXATAMENTE ${N} itens — um para cada dispositivo numerado acima. Se recebeu ${N} dispositivos, retorne ${N} objetos. Não gere mais, não gere menos.\n\nRETORNE APENAS UM ARRAY JSON onde cada item é um objeto com o campo "explicacao" (string).\n\n${ramoSection}\nDISPOSITIVOS:\n${list}`;
};

// (mistralExplicacaoPrompt renamed/removed — we now use two separate prompts)
const mistralExplicacaoPrompt = pragmaticoExplicacaoPrompt;

// ══════════════════════════════════════════════════════════════════════════════
//  CHAMADA 3 — DeepSeek Reasoner: Fusão + Validação + Jurisprudência
// ══════════════════════════════════════════════════════════════════════════════

const mergeValidatePrompt = (items, cls = {}) => {
  const N = Array.isArray(items) ? items.length : 0;
  const list = items.map((it, i) => {
    const exArr = Array.isArray(it.exemplos) ? it.exemplos : [];
    return `--- Dispositivo ${i + 1} ---
DISPOSITIVO: ${(it.dispositivo || "").slice(0, 500)}
EXPLICAÇÃO TEÓRICA (A): ${it.explicacaoA || "(não disponível)"}
EXPLICAÇÃO PRÁTICA E EXCEÇÕES (B): ${it.explicacaoB || "(não disponível)"}
EXEMPLOS: ${exArr.map((ex, j) => `\n  ${j + 1}. ${ex}`).join("")}`;
  }).join("\n\n");

  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nCONTEXTO DO RAMO (${cls.ramo.toUpperCase()}):${contextoRamo}\n` : "";
  const penaField = cls.tem_pena
    ? `- Extraia a descrição da pena (quando houver previsão expressa no dispositivo) e retorne-a como string no campo "pena". Se não houver pena, retorne null.`
    : `- O campo "pena" deve ser SEMPRE null neste ramo — não existe pena privativa de liberdade ou multa penal aplicável.`;

  return `Você é um Especialista em Doutrina Jurídica atuando como editor-chefe de um sistema de ensino.
Sua missão é realizar a FUSÃO ANALÍTICA de duas explicações (A e B) para criar o texto definitivo sobre o dispositivo legal.

${ramoSection}

INSTRUÇÕES DE SAÍDA (JSON ESTRUTURADO — OBRIGATÓRIO):
Retorne APENAS um array JSON, sem texto adicional.

INSTRUÇÃO CRÍTICA DE CONTAGEM: O array de saída deve conter EXATAMENTE ${N} objetos — um para cada dispositivo recebido, na mesma ordem. Se recebeu ${N} dispositivos, retorne ${N} objetos. NÃO combine ou divida objetos.

Cada item do array deve ter a estrutura exata abaixo:
{
  "explicacao": {
    "sintese": "string (2–3 frases, texto puro)",
    "detalhamento": "string (explique cada inciso/alínea/parágrafo; use conectivos)",
    "excecoes_limites": "string or null (2–4 frases)",
    "consequencias": "string (2–4 frases)"
  },
  "pena": "string or null",
  "jurisprudencia": "string or null",
  "fundamentacao": "string"
}

REGRAS:
- Strings devem ser texto puro (sem markdown ou HTML).
- Se um subcampo não se aplica, retorne null para esse subcampo.
- Não exponha raciocínio, cadeia-de-pensamento, ou mencione A/B/modelos.
- Formule com precisão doutrinária e prioridade à letra da lei quando existir conflito.
 - Formule com precisão doutrinária e prioridade à letra da lei quando existir conflito.

${penaField}

${list}`;
};

// ══════════════════════════════════════════════════════════════════════════════
//  FALLBACK TOTAL — DeepSeek Chat gera tudo sozinho
// ══════════════════════════════════════════════════════════════════════════════

const fullFallbackPrompt = (text) => `Dado os dispositivos legais abaixo, retorne um array JSON.
Para CADA dispositivo identificado, gere um objeto com TODOS estes campos:

[
  {
    "dispositivo": "Transcrição do dispositivo COM a hierarquia completa do artigo-mãe usando [...] para abreviar trechos intermediários. Ex: Art. 12. São brasileiros: [...] I - natos: [...] a) os nascidos na República...",
    "explicacao": "Explicação completa e didática, sem limite de tamanho. Tom de professor em sala de aula. Contextualize onde o dispositivo se insere, explique cada elemento, use analogias, mencione evolução histórica quando relevante. Parágrafos fluidos, sem bullets nem asteriscos.",
    "exemplos": [
      "STRING de texto puro, parágrafo único narrativo de 60–120 palavras. Narre a situação e explique no mesmo parágrafo se a regra se aplica ou não e o motivo. NUNCA retorne objeto {}, campos separados ou JSON dentro do array."
    ],
    "jurisprudencia": "Súmulas relacionadas (apenas se tiver certeza que existem) ou null.",
    "pena": "Descrição textual da pena quando houver (ex: reclusão, de 6 a 20 anos) ou null.",
    "fundamentacao": "Ex: Art. 312, Código Penal."
  }
]

REGRAS PARA EXEMPLOS — OBRIGATÓRIO:
- Gere de 2 a 5 exemplos cobrindo todas as hipóteses do dispositivo.
- Cada exemplo deve ser uma STRING de texto puro, em um único parágrafo narrativo contínuo de 60–120 palavras.
- NUNCA retorne objetos, chaves {}, campos "situacao"/"aplicacao"/"fundamento" ou qualquer estrutura JSON dentro do array.
  Errado:  {"situacao": "...", "aplicacao": "..."}
  Correto: "Caio, auditor fiscal, recebeu de Tício a promessa de R$ 30 mil para emitir certidão falsa. A regra se aplica porque..."
- Inclua tanto situações em que a regra SE APLICA quanto situações em que NÃO se aplica, narrando o motivo no mesmo parágrafo.
- FORMATAÇÃO: Sem asteriscos, sem negrito, sem itálico, sem markdown. Texto puro.

${GRANULARIDADE}

DISPOSITIVOS:
${text}`;

// ── Chamadas genéricas a provider ────────────────────────────────────────────
const callApi = async (url, model, apiKey, messages, temperature = 0.4, maxTokens = 5000, timeoutMs = 35000) => {
  if (!apiKey) throw new Error(`Missing API key for model ${model}`);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, stream: false, temperature, max_tokens: maxTokens }),
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(json.error.message || "Erro do provider");
    const raw = json.choices?.[0]?.message?.content || "[]";
    let parsed;
    try { parsed = extractJson(raw); } catch { throw new Error("JSON inválido retornado pelo modelo"); }
    return { parsed: Array.isArray(parsed) ? parsed : [parsed], raw };
  } catch (e) {
    clearTimeout(timer);
    if (e.name === "AbortError") throw new Error(`Timeout (${Math.round(timeoutMs / 1000)}s)`);
    throw e;
  }
};

const getGoogleThinkingConfig = (model) => {
  if (model.startsWith("gemini-3")) return { thinkingLevel: "low" };
  if (model.startsWith("gemini-2.5")) return { thinkingBudget: 0 };
  return null;
};

const callGoogleApi = async (model, apiKey, messages, temperature = 0.2, maxOutputTokens = 5000, timeoutMs = 45000) => {
  if (!apiKey) throw new Error(`Missing API key for model ${model}`);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const systemText = messages.filter((msg) => msg.role === "system").map((msg) => msg.content || "").join("\n\n").trim();
  const userText = messages.filter((msg) => msg.role !== "system").map((msg) => msg.content || "").join("\n\n").trim();
  const generationConfig = {
    temperature,
    maxOutputTokens,
    responseMimeType: "application/json",
  };
  const thinkingConfig = getGoogleThinkingConfig(model);
  if (thinkingConfig) generationConfig.thinkingConfig = thinkingConfig;
  const payload = {
    contents: [{ role: "user", parts: [{ text: userText }] }],
    generationConfig,
  };
  if (systemText) payload.systemInstruction = { parts: [{ text: systemText }] };

  try {
    const res = await fetch(`${GOOGLE_MODELS_URL}/${model}:generateContent`, {
      method: "POST",
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(payload),
    });
    clearTimeout(timer);
    const json = await res.json();
    if (!res.ok || json?.error) throw new Error(json?.error?.message || `HTTP ${res.status}`);
    const candidate = json?.candidates?.[0] || {};
    const raw = Array.isArray(candidate?.content?.parts)
      ? candidate.content.parts.map((part) => part?.text || "").join("").trim()
      : "";
    if (!raw) throw new Error(`Resposta vazia${candidate.finishReason ? ` (${candidate.finishReason})` : ""}`);
    let parsed;
    try {
      parsed = extractJson(raw);
    } catch {
      throw new Error(`JSON inválido retornado pelo modelo${candidate.finishReason ? ` (${candidate.finishReason})` : ""}`);
    }
    if (parsed == null) throw new Error(`JSON inválido retornado pelo modelo${candidate.finishReason ? ` (${candidate.finishReason})` : ""}`);
    return { parsed: Array.isArray(parsed) ? parsed : [parsed], raw };
  } catch (e) {
    clearTimeout(timer);
    if (e.name === "AbortError") throw new Error(`Timeout (${Math.round(timeoutMs / 1000)}s)`);
    throw e;
  }
};

const callOpenRouterChain = async (models, messages, env, logs = null, step = "", options = {}) => {
  const {
    temperature = 0.4,
    maxTokens = 5000,
    timeoutMs = 30000,
  } = options;
  let lastErr = null;
  for (const model of models) {
    try {
      const timeout = typeof timeoutMs === "function" ? timeoutMs(model) : timeoutMs;
      const { parsed, raw } = await callApi(OR_URL, model, env.OPENROUTER_API_KEY, messages, temperature, maxTokens, timeout);
      if (logs) logs.push({ provider: "OpenRouter", model, ok: true, step, ts: Date.now(), raw });
      return parsed;
    } catch (e) {
      lastErr = e;
      if (logs) logs.push({ provider: "OpenRouter", model, ok: false, error: e.message, step, ts: Date.now() });
    }
  }
  throw new Error(`[${step}] OpenRouter chain failed${lastErr ? `: ${lastErr.message}` : ""}`);
};

const callGoogleChain = async (models, messages, env, logs = null, step = "", options = {}) => {
  const {
    temperature = 0.2,
    maxTokens = 5000,
    timeoutMs = 45000,
  } = options;
  let lastErr = null;
  for (const model of models) {
    try {
      const timeout = typeof timeoutMs === "function" ? timeoutMs(model) : timeoutMs;
      const { parsed, raw } = await callGoogleApi(model, env.GEMINI_API_KEY, messages, temperature, maxTokens, timeout);
      if (logs) logs.push({ provider: "Google", model, ok: true, step, ts: Date.now(), raw });
      return parsed;
    } catch (e) {
      lastErr = e;
      if (logs) logs.push({ provider: "Google", model, ok: false, error: e.message, step, ts: Date.now() });
    }
  }
  throw new Error(`[${step}] Google chain failed${lastErr ? `: ${lastErr.message}` : ""}`);
};

const callEstrutura = async (messages, env, logs = null, step = "estrutura") => {
  try {
    return await callOpenRouterChain(OPENROUTER_STRUCTURE_MODELS, messages, env, logs, step, {
      temperature: 0.2,
      maxTokens: 5000,
      timeoutMs: 20000,
    });
  } catch {
    return await callGoogleChain(GOOGLE_PRIMARY_MODELS, messages, env, logs, step, {
      temperature: 0.2,
      maxTokens: 5000,
      timeoutMs: 45000,
    });
  }
};

const callExemplos = async (messages, env, logs = null, step = "exemplos") => {
  try {
    return await callOpenRouterChain(OPENROUTER_STRUCTURE_MODELS, messages, env, logs, step, {
      temperature: 0.3,
      maxTokens: 9000,
      timeoutMs: 25000,
    });
  } catch {
    return await callGoogleChain(GOOGLE_PRIMARY_MODELS, messages, env, logs, step, {
      temperature: 0.3,
      maxTokens: 9000,
      timeoutMs: 60000,
    });
  }
};

const callExplicacaoA = async (messages, env, logs = null, step = "exp.A") => {
  try {
    return await callGoogleChain(GOOGLE_PRIMARY_MODELS, messages, env, logs, step, {
      temperature: 0.4,
      maxTokens: 8000,
      timeoutMs: 60000,
    });
  } catch {
    return await callOpenRouterChain(OPENROUTER_STRUCTURE_MODELS, messages, env, logs, step, {
      temperature: 0.4,
      maxTokens: 8000,
      timeoutMs: 25000,
    });
  }
};

const callExplicacaoB = async (messages, env, logs = null, step = "exp.B") => {
  try {
    return await callOpenRouterChain(OPENROUTER_EXPLICACAO_B_MODELS, messages, env, logs, step, {
      temperature: 0.4,
      maxTokens: 8000,
      timeoutMs: (model) => model === "deepseek/deepseek-v3.2" ? 60000 : 30000,
    });
  } catch {
    return await callOpenRouterChain(OPENROUTER_STRUCTURE_MODELS, messages, env, logs, step, {
      temperature: 0.4,
      maxTokens: 8000,
      timeoutMs: 25000,
    });
  }
};

const callFinalAnalysis = async (messages, env, logs = null, step = "fusão") => {
  return await callOpenRouterChain(OPENROUTER_FINAL_ANALYSIS_MODELS, messages, env, logs, step, {
    temperature: 0.3,
    maxTokens: 8000,
    timeoutMs: (model) => model === "deepseek/deepseek-r1"
      ? 90000
      : model === "deepseek/deepseek-v3.2"
        ? 60000
        : 30000,
  });
};

const callFullFallback = async (messages, env, logs = null, step = "fallback-total") => {
  const arr = await callOpenRouterChain(OPENROUTER_TOTAL_FALLBACK_MODELS, messages, env, logs, step, {
    temperature: 0.4,
    maxTokens: 12000,
    timeoutMs: (model) => model === "deepseek/deepseek-v3.2" ? 90000 : 45000,
  });
  return normalizeFullResult(arr);
};

// ── Merge helpers ─────────────────────────────────────────────────────────────
const buildDualInput = (estruturaArr, exemplosArr, explicacaoAArr, explicacaoBArr) => {
  const maxLen = Math.max(
    Array.isArray(estruturaArr) ? estruturaArr.length : 0,
    Array.isArray(exemplosArr) ? exemplosArr.length : 0,
    Array.isArray(explicacaoAArr) ? explicacaoAArr.length : 0,
    Array.isArray(explicacaoBArr) ? explicacaoBArr.length : 0
  );

  const getDispositivo = (idx) => {
    if (estruturaArr?.[idx]?.dispositivo) return estruturaArr[idx].dispositivo;
    return `Dispositivo ${idx + 1}`;
  };

  return Array.from({ length: maxLen }, (_, idx) => {
    const estruturaItem = estruturaArr?.[idx] || null;
    const exemplosItem = exemplosArr?.[idx] || null;
    const explicacaoAItem = explicacaoAArr?.[idx] || null;
    const explicacaoBItem = explicacaoBArr?.[idx] || null;
    return {
      dispositivo: getDispositivo(idx),
      explicacaoA: explicacaoAItem?.explicacao || "",
      explicacaoB: explicacaoBItem?.explicacao || "",
      exemplos: Array.isArray(exemplosItem?.exemplos) ? exemplosItem.exemplos : [],
      fundamentacao: estruturaItem?.fundamentacao || explicacaoAItem?.fundamentacao || explicacaoBItem?.fundamentacao || "",
    };
  });
};

const applyMergeValidation = (dualInput, valArr) => {
  return dualInput.map((item, idx) => {
    const v = idx < valArr.length ? valArr[idx] : null;
    let explicacao_text = "";
    let explicacao_struct = null;

    if (v && v.explicacao) {
      if (typeof v.explicacao === 'object') {
        explicacao_struct = v.explicacao;
        const parts = [
          v.explicacao.sintese || "",
          v.explicacao.detalhamento || "",
          v.explicacao.excecoes_limites || "",
          v.explicacao.consequencias || "",
        ].filter(Boolean);
        explicacao_text = parts.join("\n\n");
      } else {
        explicacao_text = v.explicacao;
      }
    } else {
      // fallback to provided A or B raw texts
      explicacao_text = item.explicacaoA || item.explicacaoB || "";
    }

    return {
      dispositivo: item.dispositivo,
      explicacao: explicacao_text,
      explicacao_struct: explicacao_struct,
      exemplos: Array.isArray(item.exemplos)
        ? item.exemplos.map(ex => typeof ex === 'string' ? ex : (ex?.texto || ex?.exemplo || ex?.descricao || JSON.stringify(ex)))
        : [],
      jurisprudencia: v?.jurisprudencia && v.jurisprudencia !== "null" ? v.jurisprudencia : null,
      pena: v?.pena ?? null,
      fundamentacao: v?.fundamentacao || item.fundamentacao || "",
    };
  });
};

// ── Normaliza resultado do fallback total ─────────────────────────────────────
const normalizeFullResult = (arr) => arr.map(item => {
  return {
    dispositivo: item.dispositivo || "",
    explicacao: item.explicacao || item.traducao || "",
    explicacao_struct: null,
    exemplos: Array.isArray(item.exemplos) ? item.exemplos : [],
    jurisprudencia: item.jurisprudencia && item.jurisprudencia !== "null" ? item.jurisprudencia : null,
    pena: item.pena ?? null,
    fundamentacao: item.fundamentacao || "",
  };
});

// ══════════════════════════════════════════════════════════════════════════════
//  HANDLER — SSE Streaming Pipeline (3 chamadas)
// ══════════════════════════════════════════════════════════════════════════════

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  const startedAtMs = Date.now();
  let rateLimitHeaders = {};
  let rateLimitTelemetry = null;
  let keyType = "free";
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    // ── Verificação de limite diário ─────────────────────────────────────────
    const LIMITS = { dev: null, test: 3, paid: 1, free: 0 };
    const todayBR = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());

    const keyRow = await context.env.DB.prepare(
      "SELECT type, activated_at FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();

    keyType = keyRow?.type ?? "free";

    if (keyRow?.activated_at && (keyType === "paid" || keyType === "test")) {
      const exp = new Date(keyRow.activated_at);
      exp.setDate(exp.getDate() + 365);
      if (exp < new Date()) keyType = "free";
    }

    const dailyLimit = LIMITS[keyType];

    const rateLimit = await evaluateRateLimit(context, {
      userId,
      keyType,
      endpoint: "explain",
      limitsByKeyType: { free: 10, paid: 40, test: 80, dev: null },
      defaultUserLimit: 10,
      defaultIpLimit: 120,
      defaultWindowSeconds: 60,
      envWindowKey: "RATE_LIMIT_EXPLAIN_WINDOW_SECONDS",
      envIpLimitKey: "RATE_LIMIT_EXPLAIN_IP_LIMIT",
    });
    rateLimitHeaders = rateLimit.headers;
    rateLimitTelemetry = rateLimit.telemetry;

    if (rateLimit.shouldBlock) {
      return trackedJson(context, trace, {
        error: "Muitas requisições para explicação. Aguarde alguns segundos e tente novamente.",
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

    if (dailyLimit === 0) {
      return trackedJson(context, trace, {
        error: "O recurso Lei Seca não está disponível no plano gratuito. Ative uma chave para ter acesso.",
        limitReached: true,
        keyType,
        usedToday: 0,
        dailyLimit: 0,
      }, 429, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    if (dailyLimit !== null) {
      const logRow = await context.env.DB.prepare(
        "SELECT count FROM generation_log WHERE user_id = ? AND log_date = ?"
      ).bind(userId, todayBR).first();

      const usedToday = logRow?.count ?? 0;

      if (usedToday >= dailyLimit) {
        return trackedJson(context, trace, {
          error: `Limite diário atingido (${dailyLimit} explicações). Tente novamente amanhã.`,
          limitReached: true,
          keyType,
          usedToday,
          dailyLimit,
        }, 429, {
          headers: rateLimitHeaders,
          extra: { rate_limit: rateLimitTelemetry },
        });
      }
    }

    const data = await context.request.json();
    const inputText = (data.payload || "").trim();
    const materiaFornecida = (data.materia || "").trim();

    if (!inputText) {
      return trackedJson(context, trace, { error: "Nenhum texto enviado." }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    if (!materiaFornecida) {
      return trackedJson(context, trace, {
        error: "Informe a disciplina/tipo de direito antes de explicar.",
      }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    if (inputText.length > 12000) {
      return trackedJson(context, trace, { error: "Texto muito longo (máximo 12.000 caracteres)." }, 400, {
        headers: rateLimitHeaders,
        extra: { rate_limit: rateLimitTelemetry },
      });
    }

    // ── SSE Stream Setup ─────────────────────────────────────────────────────
    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();
    const encoder = new TextEncoder();

    const sendEvent = async (obj) => {
      try { await writer.write(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`)); } catch { /* stream closed */ }
    };

    // Keepalive: envia comentário SSE a cada 3s para evitar timeout
    let keepaliveActive = true;
    const keepaliveLoop = async () => {
      while (keepaliveActive) {
        await new Promise(r => setTimeout(r, 3000));
        if (!keepaliveActive) break;
        try { await writer.write(encoder.encode(": ping\n\n")); } catch { break; }
      }
    };

    // ── Pipeline (runs via waitUntil, writes SSE events) ─────────────────────
    const isDev = keyType === "dev";
    context.waitUntil((async () => {
      const logs = [];

      const queueMetric = (status, details = {}) => {
        const providerFinal = details.providerFinal
          || [...logs].reverse().find((l) => l.ok && l.provider)?.provider
          || null;

        const p = recordAiRequestMetric(context, {
          endpoint: "explain",
          status,
          userId,
          keyType,
          mode: normalizeRamoInput(materiaFornecida),
          requestId: trace.requestId,
          durationMs: Date.now() - startedAtMs,
          providerFinal,
          providers: logs,
          errorCode: details.errorCode || null,
          errorMessage: details.errorMessage || null,
        }).catch(() => {});

        if (typeof context.waitUntil === "function") context.waitUntil(p);
      };

      try {
        keepaliveLoop(); // inicia keepalive em paralelo (não aguarda)
        await sendEvent({ progress: 5, message: "Iniciando análise dos dispositivos..." });

        let result = [];

        try {
          const ramoNormalizado = normalizeRamoInput(materiaFornecida);
          const cls = {
            ramo: ramoNormalizado,
            tem_pena: ramoNormalizado === "penal",
          };
          logs.push({ provider: "InputRamo", model: "user-provided", ok: true, step: "classificacao", ramo: cls.ramo, ts: Date.now() });

          // ══════════════════════════════════════════════════════════════════════════
          //  CHAMADA 1 — Estrutura
          // ══════════════════════════════════════════════════════════════════════════
          const estruturaMsgs = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: estruturaUserPrompt(inputText, cls) }];
          const estruturaArr = await callEstrutura(estruturaMsgs, context.env, logs, "estrutura");

          if (estruturaArr.length === 0) {
            console.log("[explain] Estrutura retornou 0 dispositivos");
            queueMetric("error", {
              errorCode: "empty_result",
              errorMessage: "Nenhum dispositivo identificado",
            });
            await sendEvent({ progress: 100, message: "Nenhum dispositivo encontrado.", result: [] });
            await writer.write(encoder.encode("data: [DONE]\n\n"));
            await writer.close();
            return;
          }

          await sendEvent({ progress: 20, message: "Estrutura dos dispositivos identificada" });

          // ══════════════════════════════════════════════════════════════════════════
          //  CHAMADA 2 — Exemplos
          // ══════════════════════════════════════════════════════════════════════════
          const exemplosMsgs = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: exemplosUserPrompt(estruturaArr, cls) }];
          const exemplosArr = await callExemplos(exemplosMsgs, context.env, logs, "exemplos");

          if (exemplosArr.length !== estruturaArr.length) {
            throw new Error(`Exemplos retornaram ${exemplosArr.length}/${estruturaArr.length} itens`);
          }

          await sendEvent({ progress: 35, message: "Estrutura e exemplos gerados" });

          // ══════════════════════════════════════════════════════════════════════════
          //  CHAMADAS 3 E 4 — PARALELAS: Explicação A + Explicação B
          // ══════════════════════════════════════════════════════════════════════════
          const msgsA = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: teoricoExplicacaoPrompt(estruturaArr, cls) }];
          const msgsB = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: pragmaticoExplicacaoPrompt(estruturaArr, cls) }];

          const [resExplicacaoA, resExplicacaoB] = await Promise.allSettled([
            callExplicacaoA(msgsA, context.env, logs),
            callExplicacaoB(msgsB, context.env, logs),
          ]);

          const explicacaoAArr = resExplicacaoA.status === "fulfilled" ? resExplicacaoA.value : [];
          const explicacaoBArr = resExplicacaoB.status === "fulfilled" ? resExplicacaoB.value : [];

          console.log(`[explain] Explicação A: ${resExplicacaoA.status} (${explicacaoAArr.length})`);
          console.log(`[explain] Explicação B: ${resExplicacaoB.status} (${explicacaoBArr.length})`);

          // Se ambas falharam, lança erro para cair no fallback total
          if (explicacaoAArr.length === 0 && explicacaoBArr.length === 0) {
            throw new Error("Ambas explicações (A + B) falharam");
          }

          const dualInput = buildDualInput(estruturaArr, exemplosArr, explicacaoAArr, explicacaoBArr);

          await sendEvent({ progress: 55, message: "Duas explicações geradas, iniciando fusão e validação..." });

          // ══════════════════════════════════════════════════════════════════
          //  CHAMADA 5 — ANÁLISE FINAL / FUSÃO
          // ══════════════════════════════════════════════════════════════════
          const valMsgs = [{ role: "system", content: SYS_FUSION }, { role: "user", content: mergeValidatePrompt(dualInput, cls) }];
          let fused = null;
          try {
            const valArr = await callFinalAnalysis(valMsgs, context.env, logs, "fusão");
            fused = applyMergeValidation(dualInput, valArr);
          } catch (analysisErr) {
            console.log(`[explain] Análise final falhou (${analysisErr.message}), usando merge cru`);
          }
          if (!fused) {
            if (logs) logs.push({ provider: "fallback", model: "raw", ok: true, step: "fusão-raw", ts: Date.now() });
            fused = dualInput.map((d) => ({
              dispositivo: d.dispositivo,
              explicacao: d.explicacaoA || d.explicacaoB || "",
              exemplos: d.exemplos,
              jurisprudencia: null,
              pena: null,
              fundamentacao: d.fundamentacao,
            }));
          }

          result = fused || [];

          await sendEvent({ progress: 90, message: "Fusão, validação e jurisprudências concluídas" });

        } catch (pipeErr) {
          // ── Fallback total: análise final gera tudo sozinha ─────────────────
          console.log(`[explain] Pipeline falhou (${pipeErr.message}), tentando fallback total`);
          await sendEvent({ progress: 50, message: "Recalculando via modelo principal..." });

          const fbMsgs = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: fullFallbackPrompt(inputText) }];
          try {
            result = await callFullFallback(fbMsgs, context.env, logs, "fallback-total");
            if (logs && Array.isArray(result)) logs.push({ provider: "OpenRouter", model: "fallback-total", ok: true, step: "fallback-total", ts: Date.now(), raw: JSON.stringify(result).slice(0, 2000) });
          } catch (fbErr) {
            if (logs) logs.push({ provider: "OpenRouter", model: "fallback-total", ok: false, error: fbErr.message, step: "fallback-total", ts: Date.now() });
            throw fbErr;
          }
          console.log(`[explain] Fallback total: sucesso (${result.length} dispositivos)`);
        }

        // ── Incrementa contador ───────────────────────────────────────────
        if (result.length > 0 && dailyLimit !== null) {
          await context.env.DB.prepare(
            `INSERT INTO generation_log (user_id, log_date, count) VALUES (?, ?, 1)
             ON CONFLICT(user_id, log_date) DO UPDATE SET count = count + 1`
          ).bind(userId, todayBR).run();
        }

        // ── Resultado final ───────────────────────────────────────────────
        const finalEvt = { progress: 100, message: "Concluído", result };
        queueMetric("success");
        if (isDev) finalEvt.logs = logs;
        await sendEvent(finalEvt);
        await writer.write(encoder.encode("data: [DONE]\n\n"));

      } catch (fatalErr) {
        console.error("[explain] Erro fatal no pipeline:", fatalErr);
        queueMetric("error", {
          errorCode: "pipeline_error",
          errorMessage: fatalErr?.message || "Erro interno",
        });
        captureException(context, trace, fatalErr, { stage: "explain-sse-pipeline" });
        logRequest(trace, 500, fatalErr, { stage: "explain-sse-pipeline" });
        try { await sendEvent({ error: fatalErr.message || "Erro interno." }); } catch { /* stream closed */ }
      } finally {
        keepaliveActive = false;
        try { await writer.close(); } catch { /* already closed */ }
      }
    })());

    logRequest(trace, 200, null, {
      transport: "sse",
      rate_limit: rateLimitTelemetry,
    });
    return new Response(readable, {
      headers: withRequestIdHeader(trace, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
        ...rateLimitHeaders,
      }),
    });
  } catch (err) {
    console.error("[explain] Erro fatal:", err);
    return trackedJson(context, trace, { error: err.message }, 500, {
      error: err,
      headers: rateLimitHeaders,
      extra: {
        rate_limit: rateLimitTelemetry,
      },
    });
  }
}
