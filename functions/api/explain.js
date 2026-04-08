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
import { segmentLegalText } from "../_lib/legal-segmentation.js";
import {
  splitLegalTextIntoStructuralBlocks,
  preformatBlocksForPrompt,
  buildStructureHint,
  ensureBlocksNotMonolithic,
} from "../_lib/legal-structure-parser.js";
import { validateFinalOutput } from "../_lib/output-validator.js";
import { sanitizeExplanationText } from "../_lib/explanation-sanitizer.js";
import { buildExampleSpec, validateExamplesAgainstSpec } from "../_lib/example-spec-builder.js";

// Extrai o primeiro array JSON válido da resposta — sobrevive a texto extra,
// múltiplos blocos de código e formatação inesperada do modelo
const extractJson = (str) => {
  // 1. Remove tags <think> de modelos de raciocínio
  let s = str.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  // 2. Tenta parse direto
  try { return JSON.parse(s); } catch { /* continua */ }
  // 3. Remove code fences e tenta de novo
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/m, "").trim();
  try { return JSON.parse(s); } catch { /* continua */ }
  // 4. Extrai o primeiro bloco [...] ou {...} da string (ignora texto ao redor)
  const arrMatch = s.match(/(\[[\s\S]*\])/);
  if (arrMatch) { try { return JSON.parse(arrMatch[1]); } catch { /* continua */ } }
  const objMatch = s.match(/(\{[\s\S]*\})/);
  if (objMatch) { try { return JSON.parse(objMatch[1]); } catch { /* continua */ } }
  // 5. Sanitiza chars de controle dentro de strings JSON (Mistral retorna newlines literais)
  const sanitize = (t) => {
    let r = ""; let inStr = false; let esc = false;
    for (const ch of t) {
      if (esc) { r += ch; esc = false; continue; }
      if (ch === "\\" && inStr) { r += ch; esc = true; continue; }
      if (ch === '"') { r += ch; inStr = !inStr; continue; }
      if (inStr && ch === "\n") { r += "\\n"; continue; }
      if (inStr && ch === "\r") { r += "\\r"; continue; }
      if (inStr && ch === "\t") { r += "\\t"; continue; }
      r += ch;
    }
    return r;
  };
  const san = sanitize(s);
  try { return JSON.parse(san); } catch { /* continua */ }
  const sanArr = san.match(/(\[[\s\S]*\])/);
  if (sanArr) { try { return JSON.parse(sanArr[1]); } catch { /* continua */ } }
  // 6. Reparo de JSON truncado (resposta cortada por limite de tokens)
  const suffixes = ['"}]', '"}', '"]}', '"]', ']'];
  for (const sfx of suffixes) { try { return JSON.parse(san + sfx); } catch { /* continua */ } }
  const partialArr = san.match(/(\[[\s\S]*)/);
  if (partialArr) {
    for (const sfx of suffixes) { try { return JSON.parse(partialArr[1] + sfx); } catch { /* continua */ } }
  }
  throw new Error("JSON inválido retornado pelo modelo");
};

// ── URLs e Modelos ────────────────────────────────────────────────────────────
const GROQ_URL    = "https://api.groq.com/openai/v1/chat/completions";
const OR_URL      = "https://openrouter.ai/api/v1/chat/completions";
const DS_URL      = "https://api.deepseek.com/chat/completions";
const MISTRAL_URL = "https://api.mistral.ai/v1/chat/completions";
const GEMINI_URL  = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

const QWEN_GROQ      = "qwen/qwen3-32b";                  // Groq, 131K ctx — melhor qualidade p/ exemplos
const QWEN_OR        = "openai/gpt-oss-120b:free";        // free on OpenRouter — testado jul/2025
const MISTRAL_MODEL  = "mistral-medium-latest";            // Mistral API — equilíbrio velocidade/qualidade
const MISTRAL_BACKUP1 = "mistral-small-latest";            // Mistral API backup — testado jul/2025
const DS_CHAT        = "deepseek-chat";
const DS_REASONER    = "deepseek-reasoner";
const GEMINI_MODEL   = "gemini-2.5-flash";

// ── Prompt de sistema ─────────────────────────────────────────────────────────
const SYS = "Você é um professor de direito brasileiro, especialista em todas as áreas (penal, civil, constitucional, administrativo, tributário, trabalhista, etc.). Sua missão é ensinar de forma clara, didática e precisa. Retorne APENAS JSON válido, sem texto antes ou depois, sem blocos de código markdown. Nos campos 'explicacao' e 'exemplos' use texto absolutamente puro (sem asteriscos, negrito, itálico, HTML ou markdown). No campo 'dispositivo', use **negrito** apenas nos marcadores hierárquicos (Art., §, I, II, a), b), etc.)."; 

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

