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

// DeepSeek provider defaults (used as model names / endpoints in calls below).
// These are safe defaults; deployments may override behaviors via provider keys.
const DS_URL = "https://api.deepseek.com/chat/completions";
const DS_CHAT = "deepseek-chat";
const DS_REASONER = "deepseek-reasoner";

// ── URLs e Modelos ─────────────────────────────────────────────────────────
const GROQ_URL    = "https://api.groq.com/openai/v1/chat/completions";
const OR_URL      = "https://openrouter.ai/api/v1/chat/completions";
const MISTRAL_URL = "https://api.mistral.ai/v1/chat/completions";
const GEMINI_URL  = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

const QWEN_OR           = "openai/gpt-oss-120b:free";
const QWEN_OR_NEXT      = "qwen/qwen3-next-80b-a3b-instruct:free";
const META_LLAMA_INSTRUCT = "meta-llama/llama-3.3-70b-instruct:free";
const QWEN_GROQ         = "qwen/qwen3-32b";
const GROQ_OPENAI_OSS   = "openai/gpt-oss-120b";
const LLAMA_VERSATILE   = "llama-3.3-70b-versatile";
const MISTRAL_MODEL     = "mistral-medium-latest";
const MISTRAL_BACKUP1   = "mistral-small-latest";
const MISTRAL_LARGE     = "mistral-large-latest";
const MISTRAL_SMALL     = "mistral-small-latest";
const MISTRAL_NEMO      = "open-mistral-nemo";
const GEMINI_MODELS     = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
];