Se o texto não contiver nenhum dispositivo legal identificável, retorne: []`;

// ══════════════════════════════════════════════════════════════════════════════
//  CHAMADA 1 — Qwen: Dispositivo + Exemplos Práticos
// ══════════════════════════════════════════════════════════════════════════════

const qwenUserPrompt = (text, cls = {}) => {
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

${GRANULARIDADE}

${cls._structureHint || ''}
DISPOSITIVOS:
${text}`;
};

// ── Contexto dinâmico por ramo ────────────────────────────────────────────────
const CONTEXTO_RAMO = {
  penal: `
    - Foque restritamente na conduta, na hipótese normativa e no objeto material.
    - PROIBIDO usar boilerplate penal (como "ação penal pública", "admite tentativa", "sujeito ativo", "sujeito passivo", "bem jurídico protegido", "crime impossível") a menos que ESSES TERMOS estejam explicitamente no texto ou sejam o núcleo indispensável para entender o dispositivo isolado.
    - É estritamente proibido extrapolar para continuidade delitiva, concurso de crimes ou causas de aumento não expressas no trecho exato julgado.
    - Extraia a pena apenas para o campo separado.`,

  constitucional: `
    - NÃO existe "pena" neste contexto. Omita qualquer referência.
    - Foque expressamente no princípio, regra ou garantia definidos pelo texto.
    - Não insira reflexões filosóficas. Explique apenas a carga normativa (como se aplica, o que protege, a quem se destina).`,

  tributário: `
    - NÃO existe "pena criminal" neste contexto.
    - Identifique restritamente: hipótese de incidência, base de cálculo, obrigações ou sujeitos definidos no texto.
    - Evite discussões teóricas profundas sobre as espécies tributárias salvo se o dispositivo for puramente conceitual.`,

  trabalhista: `
    - NÃO existe "pena privativa de liberdade".
    - Resuma-se a explicar qual é o direito, a verba, o prazo ou a obrigação em questão.`,

  civil: `
    - NÃO existe "pena" neste contexto.
    - Limite-se aos requisitos, prazo ou efeitos patrimoniais/pessoais diretos do artigo. Evite digressões históricas ou de direito comparado.`,

  administrativo: `
    - Sanções são administrativas, não penais.
    - Foco na competência, descrição da infração administrativa ou procedimento abordado.`,

  processual: `
    - Foco restrito: quem tem legitimidade, qual o prazo, qual o recurso ou efeito processual.
    - Não desvie para discutir o direito material de fundo.`,

  misto: `
    - Trate as consequências abordadas restritivamente. Sem digressões teóricas.`,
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

const mistralExplicacaoPrompt = (items, cls = {}) => {
  const list = items.map((it, i) => {
    return `--- Dispositivo ${i + 1} ---\n${(it.dispositivo || "").slice(0, 500)}`;
  }).join("\n\n");
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nCONTEXTO DO RAMO (${cls.ramo.toUpperCase()}):${contextoRamo}\n` : "";
  const penaRule = cls.tem_pena
    ? "- Quando houver previsão de pena, mencione de forma genérica 'penas previstas (ver campo pena)' no quarto bloco — nunca repita a pena textual."
    : "- NÃO mencione pena privativa de liberdade nem multa penal neste contexto — o ramo identificado não prevê isso.";

  return `Para cada dispositivo abaixo, escreva uma EXPLICAÇÃO ESTRUTURADA em EXATAMENTE 4 blocos separados por UMA linha em branco.

Regras estritas para a explicação:
- A explicação deve conter EXATAMENTE 4 blocos (não mais, não menos), separados entre si por UMA linha em branco (\n\n).
- Não use listas com bullets, nenhum título de seção, nem subtítulos — apenas texto corrido.
- O bloco 2 pode ser mais extenso quando necessário para cobrir todos os itens enumerados do dispositivo.
${penaRule}

Os 4 blocos devem obedecer ESTRITAMENTE à seguinte ordem e função direta ao ponto:
1) Regra Principal (1-2 frases): O que exatamente esse bloco de texto proíbe, permite, define ou disciplina? Sem jargões desnecessários.
2) Elementos e Hipóteses (variável): Quais são os limites estruturais do bloco? Se enumerar incisos/alíneas, defina APENAS O QUE A LEI DIZ sobre cada um, para distingui-los. Não adicione taxonomias próprias.
3) O que o distingue das vizinhanças (1-2 frases): Há uma ressalva importante? Ele se diferencia do caput ou do parágrafo anterior? Aplica-se sob qual condição?
4) Consequência Normativa (1-2 frases): Qual o desdobramento lógico (obrigação, poder, sanção não limitadora de liberdade)? Não repita a pena textual.

PROIBIÇÕES ABSOLUTAS:
- NÃO use linguagem de manual doutrinário ("temos aqui...", "a doutrina majoritária", "classifica-se como").
- NÃO construa afirmações gratuitas sobre ação penal, tentativa, concurso de crimes ou bem jurídico genérico, salvo se o texto julgado versar intrinsecamente e especificamente sobre isso.
- Seja sóbrio, objetivo e pautado apenas na literalidade útil para entender O QUE É este dispositivo. Mantenha a precisão técnica sem excessos explicativos.

FORMATAÇÃO DO CAMPO "explicacao" — TEXTO PURO OBRIGATÓRIO: Sem negrito (**palavra** ou <strong>), sem itálico (*palavra* ou <em>), sem sublinhado, sem markdown, sem HTML, sem bullets, sem hífens no início de linha. Termos em latim sem delimitadores. Parágrafos separados apenas por linha em branco.

${ramoSection}
Retorne um array JSON NA MESMA ORDEM dos dispositivos recebidos:
[
  {
    "explicacao": "Texto da explicação com EXATAMENTE 4 blocos separados por uma linha em branco. Cada bloco com 2–4 frases."
  }
]

${list}`;
};

// ══════════════════════════════════════════════════════════════════════════════
//  CHAMADA 3 — DeepSeek Reasoner: Fusão + Validação + Jurisprudência
// ══════════════════════════════════════════════════════════════════════════════

const mergeValidatePrompt = (items, cls = {}) => {
  const list = items.map((it, i) => {
    return `--- Dispositivo ${i + 1} ---
DISPOSITIVO: ${(it.dispositivo || "").slice(0, 500)}
EXPLICAÇÃO A (Gemini): ${it.explicacaoA || "(não disponível)"}
EXPLICAÇÃO B (Mistral): ${it.explicacaoB || "(não disponível)"}`;
  }).join("\n\n");
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nCONTEXTO DO RAMO (${cls.ramo.toUpperCase()}):${contextoRamo}\n` : "";
  const penaField = cls.tem_pena
    ? `- Extraia a descrição da pena (quando houver previsão expressa no dispositivo) e retorne-a como string no campo "pena". Se não houver pena, retorne null.`
    : `- O campo "pena" deve ser SEMPRE null neste ramo — não existe pena privativa de liberdade ou multa penal aplicável.`;

  return `Você receberá dispositivos legais, cada um com DUAS explicações independentes (A e B) geradas por modelos diferentes.

Para CADA dispositivo, gere um único objeto final com os campos obrigatórios indicados abaixo.
${ramoSection}
REGRA CRÍTICA — O CAMPO "explicacao" É UM TEXTO FINAL PARA O LEITOR:
- NUNCA mencione "Explicação A", "Explicação B", "o modelo anterior", "Gemini", "Mistral" ou qualquer fonte.
- NUNCA inclua comparações entre fontes: frases como "A incorretamente...", "B omitiu...", "diferentemente de A..." são proibidas.
- NUNCA exponha seu raciocínio de validação, processo de fusão ou meta-comentários sobre as explicações recebidas.
- Se B estava errado, simplesmente escreva a versão correta — sem mencionar o erro de B.
- Imagine que o leitor nunca viu as explicações A e B. O texto deve ser autocontido e direto.

REGRAS GERAIS DE FUSÃO:
- Combine o melhor das duas explicações: preserve detalhes corretos de A e B; corrija erros factuais ou jurídicos silenciosamente.
- NÃO resuma nem encurte: a explicação final deve ser tão completa ou mais completa que as originais.
- Quando o dispositivo contém itens enumerados (incisos, alíneas, parágrafos), a explicação final DEVE definir e explicar CADA item individualmente. Se uma das explicações omitiu algum item, complete com base no texto legal e seu conhecimento jurídico.

FORMATAÇÃO DOS CAMPOS "explicacao" E "exemplos" — TEXTO PURO OBRIGATÓRIO: Sem negrito (**palavra** ou <strong>), sem itálico (*palavra* ou <em>), sem sublinhado, sem markdown, sem HTML, sem bullets, sem hífens no início de linha. Termos em latim sem delimitadores. Parágrafos separados apenas por linha em branco. EXCEÇÃO: o campo "dispositivo" (gerado pelo Qwen) já chega com negrito nos marcadores hierárquicos — preserve-o como está, não remova.

ESTRUTURA OBRIGATÓRIA DA EXPLICAÇÃO (campo "explicacao"):
- 4 blocos curtos, sóbrios e diretos, separados por linha em branco: (1) regra principal, (2) elementos, (3) distinções, (4) consequências normativas.
- Mantenha-se absolutamente ancorado na letra da lei. É PROIBIDO incluir doutrina genérica, jargão penal desnecessário (como menções a ação penal e tentativa quando o dispositivo não disser a respeito) e explicações professoralmente extensas.
- Preserve a precisão técnica sem afogar em informações não solicitadas pelo núcleo restrito do texto legal.
- O campo "explicacao" NÃO deve conter a pena textual; coloque-a apenas em "pena".

CAMPO "pena":
${penaField}
- O campo "explicacao" NÃO pode repetir a pena.

CAMPO "jurisprudencia":
- Inclua súmulas vinculantes, súmulas do STF, STJ ou TST e teses de repercussão geral diretamente relacionadas ao dispositivo. Para cada entrada, cite o número, o tribunal e o enunciado resumido.
- Ao final, inclua também a fundamentação legal (artigos de lei e CF aplicáveis), separada por ponto-e-vírgula.
- Formato: "Súmula 685 do STF: É inconstitucional toda modalidade de provimento... | Lei 8.112/1990, art. 11; CF/88, art. 37, II."
- Retorne null SOMENTE se genuinamente não houver nenhuma súmula ou tese relevante para o tema.

CAMPO "fundamentacao":
- Preserve o campo "fundamentacao" enviado originalmente pelo Qwen (quando disponível). Se a validação trouxer uma fundamentação mais precisa, use-a; caso contrário, mantenha a fundamentacao original.

Retorne um array JSON NA MESMA ORDEM:
[
  {
    "explicacao": "explicação fundida, com EXATAMENTE 4 blocos (2–4 frases cada)",
    "pena": "Descrição textual da pena ou null",
    "jurisprudencia": "Súmula X do STF: ... | Súmula Y do STJ: ... ou null",
    "fundamentacao": "Texto da fundamentação (preservar o original quando aplicável)"
  }
]

${list}`;
};
// ══════════════════════════════════════════════════════════════════════════════
//  Geração Orientada de Exemplos (Passo Final)
// ══════════════════════════════════════════════════════════════════════════════