// Modelos OpenRouter específicos para fusão/backup (ordem desejada)
const OPENROUTER_FUS_MODELS = [
  "x-ai/grok-4.1-fast",
  "deepseek/deepseek-r1",
  "deepseek/deepseek-chat",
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
//  CHAMADA 1 — Dispositivos: OpenRouter → GROQ → Mistral (extração de dispositivos + exemplos)
// ══════════════════════════════════════════════════════════════════════════════

const qwenUserPrompt = (text, cls = {}) => {
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoHeader = cls.ramo ? `\nRAMO DO DIREITO: ${cls.ramo.toUpperCase()}\n${contextoRamo}\n` : "";
  return `Dado os dispositivos legais abaixo, retorne um array JSON.
Para CADA dispositivo identificado, gere um objeto com estes campos:

[
  {
    "dispositivo": "Transcrição LITERAL do texto legal, palavra por palavra, com **negrito** nos marcadores hierárquicos. Ex: **Art. 12.** São brasileiros: [...] **I** – natos: [...] **a)** os nascidos na República Federativa do Brasil...",
    "exemplos": [
      "Texto corrido de 60 a 120 palavras. Narre a situação, indique se a regra se aplica ou não e explique o motivo — tudo em um único parágrafo contínuo, sem campos separados, sem chaves, sem JSON interno."
    ],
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

REGRAS PARA EXEMPLOS — OBRIGATÓRIO:
- Gere de 2 a 5 exemplos, dependendo de quantas hipóteses/situações o dispositivo aborda.
- Cada exemplo deve ser uma STRING de texto puro, em um único parágrafo narrativo contínuo de 60 a 120 palavras.
- COMPRIMENTO MÍNIMO OBRIGATÓRIO: cada exemplo DEVE ter no mínimo 60 palavras e ao menos 3 frases completas. Exemplos de uma única frase serão rejeitados. Narre a situação com detalhes concretos (contexto do personagem, ação praticada, motivação) e explique em profundidade o raciocínio jurídico de por que a regra se aplica ou não.
- NUNCA retorne objetos, chaves {}, campos "situacao"/"aplicacao"/"fundamento" ou qualquer estrutura JSON dentro do array de exemplos.
  Errado:  {"situacao": "...", "aplicacao": "..."}
  Correto: "Caio, empresário, ofereceu R$ 50 mil a Semprônio alegando ter influência sobre o fiscal. A regra se aplica porque..."
- Use nomes fictícios (Caio, Mévia, Tício, Semprônio, Lúcia) e situações realistas do cotidiano.
- Os exemplos devem cobrir TODAS as possibilidades do dispositivo: tanto situações em que a regra SE APLICA quanto situações em que NÃO se aplica.
- Para cada exemplo, narre a situação e explique no mesmo parágrafo o PORQUÊ da regra se aplicar ou não (qual elemento está presente ou ausente).
- Se o dispositivo tem alíneas/incisos com hipóteses distintas, crie pelo menos um exemplo para cada hipótese.
- Varie os elementos alterados: sujeito diferente, conduta diferente, condição ausente, etc.
- NUNCA crie exemplos sobre concurso de pessoas, cumplicidade ou crime derivado — isso pertence a outro dispositivo.
- NUNCA use os nomes João, Maria, Pedro, Carlos, Ana ou qualquer nome comum. Use APENAS os seguintes nomes fictícios quando for necessário incluir nomes: Caio, Mévia, Tício, Semprônio, Lúcia, Públia, Quinto. ISSO É OBRIGATÓRIO e será verificado automaticamente.
- FORMATAÇÃO DOS EXEMPLOS: Texto puro obrigatório — sem asteriscos, negrito, itálico, markdown ou HTML.

FORMATAÇÃO POR CAMPO — OBRIGATÓRIO:
- Campo "dispositivo": negrito permitido e obrigatório nos marcadores hierárquicos (Art., §, I, II, a), b), etc.).
- Campos "explicacao" e "exemplos": texto absolutamente puro — sem negrito (**palavra**), sem itálico (*palavra*), sem sublinhado, sem markdown, sem HTML, sem bullets, sem hífens no início de linha. Parágrafos separados apenas por linha em branco.

${GRANULARIDADE}

DISPOSITIVOS:
${text}`;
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
//  CHAMADA 2 — Mistral: Explicação Completa (didática, densa)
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

// ── Chamada genérica a provider ───────────────────────────────────────────────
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

// ── Failover Qwen: OpenRouter(group) → GROQ(group) → Mistral M → Mistral S → Gemini → DeepSeek ──
const callDispositivos = async (messages, env, logs = null, step = "") => {
  // 1. OpenRouter group — tentar estes modelos em ordem (via OpenRouter API)
  const openRouterModels = [QWEN_OR, QWEN_OR_NEXT, META_LLAMA_INSTRUCT];
  for (const model of openRouterModels) {
    try {
      const { parsed: r, raw } = await callApi(OR_URL, model, env.OPENROUTER_API_KEY, messages, 0.4, 5000, 20000);
      if (logs) logs.push({ provider: "OpenRouter", model, ok: true, step, ts: Date.now(), raw });
      return r;
    } catch (e) {
      if (logs) logs.push({ provider: "OpenRouter", model, ok: false, error: e.message, step, ts: Date.now() });
    }
  }

  // 2. GROQ group — se OpenRouter (todos) falharem, tentar via GROQ API nesta ordem
  const groqModels = [GROQ_OPENAI_OSS, LLAMA_VERSATILE, QWEN_GROQ];
  for (const model of groqModels) {
    try {
      const { parsed: r, raw } = await callApi(GROQ_URL, model, env.GROQ_API_KEY, messages, 0.4, 5000, 20000);
      if (logs) logs.push({ provider: "Groq", model, ok: true, step, ts: Date.now(), raw });
      return r;
    } catch (e) {
      if (logs) logs.push({ provider: "Groq", model, ok: false, error: e.message, step, ts: Date.now() });
    }
  }

  console.log("[explain] OpenRouter/Groq falharam, tentando Mistral...");

  // 3. Mistral Medium
  try {
    const { parsed: r, raw } = await callApi(MISTRAL_URL, MISTRAL_MODEL, env.MISTRAL_API_KEY, messages, 0.4, 5000, 20000);
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_MODEL, ok: true, step, ts: Date.now(), raw });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_MODEL, ok: false, error: e.message, step, ts: Date.now() });
  }

  // 4. Mistral Small
  try {
    const { parsed: r, raw } = await callApi(MISTRAL_URL, MISTRAL_BACKUP1, env.MISTRAL_API_KEY, messages, 0.4, 5000, 20000);
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_BACKUP1, ok: true, step, ts: Date.now(), raw });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_BACKUP1, ok: false, error: e.message, step, ts: Date.now() });
  }

  // 5. Gemini (variant chain via callGemini)
  try {
    const r = await callGemini(messages, env, logs, step);
    if (Array.isArray(r) && r.length) return r;
  } catch (e) {
    if (logs) logs.push({ provider: "Gemini", model: "gemini-chain", ok: false, error: e.message, step, ts: Date.now() });
  }

  // 6. DeepSeek Chat — último recurso absoluto
  try {
    const { parsed: r, raw } = await callApi(DS_URL, DS_CHAT, env.DEEPSEEK_API_KEY, messages);
    if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: true, step, ts: Date.now(), raw });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: false, error: e.message, step, ts: Date.now() });
    throw new Error(`[${step}] Todos os providers falharam`);
  }
};

// ── Failover Gemini: tentar múltiplas variantes Gemini via Google API, depois OpenRouter
const callGemini = async (messages, env, logs = null, step = "exp.A") => {
  // 1. Gemini variants (Google API)
  for (const model of GEMINI_MODELS) {
    try {
      const { parsed: r, raw } = await callApi(GEMINI_URL, model, env.GEMINI_API_KEY, messages);
      if (logs) logs.push({ provider: "Gemini", model, ok: true, step, ts: Date.now(), raw });
      return r;
    } catch (e) {
      if (logs) logs.push({ provider: "Gemini", model, ok: false, error: e.message, step, ts: Date.now() });
    }
  }

  // 2. OpenRouter fallback (se todas as variantes Gemini falharem)
  const openRouterModels = [QWEN_OR, QWEN_OR_NEXT, META_LLAMA_INSTRUCT];
  for (const model of openRouterModels) {
    try {
      const { parsed: r, raw } = await callApi(OR_URL, model, env.OPENROUTER_API_KEY, messages, 0.4, 5000, 20000);
      if (logs) logs.push({ provider: "OpenRouter", model, ok: true, step, ts: Date.now(), raw });
      return r;
    } catch (e) {
      if (logs) logs.push({ provider: "OpenRouter", model, ok: false, error: e.message, step, ts: Date.now() });
    }
  }

  // Nada funcionou — devolve array vazio para o pipeline paralelizado lidar com a falta
  return [];
};

// ── Failover Mistral: Medium → Small → Gemini? → Qwen(OR→Groq→...) → DeepSeek ─────────────────────────
const callMistral = async (messages, env, logs = null, step = "exp.B") => {
  // 1. Mistral Large / primary variants
  const mistralModels = [MISTRAL_LARGE, MISTRAL_SMALL, MISTRAL_NEMO];
  for (const model of mistralModels) {
    try {
      const timeoutMs = model === MISTRAL_LARGE ? 90000 : 50000;
      const { parsed: r, raw } = await callApi(MISTRAL_URL, model, env.MISTRAL_API_KEY, messages, 0.4, 8000, timeoutMs);
      if (logs) logs.push({ provider: "Mistral", model, ok: true, step, ts: Date.now(), raw });
      return r;
    } catch (e) {
      if (logs) logs.push({ provider: "Mistral", model, ok: false, error: e.message, step, ts: Date.now() });
    }
  }

  // 2. GROQ fallback group (se Mistral falhar)
  const groqModels = [GROQ_OPENAI_OSS, LLAMA_VERSATILE, QWEN_GROQ];
  for (const model of groqModels) {
    try {
      const { parsed: r, raw } = await callApi(GROQ_URL, model, env.GROQ_API_KEY, messages, 0.4, 5000, 20000);
      if (logs) logs.push({ provider: "Groq", model, ok: true, step, ts: Date.now(), raw });
      return r;
    } catch (e) {
      if (logs) logs.push({ provider: "Groq", model, ok: false, error: e.message, step, ts: Date.now() });
    }
  }

  // 3. Último recurso: tentar extração generalizada (callDispositivos) que inclui OpenRouter/Groq/DeepSeek
  return await callDispositivos(messages, env, logs, step);
};