const examplesPrompt = (dispositivo, explicacao, spec) => {
  return `Você é um gerador de exemplos cirúrgicos para flashcards jurídicos.
Sua missão é ilustrar ESPECIFICAMENTE o fragmento legal abaixo, baseando-se RIGOROSAMENTE nas restrições fornecidas.

=== DADOS DO DISPOSITIVO ===
DISPOSITIVO: ${dispositivo}
EXPLICAÇÃO TÉCNICA: ${explicacao}

=== RESTRIÇÕES DO ESPECIFICADOR (ExampleSpec) ===
VERBOS NUCLEARES: ${spec.nuclearVerbs.join(", ") || "N/A"}
OBJETOS MATERIAIS: ${spec.materialObjects.join(", ") || "N/A"}
HIPÓTESES INTERNAS PARA ILUSTRAR:
${spec.internalHypotheses.map(h => `- ${h}`).join("\n")}
PROIBIDO USAR (Objetos de Blocos Vizinhos): ${spec.excludedObjects.join(", ") || "Nenhum"}
DISTINÇÕES CRÍTICAS (NÃO VIOLE):
${spec.neighboringDistinctions.map(d => `- ${d}`).join("\n")}

=== REGRAS DE GERAÇÃO ===
1. Crie exatamente 1 exemplo PARA CADA "HIPÓTESE INTERNA" listada (se houver 3 hipóteses, crie 3 exemplos no total). Se a hipótese for única ("regra geral"), crie 2 exemplos (um aplicando e um não aplicando a regra).
2. O exemplo DEVE usar os "Verbos Nucleares" compatíveis com o texto e mirar nos "Objetos Materiais".
3. É ESTRITAMENTE PROIBIDO usar os "Objetos de Blocos Vizinhos". Isso gera cross-contamination estrutural.
4. É ESTRITAMENTE PROIBIDO violar as "Distinções Críticas".
5. Não narre sobre concurso de agentes se o artigo não prever isso. Seja cirúrgico.
6. COMPRIMENTO: Entre 40 e 90 palavras por exemplo. Deixe claro o PORQUÊ a regra recai ou não sobre a ação narrada.
7. Use Nomes Fictícios: Caio, Mévia, Tício, Semprônio.

RETORNO: Apenas um array JSON de strings.
[
   "Caio fez X. O dispositivo incide porque o verbo Y e o objeto Z estão caracterizados.",
   "Mévia fez W. A conduta não configura a regra, pois falta a exigência V."
]`;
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
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (e) {
    clearTimeout(timer);
    if (e.name === "AbortError") throw new Error(`Timeout (${Math.round(timeoutMs / 1000)}s)`);
    throw e;
  }
};