// ── Merge helpers ─────────────────────────────────────────────────────────────
const buildDualInput = (qwenArr, geminiArr, mistralArr) => {
  const maxLen = Math.max(
    Array.isArray(qwenArr) ? qwenArr.length : 0,
    Array.isArray(geminiArr) ? geminiArr.length : 0,
    Array.isArray(mistralArr) ? mistralArr.length : 0
  );

  const getDispositivo = (idx) => {
    if (qwenArr?.[idx]?.dispositivo) return qwenArr[idx].dispositivo;
    if (geminiArr?.[idx]?.dispositivo) return geminiArr[idx].dispositivo;
    if (mistralArr?.[idx]?.dispositivo) return mistralArr[idx].dispositivo;
    return `Dispositivo ${idx + 1}`;
  };

  return Array.from({ length: maxLen }, (_, idx) => {
    const qItem = qwenArr?.[idx] || null;
    const gItem = geminiArr?.[idx] || null;
    const mItem = mistralArr?.[idx] || null;
    return {
      dispositivo: getDispositivo(idx),
      explicacaoA: gItem?.explicacao || "",
      explicacaoB: mItem?.explicacao || "",
      exemplos: Array.isArray(qItem?.exemplos) ? qItem.exemplos : (gItem?.exemplos || mItem?.exemplos || []),
      fundamentacao: qItem?.fundamentacao || gItem?.fundamentacao || mItem?.fundamentacao || "",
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
          //  CHAMADA 1 — Qwen: dispositivos + exemplos práticos
          // ══════════════════════════════════════════════════════════════════════════
          const qwenMsgs = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: qwenUserPrompt(inputText, cls) }];
          const qwenArr = await callDispositivos(qwenMsgs, context.env, logs, "step 1");

          if (qwenArr.length === 0) {
            console.log("[explain] Qwen retornou 0 dispositivos");
            queueMetric("error", {
              errorCode: "empty_result",
              errorMessage: "Nenhum dispositivo identificado",
            });
            await sendEvent({ progress: 100, message: "Nenhum dispositivo encontrado.", result: [] });
            await writer.write(encoder.encode("data: [DONE]\n\n"));
            await writer.close();
            return;
          }

          await sendEvent({ progress: 30, message: "Dispositivos identificados e exemplos gerados" });

          // ══════════════════════════════════════════════════════════════════════════
          //  CHAMADA 2 — PARALELA: Explicação A (Teórico via Gemini) + Explicação B (Pragmático via Mistral)
          // ══════════════════════════════════════════════════════════════════════════
          const msgsA = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: teoricoExplicacaoPrompt(qwenArr, cls) }];
          const msgsB = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: pragmaticoExplicacaoPrompt(qwenArr, cls) }];

          const [resGemini, resMistral] = await Promise.allSettled([
            callGemini(msgsA, context.env, logs),
            callMistral(msgsB, context.env, logs),
          ]);

          const geminiArr  = resGemini.status === "fulfilled"  ? resGemini.value  : [];
          const mistralArr = resMistral.status === "fulfilled" ? resMistral.value : [];

          console.log(`[explain] Explicação A (Gemini-chain): ${resGemini.status} (${geminiArr.length})`);
          console.log(`[explain] Explicação B (Mistral-chain): ${resMistral.status} (${mistralArr.length})`);

          // Se ambas falharam, lança erro para cair no fallback total
          if (geminiArr.length === 0 && mistralArr.length === 0) {
            throw new Error("Ambas explicações (A + B) falharam");
          }

          const dualInput = buildDualInput(qwenArr, geminiArr, mistralArr);

          await sendEvent({ progress: 55, message: "Duas explicações geradas, iniciando fusão e validação..." });

          // ══════════════════════════════════════════════════════════════════
          //  CHAMADA 3 — FUSÃO + VALIDAÇÃO: ordem preferencial de modelos
          //  Preferência: DeepSeek Reasoner -> DeepSeek Chat -> OpenRouter -> Gemini -> Mistral -> Qwen
          // ══════════════════════════════════════════════════════════════════
          const valMsgs = [{ role: "system", content: SYS_FUSION }, { role: "user", content: mergeValidatePrompt(dualInput, cls) }];
          try {
            let fused = null;
            // 1) DeepSeek Reasoner (primary, long timeout)
            try {
              const { parsed: valArr, raw: valRaw } = await callApi(DS_URL, DS_REASONER, context.env.DEEPSEEK_API_KEY, valMsgs, 0.3, 8000, 60000);
              if (logs) logs.push({ provider: "DeepSeek", model: DS_REASONER, ok: true, step: "fusão", ts: Date.now(), raw: valRaw });
              console.log("[explain] DeepSeek Reasoner (fusão+validação): sucesso");
              fused = applyMergeValidation(dualInput, valArr);
            } catch (reasonerErr) {
              if (logs) logs.push({ provider: "DeepSeek", model: DS_REASONER, ok: false, error: reasonerErr.message, step: "fusão", ts: Date.now() });
              console.log(`[explain] DeepSeek Reasoner falhou (${reasonerErr.message})`);
            }

            // 2) DeepSeek Chat
            if (!fused) {
              try {
                const { parsed: valArr, raw: valRaw } = await callApi(DS_URL, DS_CHAT, context.env.DEEPSEEK_API_KEY, valMsgs, 0.3, 8000, 20000);
                if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: true, step: "fusão", ts: Date.now(), raw: valRaw });
                console.log("[explain] DeepSeek Chat (fusão+validação): sucesso");
                fused = applyMergeValidation(dualInput, valArr);
              } catch (chatErr) {
                if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: false, error: chatErr.message, step: "fusão", ts: Date.now() });
                console.log(`[explain] DeepSeek Chat falhou (${chatErr.message})`);
              }
            }

            // 3) OpenRouter chain
            if (!fused) {
              for (const model of OPENROUTER_FUS_MODELS) {
                try {
                  const { parsed: valArr, raw: valRaw } = await callApi(OR_URL, model, context.env.OPENROUTER_API_KEY, valMsgs, 0.3, 8000, 20000);
                  if (logs) logs.push({ provider: "OpenRouter", model, ok: true, step: "fusão", ts: Date.now(), raw: valRaw });
                  console.log(`[explain] OpenRouter (${model}) (fusão): sucesso`);
                  fused = applyMergeValidation(dualInput, valArr);
                  break;
                } catch (orErr) {
                  if (logs) logs.push({ provider: "OpenRouter", model, ok: false, error: orErr.message, step: "fusão", ts: Date.now() });
                  console.log(`[explain] OpenRouter (${model}) falhou (${orErr.message})`);
                }
              }
            }
            // If still not fused, respect policy: DO NOT call any models beyond DeepSeek/OpenRouter.
            if (!fused) {
              if (logs) logs.push({ provider: "fallback", model: "raw", ok: true, step: "fusão-raw", ts: Date.now() });
              fused = dualInput.map(d => ({
                dispositivo: d.dispositivo,
                explicacao: d.explicacaoA || d.explicacaoB || "",
                exemplos: d.exemplos,
                jurisprudencia: null,
                pena: null,
                fundamentacao: d.fundamentacao,
              }));
            }

            result = fused || [];
          } catch (pipeErr) {
            // ── Fallback total: tentar DeepSeek Reasoner -> DeepSeek Chat -> OpenRouter chain
            console.log(`[explain] Pipeline falhou (${pipeErr.message}), tentando DeepSeek fallback total`);
            await sendEvent({ progress: 50, message: "Recalculando via modelo principal..." });
            const fbMsgs = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: fullFallbackPrompt(inputText) }];
            try {
              try {
                const { parsed: fbArr, raw: fbRaw } = await callApi(DS_URL, DS_REASONER, context.env.DEEPSEEK_API_KEY, fbMsgs, 0.4, 8000, 60000);
                result = normalizeFullResult(fbArr);
                if (logs) logs.push({ provider: "DeepSeek", model: DS_REASONER, ok: true, step: "fallback-total", ts: Date.now(), raw: fbRaw });
              } catch (reasonerFbErr) {
                if (logs) logs.push({ provider: "DeepSeek", model: DS_REASONER, ok: false, error: reasonerFbErr.message, step: "fallback-total", ts: Date.now() });
                try {
                  const { parsed: fbArr, raw: fbRaw } = await callApi(DS_URL, DS_CHAT, context.env.DEEPSEEK_API_KEY, fbMsgs, 0.4, 8000, 60000);
                  result = normalizeFullResult(fbArr);
                  if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: true, step: "fallback-total", ts: Date.now(), raw: fbRaw });
                } catch (chatFbErr) {
                  if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: false, error: chatFbErr.message, step: "fallback-total", ts: Date.now() });
                  let fbSuccess = false;
                  for (const model of OPENROUTER_FUS_MODELS) {
                    try {
                      const { parsed: fbArr, raw: fbRaw } = await callApi(OR_URL, model, context.env.OPENROUTER_API_KEY, fbMsgs, 0.4, 8000, 60000);
                      result = normalizeFullResult(fbArr);
                      if (logs) logs.push({ provider: "OpenRouter", model, ok: true, step: "fallback-total", ts: Date.now(), raw: fbRaw });
                      fbSuccess = true;
                      break;
                    } catch (orFbErr) {
                      if (logs) logs.push({ provider: "OpenRouter", model, ok: false, error: orFbErr.message, step: "fallback-total", ts: Date.now() });
                    }
                  }
                  if (!fbSuccess) {
                    if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: false, error: chatFbErr.message, step: "fallback-total", ts: Date.now() });
                    throw chatFbErr;
                  }
                }
              }
              if (!result) result = [];
              if (logs && Array.isArray(result)) logs.push({ provider: "DeepSeek", model: "fallback-total", ok: true, step: "fallback-total", ts: Date.now(), raw: JSON.stringify(result).slice(0, 2000) });
            } catch (fbErr) {
              if (logs) logs.push({ provider: "DeepSeek", model: "fallback-total", ok: false, error: fbErr.message, step: "fallback-total", ts: Date.now() });
              throw fbErr;
            }
            console.log(`[explain] DeepSeek fallback total: sucesso (${result.length} dispositivos)`);
          }

          await sendEvent({ progress: 90, message: "Fusão, validação e jurisprudências concluídas" });

        } catch (pipeErr) {
          // ── Fallback total: tentar DeepSeek Reasoner -> DeepSeek Chat -> OpenRouter chain (EXCLUSIVO)
          console.log(`[explain] Pipeline falhou (${pipeErr.message}), tentando DeepSeek fallback total`);
          await sendEvent({ progress: 50, message: "Recalculando via modelo principal..." });

          const fbMsgs = [{ role: "system", content: SYS_EXTRACTION }, { role: "user", content: fullFallbackPrompt(inputText) }];
          try {
            let fbResult = null;
            // 1) DeepSeek Reasoner
            try {
              const { parsed: fbArr, raw: fbRaw } = await callApi(DS_URL, DS_REASONER, context.env.DEEPSEEK_API_KEY, fbMsgs, 0.4, 8000, 60000);
              fbResult = normalizeFullResult(fbArr);
              if (logs) logs.push({ provider: "DeepSeek", model: DS_REASONER, ok: true, step: "fallback-total", ts: Date.now(), raw: fbRaw });
            } catch (reasonerFbErr) {
              if (logs) logs.push({ provider: "DeepSeek", model: DS_REASONER, ok: false, error: reasonerFbErr.message, step: "fallback-total", ts: Date.now() });
              // 2) DeepSeek Chat
              try {
                const { parsed: fbArr, raw: fbRaw } = await callApi(DS_URL, DS_CHAT, context.env.DEEPSEEK_API_KEY, fbMsgs, 0.4, 8000, 60000);
                fbResult = normalizeFullResult(fbArr);
                if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: true, step: "fallback-total", ts: Date.now(), raw: fbRaw });
              } catch (chatFbErr) {
                if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: false, error: chatFbErr.message, step: "fallback-total", ts: Date.now() });
                // 3) OpenRouter chain (specified list)
                let fbSuccess = false;
                for (const model of OPENROUTER_FUS_MODELS) {
                  try {
                    const { parsed: fbArr, raw: fbRaw } = await callApi(OR_URL, model, context.env.OPENROUTER_API_KEY, fbMsgs, 0.4, 8000, 60000);
                    fbResult = normalizeFullResult(fbArr);
                    if (logs) logs.push({ provider: "OpenRouter", model, ok: true, step: "fallback-total", ts: Date.now(), raw: fbRaw });
                    fbSuccess = true;
                    break;
                  } catch (orFbErr) {
                    if (logs) logs.push({ provider: "OpenRouter", model, ok: false, error: orFbErr.message, step: "fallback-total", ts: Date.now() });
                  }
                }
                if (!fbSuccess) {
                  if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: false, error: chatFbErr.message, step: "fallback-total", ts: Date.now() });
                  throw chatFbErr;
                }
              }
            }
            result = fbResult || [];
            if (logs && Array.isArray(result)) logs.push({ provider: "DeepSeek", model: "fallback-total", ok: true, step: "fallback-total", ts: Date.now(), raw: JSON.stringify(result).slice(0, 2000) });
          } catch (fbErr) {
            if (logs) logs.push({ provider: "DeepSeek", model: "fallback-total", ok: false, error: fbErr.message, step: "fallback-total", ts: Date.now() });
            throw fbErr;
          }
          console.log(`[explain] DeepSeek fallback total: sucesso (${result.length} dispositivos)`);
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