// ── Failover Qwen: Groq → OpenRouter → Mistral M → Mistral S → Gemini → DeepSeek ──
const callQwen = async (messages, env, logs = null, step = "") => {
  // 1. Groq — qwen/qwen3-32b (rápido, gratuito)
  try {
    const r = await callApi(GROQ_URL, QWEN_GROQ, env.VITE_GROQ_KEY, messages, 0.4, 5000, 20000);
    if (logs) logs.push({ provider: "Groq", model: QWEN_GROQ, ok: true, step, ts: Date.now() });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "Groq", model: QWEN_GROQ, ok: false, error: e.message, step, ts: Date.now() });
  }

  // 2. OpenRouter — qwen/qwen3-235b-a22b-2507 (melhor qualidade)
  try {
    const r = await callApi(OR_URL, QWEN_OR, env.VITE_OPENROUTER_KEY, messages, 0.4, 5000, 20000);
    if (logs) logs.push({ provider: "OpenRouter", model: QWEN_OR, ok: true, step, ts: Date.now() });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "OpenRouter", model: QWEN_OR, ok: false, error: e.message, step, ts: Date.now() });
  }

  console.log("[explain] Groq/OpenRouter falharam, tentando Mistral...");

  // 3. Mistral Medium
  try {
    const r = await callApi(MISTRAL_URL, MISTRAL_MODEL, env.VITE_MISTRAL_KEY, messages, 0.4, 5000, 20000);
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_MODEL, ok: true, step, ts: Date.now() });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_MODEL, ok: false, error: e.message, step, ts: Date.now() });
  }

  // 4. Mistral Small
  try {
    const r = await callApi(MISTRAL_URL, MISTRAL_BACKUP1, env.VITE_MISTRAL_KEY, messages, 0.4, 5000, 20000);
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_BACKUP1, ok: true, step, ts: Date.now() });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_BACKUP1, ok: false, error: e.message, step, ts: Date.now() });
  }

  // 5. Gemini
  try {
    const r = await callApi(GEMINI_URL, GEMINI_MODEL, env.VITE_GEMINI_KEY, messages);
    if (logs) logs.push({ provider: "Gemini", model: GEMINI_MODEL, ok: true, step, ts: Date.now() });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "Gemini", model: GEMINI_MODEL, ok: false, error: e.message, step, ts: Date.now() });
  }

  // 6. DeepSeek Chat — último recurso absoluto
  try {
    const r = await callApi(DS_URL, DS_CHAT, env.VITE_DEEPSEEK_KEY, messages);
    if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: true, step, ts: Date.now() });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: false, error: e.message, step, ts: Date.now() });
    throw new Error(`[${step}] Todos os providers falharam`);
  }
};

// ── Failover Gemini: Gemini 2.5 Flash → Mistral → Qwen ──────────────
const callGemini = async (messages, env, logs = null, step = "exp.A") => {
  try {
    const r = await callApi(GEMINI_URL, GEMINI_MODEL, env.VITE_GEMINI_KEY, messages);
    console.log("[explain] Gemini 2.5 Flash: sucesso");
    if (logs) logs.push({ provider: "Gemini", model: GEMINI_MODEL, ok: true, step, ts: Date.now() });
    return r;
  } catch (e1) {
    console.log(`[explain] Gemini falhou (${e1.message}), tentando Mistral como backup`);
    if (logs) logs.push({ provider: "Gemini", model: GEMINI_MODEL, ok: false, error: e1.message, step, ts: Date.now() });
    return await callMistral(messages, env, logs, step, true);
  }
};

// ── Failover Mistral: Medium → Small → Gemini? → Qwen(OR→Groq→...) → DeepSeek ─────────────────────────
const callMistral = async (messages, env, logs = null, step = "exp.B", skipGemini = false) => {
  // 1. Mistral Medium
  try {
    const r = await callApi(MISTRAL_URL, MISTRAL_MODEL, env.VITE_MISTRAL_KEY, messages, 0.4, 8000, 50000);
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_MODEL, ok: true, step, ts: Date.now() });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_MODEL, ok: false, error: e.message, step, ts: Date.now() });
  }
  // 2. Mistral Small
  try {
    const r = await callApi(MISTRAL_URL, MISTRAL_BACKUP1, env.VITE_MISTRAL_KEY, messages, 0.4, 5000, 45000);
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_BACKUP1, ok: true, step, ts: Date.now() });
    return r;
  } catch (e) {
    if (logs) logs.push({ provider: "Mistral", model: MISTRAL_BACKUP1, ok: false, error: e.message, step, ts: Date.now() });
  }
  // 3. Gemini (salvo se já falhou e pulamos a etapa)
  if (!skipGemini) {
    try {
      const r = await callApi(GEMINI_URL, GEMINI_MODEL, env.VITE_GEMINI_KEY, messages);
      if (logs) logs.push({ provider: "Gemini", model: GEMINI_MODEL, ok: true, step, ts: Date.now() });
      return r;
    } catch (e) {
      if (logs) logs.push({ provider: "Gemini", model: GEMINI_MODEL, ok: false, error: e.message, step, ts: Date.now() });
    }
  }
  // 4. Qwen via OpenRouter/Groq
  return await callQwen(messages, env, logs, step);
};

// ── Merge helpers ─────────────────────────────────────────────────────────────
const buildDualInput = (qwenArr, geminiArr, mistralArr) => {
  return qwenArr.map((qItem, idx) => {
    const gItem = idx < geminiArr.length ? geminiArr[idx] : null;
    const mItem = idx < mistralArr.length ? mistralArr[idx] : null;
    return {
      dispositivo: qItem.dispositivo,
      explicacaoA: gItem?.explicacao || "",
      explicacaoB: mItem?.explicacao || "",
      exemplos: Array.isArray(qItem.exemplos) ? qItem.exemplos : [],
      fundamentacao: qItem.fundamentacao,
      // Pena determinística da segmentação (prioridade sobre IA)
      _resolvedPenalty: qItem._resolvedPenalty || null,
    };
  });
};

const applyMergeValidation = (dualInput, valArr) => {
  return dualInput.map((item, idx) => {
    const v = idx < valArr.length ? valArr[idx] : null;
    // Pena determinística tem prioridade absoluta sobre o que a IA retornou
    const aiPena = v?.pena ?? null;
    const deterministicPena = item._resolvedPenalty || null;
    const finalPena = deterministicPena || aiPena;
    return {
      dispositivo: item.dispositivo,
      explicacao: v?.explicacao || item.explicacaoA || item.explicacaoB || "",
      exemplos: Array.isArray(item.exemplos)
        ? item.exemplos.map(ex => typeof ex === 'string' ? ex : (ex?.texto || ex?.exemplo || ex?.descricao || JSON.stringify(ex)))
        : [],
      jurisprudencia: v?.jurisprudencia && v.jurisprudencia !== "null" ? v.jurisprudencia : null,
      pena: finalPena,
      fundamentacao: v?.fundamentacao || item.fundamentacao || "",
    };
  });
};

// ── Normaliza resultado do fallback total ─────────────────────────────────────
const normalizeFullResult = (arr) => arr.map(item => {
  return {
    dispositivo: item.dispositivo || "",
    explicacao: item.explicacao || item.traducao || "",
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

          // ══════════════════════════════════════════════════════════════════
          //  PRÉ-PARSER ESTRUTURAL — segmenta texto bruto antes da IA
          // ══════════════════════════════════════════════════════════════════
          const structuralBlocks = splitLegalTextIntoStructuralBlocks(inputText);
          const structureHint = buildStructureHint(structuralBlocks);
          const promptText = structuralBlocks.length > 1
            ? preformatBlocksForPrompt(structuralBlocks)
            : inputText;
          console.log(`[explain] Pré-parser: ${structuralBlocks.length} blocos estruturais detectados`);
          if (isDev) logs.push({ provider: "StructParser", model: "heuristic", ok: true, step: "pre-parse", blockCount: structuralBlocks.length, ts: Date.now() });

          // Injeta dica estrutural no cls para o prompt
          cls._structureHint = structureHint;
          
          // ══════════════════════════════════════════════════════════════════════════
          //  CHAMADA 1 — Qwen: dispositivos + exemplos práticos
          // ══════════════════════════════════════════════════════════════════════════
          const qwenMsgs = [{ role: "system", content: SYS }, { role: "user", content: qwenUserPrompt(promptText, cls) }];
          let qwenArr = await callQwen(qwenMsgs, context.env, logs, "step 1");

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

          // ══════════════════════════════════════════════════════════════════
          //  ANTI-MONOLITO — garante que blocos monolíticos sejam divididos
          // ══════════════════════════════════════════════════════════════════
          const preAntiMonolito = qwenArr.length;
          qwenArr = ensureBlocksNotMonolithic(qwenArr);
          if (qwenArr.length !== preAntiMonolito) {
            console.log(`[explain] Anti-monolito: ${preAntiMonolito} → ${qwenArr.length} itens`);
            if (isDev) logs.push({ provider: "AntiMonolito", model: "heuristic", ok: true, step: "anti-monolito", before: preAntiMonolito, after: qwenArr.length, ts: Date.now() });
          }

          await sendEvent({ progress: 25, message: "Dispositivos identificados, classificando estrutura jurídica..." });

          // ══════════════════════════════════════════════════════════════════
          //  SEGMENTAÇÃO JURÍDICA — classifica e filtra blocos não-autônomos
          // ══════════════════════════════════════════════════════════════════
          const { explainableItems, debugLog: segDebugLog } = segmentLegalText(qwenArr);
          console.log(`[explain] Segmentação: ${qwenArr.length} blocos → ${explainableItems.length} itens explicáveis`);
          segDebugLog.forEach(msg => console.log(msg));
          if (isDev) logs.push({ provider: "Segmentação", model: "heuristic", ok: true, step: "segmentação", details: segDebugLog, ts: Date.now() });

          // Usa itens segmentados no lugar do array bruto do Qwen
          const segmentedArr = explainableItems;

          await sendEvent({ progress: 30, message: `${segmentedArr.length} dispositivos autônomos identificados, gerando explicações...` });

          // ══════════════════════════════════════════════════════════════════
          //  CHAMADA 2 — PARALELA: Gemini + Mistral (duas explicações)
          // ══════════════════════════════════════════════════════════════════
          const explicacaoMsgs = [{ role: "system", content: SYS }, { role: "user", content: mistralExplicacaoPrompt(segmentedArr, cls) }];

          const [resGemini, resMistral] = await Promise.allSettled([
            callGemini(explicacaoMsgs, context.env, logs),
            callMistral(explicacaoMsgs, context.env, logs),
          ]);

          const geminiArr  = resGemini.status === "fulfilled"  ? resGemini.value  : [];
          const mistralArr = resMistral.status === "fulfilled" ? resMistral.value : [];

          console.log(`[explain] Explicação A (Gemini): ${resGemini.status} (${geminiArr.length})`);
          console.log(`[explain] Explicação B (Mistral): ${resMistral.status} (${mistralArr.length})`);

          // Se ambas falharam, lança erro para cair no fallback total
          if (geminiArr.length === 0 && mistralArr.length === 0) {
            throw new Error("Ambas explicações (Gemini + Mistral) falharam");
          }

          const dualInput = buildDualInput(segmentedArr, geminiArr, mistralArr);

          await sendEvent({ progress: 55, message: "Duas explicações geradas, iniciando fusão e validação..." });

          // ══════════════════════════════════════════════════════════════════
          //  CHAMADA 3 — DeepSeek Reasoner: fusão + validação + jurisprudência
          // ══════════════════════════════════════════════════════════════════
          const valMsgs = [{ role: "system", content: SYS }, { role: "user", content: mergeValidatePrompt(dualInput, cls) }];
          try {
            const valArr = await callApi(DS_URL, DS_REASONER, context.env.VITE_DEEPSEEK_KEY, valMsgs, 0.3);
            console.log("[explain] DeepSeek Reasoner (fusão+validação): sucesso");
            if (logs) logs.push({ provider: "DeepSeek", model: DS_REASONER, ok: true, step: "fusão", ts: Date.now() });
            result = applyMergeValidation(dualInput, valArr);
          } catch (reasonerErr) {
            console.log(`[explain] Reasoner falhou (${reasonerErr.message}), tentando DeepSeek Chat`);
            if (logs) logs.push({ provider: "DeepSeek", model: DS_REASONER, ok: false, error: reasonerErr.message, step: "fusão", ts: Date.now() });
            try {
              const valArr = await callApi(DS_URL, DS_CHAT, context.env.VITE_DEEPSEEK_KEY, valMsgs, 0.3);
              console.log("[explain] DeepSeek Chat (backup fusão): sucesso");
              if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: true, step: "fusão", ts: Date.now() });
              result = applyMergeValidation(dualInput, valArr);
            } catch (chatErr) {
              console.log(`[explain] DeepSeek Chat fusão falhou (${chatErr.message}), tentando Gemini`);
              if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: false, error: chatErr.message, step: "fusão", ts: Date.now() });
              try {
                const valArr = await callApi(GEMINI_URL, GEMINI_MODEL, context.env.VITE_GEMINI_KEY, valMsgs, 0.3);
                console.log("[explain] Gemini (backup fusão): sucesso");
                if (logs) logs.push({ provider: "Gemini", model: GEMINI_MODEL, ok: true, step: "fusão", ts: Date.now() });
                result = applyMergeValidation(dualInput, valArr);
              } catch (geminiErr) {
                console.log(`[explain] Gemini fusão falhou (${geminiErr.message}), tentando Mistral`);
                if (logs) logs.push({ provider: "Gemini", model: GEMINI_MODEL, ok: false, error: geminiErr.message, step: "fusão", ts: Date.now() });
                try {
                  const valArr = await callApi(MISTRAL_URL, MISTRAL_MODEL, context.env.VITE_MISTRAL_KEY, valMsgs, 0.3);
                  console.log("[explain] Mistral (backup fusão): sucesso");
                  if (logs) logs.push({ provider: "Mistral", model: MISTRAL_MODEL, ok: true, step: "fusão", ts: Date.now() });
                  result = applyMergeValidation(dualInput, valArr);
                } catch (mistralFusErr) {
                  console.log(`[explain] Mistral fusão falhou (${mistralFusErr.message}), tentando Qwen`);
                  if (logs) logs.push({ provider: "Mistral", model: MISTRAL_MODEL, ok: false, error: mistralFusErr.message, step: "fusão", ts: Date.now() });
                  try {
                    const valArr = await callQwen(valMsgs, context.env, logs, "fusão");
                    console.log("[explain] Qwen (backup fusão): sucesso");
                    result = applyMergeValidation(dualInput, valArr);
                  } catch {
                    console.log(`[explain] Todas fusões falharam, usando melhor explicação disponível`);
                    if (logs) logs.push({ provider: "fallback", model: "raw", ok: true, step: "fusão-raw", ts: Date.now() });
                    result = dualInput.map(d => ({
                      dispositivo: d.dispositivo,
                      explicacao: d.explicacaoA || d.explicacaoB || "",
                      exemplos: d.exemplos,
                      jurisprudencia: null,
                      pena: d._resolvedPenalty || null,
                      fundamentacao: d.fundamentacao,
                    }));
                  }
                }
              }
            }
          }

          await sendEvent({ progress: 90, message: "Fusão, validação e jurisprudências concluídas" });

          // ══════════════════════════════════════════════════════════════════
          //  VALIDAÇÃO FINAL PROGRAMÁTICA
          // ══════════════════════════════════════════════════════════════════
          const { validatedResult, validationLog } = validateFinalOutput(result, segmentedArr, cls);
          result = validatedResult;
          console.log(`[explain] Validação final: ${validationLog.length} issue(s) detectados`);
          validationLog.forEach(msg => console.log(msg));
          if (isDev) logs.push({ provider: "OutputValidator", model: "heuristic", ok: true, step: "validação-final", issues: validationLog, ts: Date.now() });

          // ══════════════════════════════════════════════════════════════════
          //  HIGIENIZAÇÃO FORTE DA EXPLICAÇÃO
          // ══════════════════════════════════════════════════════════════════
          result = result.map(it => ({
            ...it,
            explicacao: sanitizeExplanationText(it.explicacao, it.dispositivo, cls.ramo)
          }));
          console.log(`[explain] Explicações higienizadas (sanitizer aplicado)`);

          // ══════════════════════════════════════════════════════════════════
          //  GERAÇÃO DE EXEMPLOS VIA ESPECIFICAÇÃO
          // ══════════════════════════════════════════════════════════════════
          await sendEvent({ progress: 95, message: "Gerando exemplos práticos construtivos..." });
          
          const allDispositivos = result.map(it => it.dispositivo);
          
          await Promise.all(result.map(async (it, i) => {
              const spec = buildExampleSpec(it.dispositivo, segmentedArr[i]?._segType || 'unknown', cls.ramo, i, allDispositivos);
              const msgs = [
                  { role: "system", content: "Responda APENAS com um array JSON válido contendo strings puras. Sem tags, sem conversas. Exemplo de saída: [\"Exemplo 1\", \"Exemplo 2\"]" },
                  { role: "user", content: examplesPrompt(it.dispositivo, it.explicacao, spec) }
              ];
              try {
                  // Usa callQwen por possuir a cadeia completa de failovers (Groq -> OpenRouter -> ... -> DeepSeek)
                  let exResult = await callQwen(msgs, context.env, logs, `geracao-exemplos-${i}`);
                  if (!Array.isArray(exResult)) exResult = [];
                  const validEx = validateExamplesAgainstSpec(exResult, spec);
                  it.exemplos = validEx.length > 0 ? validEx : [];
              } catch (e) {
                  console.error(`[explain] Erro ao gerar exemplos para dispositivo ${i}:`, e.message);
                  it.exemplos = [];
              }
          }));

        } catch (pipeErr) {
          // ── Fallback total: DeepSeek Chat gera tudo sozinho ─────────────
          console.log(`[explain] Pipeline falhou (${pipeErr.message}), tentando DeepSeek fallback total`);
          await sendEvent({ progress: 50, message: "Recalculando via modelo principal..." });

          const fbMsgs = [{ role: "system", content: SYS }, { role: "user", content: fullFallbackPrompt(inputText) }];
          try {
            const fbArr = await callApi(DS_URL, DS_CHAT, context.env.VITE_DEEPSEEK_KEY, fbMsgs);
            result = normalizeFullResult(fbArr);
            if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: true, step: "fallback-total", ts: Date.now() });
          } catch (fbErr) {
            if (logs) logs.push({ provider: "DeepSeek", model: DS_CHAT, ok: false, error: fbErr.message, step: "fallback-total", ts: Date.now() });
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
