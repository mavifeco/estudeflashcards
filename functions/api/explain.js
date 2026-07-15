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

const stripJsonControlChars = (text = "") => {
  let clean = "";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      clean += ch;
    }
  }
  return clean;
};

// Extrai o primeiro JSON válido da resposta com heurística previsível:
// tenta o conteúdo inteiro, depois o primeiro bloco JSON balanceado, e por fim
// uma sanitização leve de aspas simples.
const extractJson = (str) => {
  const stripPresentation = (s = "") => s
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?/gi, "")
    .trim();

  const normalizeJsonText = (text = "") => stripJsonControlChars(text.replace(/\r\n/g, "\n")).trim();

  const tryParse = (text) => {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };

  const findBalancedSegment = (text, start) => {
    const opening = text[start];
    const closing = opening === "[" ? "]" : "}";
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];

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
      if (ch === closing) {
        depth -= 1;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }

    return null;
  };

  const tryParseFirstBalanced = (text) => {
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (ch !== "[" && ch !== "{") continue;
      const candidate = findBalancedSegment(text, i);
      if (!candidate) continue;
      const parsed = tryParse(candidate);
      if (parsed != null) return parsed;
    }
    return null;
  };

  const clean = normalizeJsonText(stripPresentation(str || ""));
  const direct = tryParse(clean);
  if (direct != null) return direct;

  const balanced = tryParseFirstBalanced(clean);
  if (balanced != null) return balanced;

  const singleQuoteSanitized = clean.replace(/(^|[\s,{[])'([^'\n\r]*)'(?=\s*[:,\]}]|$)/g, '$1"$2"');
  const singleQuoteDirect = tryParse(singleQuoteSanitized);
  if (singleQuoteDirect != null) return singleQuoteDirect;

  return tryParseFirstBalanced(singleQuoteSanitized);
};
const SYS = "Você é um professor de direito brasileiro, especialista em todas as áreas (penal, civil, constitucional, administrativo, tributário, trabalhista, etc.). Sua missão é ensinar de forma clara, didática e precisa. Retorne APENAS JSON válido, sem texto antes ou depois, sem blocos de código markdown. Nos campos 'explicacao' e 'exemplos' use texto absolutamente puro (sem asteriscos, negrito, itálico, HTML ou markdown). No campo 'dispositivo', use **negrito** apenas nos marcadores hierárquicos (Art., §, I, II, a), b), etc.)."; 

// System prompts separados por etapa para reduzir vazamento de instruções.
const SYS_STRUCTURE = `${SYS} Nesta etapa, extraia apenas a estrutura legal e a fundamentação objetiva de cada dispositivo.`;
const SYS_EXAMPLES = `${SYS} Nesta etapa, gere apenas o campo "exemplos" de cada dispositivo, em texto puro, sem comentários adicionais.`;
const SYS_EXPLANATION = `${SYS} Nesta etapa, gere apenas o campo "explicacao" de cada dispositivo, em texto puro, sem outros campos.`;
const SYS_FUSION = "Você é um Especialista em Doutrina Jurídica. Retorne APENAS JSON válido, sem texto antes ou depois, sem blocos de código markdown. Nos campos de texto retorne conteúdo em texto puro (sem markdown/HTML). NÃO exponha raciocínio, cadeia-de-pensamento ou comentários sobre A/B/modelos. Preserve a fundamentação legal objetiva quando ela já for fornecida. Foque na fusão analítica e na produção do objeto JSON solicitado.";
const SYS_FALLBACK = `${SYS} Nesta etapa de contingência, gere o objeto final completo de cada dispositivo com máxima fidelidade à lei seca, sem comentários fora do JSON.`;

// ── URLs e Modelos ─────────────────────────────────────────────────────────
const OR_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
const MISTRAL_URL = "https://api.mistral.ai/v1/chat/completions";
const GOOGLE_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";

// Modelos por etapa - todos usam DeepSeek V4 Flash como principal
const STRUCTURE_MODELS = {
  primary: "deepseek/deepseek-v4-flash",
  fallbacks: ["deepseek-chat", "tencent/hy3:free"],
};

const EXAMPLES_MODELS = {
  primary: "deepseek/deepseek-v4-flash",
  fallbacks: ["deepseek-chat", "tencent/hy3:free"],
};

const EXPLANATION_MODELS = {
  primary: "deepseek/deepseek-v4-flash",
  fallbacks: ["deepseek-chat", "tencent/hy3:free"],
};

const FUSION_MODELS = {
  primary: "deepseek/deepseek-v4-flash",
  fallbacks: ["deepseek-chat", "tencent/hy3:free"],
};

const FALLBACK_MODELS = {
  primary: "deepseek/deepseek-v4-flash",
  fallbacks: ["deepseek-chat", "tencent/hy3:free"],
};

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
- Sempre que o texto permitir com segurança, inclua ao menos um exemplo de incidência clara e um de não incidência clara.
- Se o dispositivo não permitir construir com segurança um exemplo de não incidência clara, use um caso limítrofe ou de insuficiência de elementos e diga expressamente que a conclusão depende de dado adicional.
- Só diga que a regra "não se aplica" quando faltar um requisito textual indispensável ou quando a própria redação excluir a hipótese com nitidez.
- Evite fatos ambíguos, contraditórios ou excessivamente interpretativos. O exemplo deve ilustrar a lei, não forçar uma tese.
- Para cada exemplo, narre a situação e explique no mesmo parágrafo o porquê da incidência, da não incidência ou da necessidade de elementos adicionais.
- Se o dispositivo tem alíneas/incisos com hipóteses distintas, crie pelo menos um exemplo para cada hipótese.
- FORMATAÇÃO DOS EXEMPLOS: texto puro obrigatório — sem asteriscos, negrito, itálico, markdown ou HTML.

DISPOSITIVOS:
${list}`;
};

// ── Contexto dinâmico por ramo ────────────────────────────────────────────────
const CONTEXTO_RAMO = {
  penal: `
    - Identifique, apenas se o texto permitir: núcleo da conduta, sujeitos, objeto jurídico e pena expressamente prevista.
    - Se o próprio dispositivo trouxer qualificadoras, causas de aumento ou diminuição, explique-as.
    - Não acrescente classificação doutrinária não sustentada pelo texto.`,

  constitucional: `
    - NÃO existe "pena" neste contexto. Omita qualquer referência.
    - Identifique a natureza da regra apenas quando isso decorrer do próprio texto.
    - Explique o alcance imediato do dispositivo e eventuais condições de aplicação sem trazer precedentes ou controle abstrato não mencionado.`,

  tributário: `
    - NÃO existe "pena criminal" neste contexto (multas são sanções administrativas).
    - Identifique, se o texto trouxer, hipótese de incidência, sujeitos, base de cálculo, alíquota, imunidade, isenção ou não incidência.
    - Não acrescente princípios tributários genéricos quando não forem necessários para entender o dispositivo.`,

  trabalhista: `
    - NÃO existe "pena privativa de liberdade" neste contexto.
    - Identifique direito, obrigação, prazo, condição e exceção expressamente presentes no texto.
    - Não mencione OJs, Súmulas ou reforma trabalhista se isso não for indispensável para interpretar o dispositivo.`,

  civil: `
    - NÃO existe "pena" neste contexto. Sanções são cíveis (nulidade, indenização, etc.).
    - Identifique natureza do instituto, requisitos, efeitos e prazos apenas quando o texto permitir.
    - Diferencie conceitos próximos somente se isso ajudar a compreender o alcance do dispositivo.`,

  administrativo: `
    - Sanções são administrativas, não penais.
    - Identifique os sujeitos alcançados, o vínculo com a administração, a atuação exigida e o alcance do controle sobre recursos ou funções públicas.
    - Não introduza poderes administrativos, princípios ou controle judicial genéricos se não forem consequência direta do texto.`,

  processual: `
    - Identifique fase processual, legitimidade, prazo, ônus e consequência processual quando isso decorrer do dispositivo.
    - Não acrescente recurso cabível ou procedimento não mencionado no texto.`,

  misto: `
    - Trate cada dimensão separadamente na explicação.
    - Identifique explicitamente qual parte é de qual ramo.
    - NÃO aplique conceitos de um ramo ao outro (ex: não mencione pena penal se a parte penal não existir).`,
};

const getContextoRamo = (ramo) => CONTEXTO_RAMO[ramo] || CONTEXTO_RAMO.misto;

const normalizeSearchText = (value) => (value || "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .trim();

const normalizeRamoInput = (value) => {
  const txt = normalizeSearchText(value);
  if (txt.includes("direito processual civil") || txt.includes("processual civil") || txt.includes("processo civil")) return "processual";
  if (txt.includes("direito processual penal") || txt.includes("processual penal") || txt.includes("processo penal")) return "processual";
  if (txt.includes("direito constitucional") || txt.includes("constitucional")) return "constitucional";
  if (txt.includes("direito administrativo") || txt.includes("administrativo")) return "administrativo";
  if (txt.includes("direito tributario") || txt.includes("tribut")) return "tributário";
  if (txt.includes("direito trabalhista") || txt.includes("trabalh")) return "trabalhista";
  if (txt.includes("direito penal") || txt.includes("penal") || txt.includes("criminal")) return "penal";
  if (txt.includes("direito civil") || txt === "civil" || txt.endsWith(" civil")) return "civil";
  return "misto";
};

// ══════════════════════════════════════════════════════════════════════════════
//  CHAMADAS 2 E 3 — Explicações A/B
// ══════════════════════════════════════════════════════════════════════════════

const tecnicaExplicacaoPrompt = (items, cls = {}) => {
  const N = Array.isArray(items) ? items.length : 0;
  const list = items.map((it, i) => `--- Dispositivo ${i + 1} de ${N} ---\n${(it.dispositivo || "").slice(0, 300)}`).join("\n\n");
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nRAMO DO DIREITO: ${cls.ramo.toUpperCase()}\n${contextoRamo}\n` : "";
  return `Você é um jurista e professor de direito extremamente técnico. Sua tarefa é produzir a EXPLICAÇÃO TÉCNICA do dispositivo legal, com rigor conceitual, precisão terminológica e aderência estrita à lei seca.

CRÍTICO: o array retornado deve ter EXATAMENTE ${N} itens — um para cada dispositivo numerado acima, na mesma ordem. Se recebeu ${N} dispositivos, retorne ${N} objetos. Não gere mais, não gere menos.

RETORNE APENAS UM ARRAY JSON onde cada item é um objeto com o campo "explicacao" (string).

${ramoSection}
REGRAS PARA A EXPLICAÇÃO TÉCNICA:
- Priorize a letra da lei. Não invente elementos não contidos no dispositivo.
- Explique com precisão: conceito jurídico central, sujeitos abrangidos, objeto da norma, pressupostos de incidência, alcance, limites e efeitos.
- Se houver incisos, alíneas, parágrafos ou hipóteses distintas, destrinche cada um deles de modo explícito.
- Diferencie o que está incluído, o que está excluído e o que depende de condição específica.
- Ao apontar hipótese de não incidência ou de exclusão, faça isso apenas quando faltar requisito textual indispensável ou quando a redação realmente autorizar essa negativa.
- Quando útil, esclareça distinções técnicas próximas, mas sem transformar a resposta em aula genérica de princípios.
- Não apresente como certeza classificações interpretativas que não estejam expressas no texto, como: rol taxativo, rol exemplificativo, equiparação jurídica plena, natureza exaustiva, vedação implícita absoluta ou exclusão categórica de hipóteses não mencionadas.
- Se houver espaço para dúvida interpretativa, prefira formulação prudente e descritiva, como "o texto indica", "o dispositivo exige", "a redação sugere" ou "a norma alcança, ao menos, as hipóteses expressamente previstas".
- Não converta redações abertas em fronteiras rígidas nem transforme conceitos amplos em listas fechadas sem apoio textual expresso.
- Se o dispositivo for predominantemente conceitual, definidor, competencial ou organizatório, priorize alcance, critérios e enquadramento; não antecipe um catálogo de sanções ou efeitos mediatos do regime inteiro.
- Não trate consequência mediata de todo o regime jurídico como se fosse consequência imediata do dispositivo, salvo quando essa ligação for direta e segura.
- NÃO mencione princípios, poderes administrativos, doutrina ou controle judicial se não forem consequência direta e necessária do texto legal.
- NÃO invente jurisprudência.
- NÃO reproduza o dispositivo inteiro; explique-o.
- Profundidade mínima: redija uma explicação densa, em texto corrido, com cerca de 180 a 320 palavras por dispositivo.
- Linguagem: técnica, clara e precisa, como em material de revisão avançada para concurso.
- Formatação: texto puro, sem markdown, bullets ou numeração.

DISPOSITIVOS:
${list}`;
};

const feynmanExplicacaoPrompt = (items, cls = {}) => {
  const N = Array.isArray(items) ? items.length : 0;
  const list = items.map((it, i) => `--- Dispositivo ${i + 1} de ${N} ---\n${(it.dispositivo || "").slice(0, 300)}`).join("\n\n");
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nRAMO DO DIREITO: ${cls.ramo.toUpperCase()}\n${contextoRamo}\n` : "";
  return `Você é um professor excelente em ensinar pelo método Feynman. Sua tarefa é produzir uma EXPLICAÇÃO DIDÁTICA DE ESTUDO: simples, intuitiva e fácil de memorizar, mas sem trair a precisão da lei.

CRÍTICO: o array retornado deve ter EXATAMENTE ${N} itens — um para cada dispositivo numerado acima, na mesma ordem. Se recebeu ${N} dispositivos, retorne ${N} objetos. Não gere mais, não gere menos.

RETORNE APENAS UM ARRAY JSON onde cada item é um objeto com o campo "explicacao" (string).

${ramoSection}
REGRAS PARA A EXPLICAÇÃO FEYNMAN:
- Explique como se estivesse ensinando um aluno inteligente que ainda está consolidando a base.
- Comece deixando claro, em linguagem simples, qual é a ideia central da norma.
- Em seguida, explique passo a passo o que a regra quer dizer, quando ela se aplica e quando ela não se aplica.
- Simplifique o vocabulário jurídico sempre que possível, mas sem perder o sentido técnico.
- Se houver incisos, alíneas ou parágrafos, ajude o aluno a visualizar a lógica entre eles.
- Destaque erros de compreensão comuns e pontos em que o estudante normalmente se confunde.
- Pode usar comparações simples e discretas para facilitar a compreensão, mas sem slogans, frases de efeito, metáforas expansivas ou imagens retóricas que façam o texto parecer mais categórico do que a lei permite.
- Não use exemplos hipotéticos dentro da própria explicação; os exemplos já serão tratados em etapa separada.
- Quando houver zona de incerteza interpretativa, explique com linguagem simples, porém prudente, sem transformar leitura possível em verdade absoluta.
- Quando mencionar hipótese de não incidência, só faça isso se a negativa estiver claramente apoiada no texto ou na ausência inequívoca de requisito essencial. Se houver dúvida, diga que a conclusão depende de elemento adicional.
- Em dispositivos conceituais, definidores, competenciais ou organizatórios, explique principalmente quem, o quê, quando e em que condições a norma alcança, sem inflar consequências sancionatórias não descritas.
- NÃO invente jurisprudência.
- NÃO transforme a resposta em conversa coloquial demais.
- Profundidade mínima: redija uma explicação desenvolvida, em texto corrido, com cerca de 160 a 280 palavras por dispositivo.
- Formatação: texto puro, sem markdown, bullets ou numeração.

DISPOSITIVOS:
${list}`;
};

// ══════════════════════════════════════════════════════════════════════════════
//  CHAMADA 5 — Análise final / fusão / validação
// ══════════════════════════════════════════════════════════════════════════════

const mergeValidatePrompt = (items, cls = {}) => {
  const N = Array.isArray(items) ? items.length : 0;
  const list = items.map((it, i) => {
    const exArr = Array.isArray(it.exemplos) ? it.exemplos : [];
    return `--- Dispositivo ${i + 1} ---
DISPOSITIVO: ${(it.dispositivo || "").slice(0, 500)}
FUNDAMENTAÇÃO LEGAL ORIGINAL: ${it.fundamentacao || "(não disponível)"}
EXPLICAÇÃO TÉCNICA (A): ${it.explicacaoA || "(não disponível)"}
EXPLICAÇÃO FEYNMAN (B): ${it.explicacaoB || "(não disponível)"}
EXEMPLOS: ${exArr.map((ex, j) => `\n  ${j + 1}. ${ex}`).join("")}`;
  }).join("\n\n");

  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nCONTEXTO DO RAMO (${cls.ramo.toUpperCase()}):${contextoRamo}\n` : "";
  const penaField = cls.tem_pena
    ? `- Extraia a descrição da pena (quando houver previsão expressa no dispositivo) e retorne-a como string no campo "pena". Se não houver pena, retorne null.`
    : `- O campo "pena" deve ser SEMPRE null neste ramo — não existe pena privativa de liberdade ou multa penal aplicável.`;

  return `Você é um Especialista em Doutrina Jurídica atuando como editor-chefe de um sistema de ensino.
Sua missão é realizar a FUSÃO ANALÍTICA da lei seca com duas explicações complementares — uma TÉCNICA (A) e uma DIDÁTICA no estilo FEYNMAN (B) — para criar o texto definitivo sobre o dispositivo legal.

${ramoSection}

INSTRUÇÕES DE SAÍDA (JSON ESTRUTURADO — OBRIGATÓRIO):
Retorne APENAS um array JSON, sem texto adicional.

INSTRUÇÃO CRÍTICA DE CONTAGEM: O array de saída deve conter EXATAMENTE ${N} objetos — um para cada dispositivo recebido, na mesma ordem. Se recebeu ${N} dispositivos, retorne ${N} objetos. NÃO combine ou divida objetos.

Cada item do array deve ter a estrutura exata abaixo:
{
  "explicacao": {
    "sintese": "string (3–5 frases, texto puro, apresentando a ideia central com clareza e precisão)",
    "detalhamento": "string (explicação rica, aprofundada e didática; destrinche termos, hipóteses, incisos, alíneas e condições relevantes)",
    "excecoes_limites": "string or null (explique quando a regra não se aplica, onde estão seus limites e quais confusões devem ser evitadas)",
    "consequencias": "string (mostre os efeitos jurídicos e práticos da incidência ou do descumprimento da norma)"
  },
  "pena": "string or null",
  "jurisprudencia": "string or null",
  "fundamentacao": "string"
}

REGRAS:
- Strings devem ser texto puro (sem markdown ou HTML).
- Se um subcampo não se aplica, retorne null para esse subcampo.
- Não exponha raciocínio, cadeia-de-pensamento, ou mencione A/B/modelos.
- A LEI SECA é a fonte prioritária. Se houver tensão entre A e B, a letra do dispositivo prevalece.
- Use A para garantir rigor técnico e use B para ganhar clareza pedagógica.
- A explicação final deve ficar mais rica do que A e mais precisa do que B.
- No campo "fundamentacao", preserve a FUNDAMENTAÇÃO LEGAL ORIGINAL do item, sem substituir por princípios, doutrina ou comentários abstratos.
- Não invente jurisprudência; se não tiver segurança, retorne null.
- O detalhamento deve ser substancial, explicando a lógica da norma e não apenas reescrevendo sua conclusão.
- Antes de escrever, identifique a natureza predominante do dispositivo: conceitual/definidor, procedimental, sancionatório, competencial/organizatório ou material de obrigação/direito. A redação final deve respeitar essa natureza.
- Em dispositivos conceituais ou definidores, foque em enquadramento, alcance, sujeitos, critérios e limites. Nesse caso, "consequencias" deve tratar do efeito normativo imediato do enquadramento, e não de um catálogo amplo de sanções.
- Em dispositivos procedimentais, "consequencias" deve descrever o efeito processual ou procedimental imediato, sem resumir abstratamente todo o sistema.
- Em dispositivos sancionatórios, só detalhe sanções específicas quando elas estiverem expressas ou diretamente ancoradas no próprio texto.
- Em dispositivos competenciais ou organizatórios, foque em atribuições, deveres, limites de atuação e efeitos imediatos da distribuição normativa.
- Não transforme inferências interpretativas em afirmações categóricas quando elas não decorrerem claramente do texto.
- Evite rótulos classificatórios fortes sem apoio textual expresso, como "rol taxativo", "rol exemplificativo", "equiparação plena", "lista fechada", "vedação absoluta" ou fórmulas equivalentes.
- Se a lei apenas sujeita alguém a determinado regime ou sanção, não reescreva isso como mudança completa de status jurídico, salvo quando o próprio texto fizer essa equiparação.
- Em "consequencias", priorize o efeito normativo imediato do dispositivo. Não liste sanções específicas, regimes paralelos ou efeitos acessórios que não estejam diretamente ancorados no texto analisado.
- Quando mencionar limites, prefira dizer o que o dispositivo claramente exige ou não exige; não exclua de modo categórico hipóteses que dependam de interpretação adicional.
- Em "excecoes_limites", só afirme não incidência categórica quando o próprio texto excluir a hipótese ou quando faltar requisito textual indispensável.

${penaField}

${list}`;
};

// ══════════════════════════════════════════════════════════════════════════════
//  FALLBACK TOTAL — Geração integral por cadeia curta de contingência
// ══════════════════════════════════════════════════════════════════════════════

const fullFallbackPrompt = (text, cls = {}) => {
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nRAMO DO DIREITO: ${cls.ramo.toUpperCase()}\n${contextoRamo}\n` : "";
  const penaField = cls.tem_pena
    ? `- Se houver pena expressamente prevista no dispositivo, retorne-a no campo "pena". Se não houver, retorne null.`
    : `- O campo "pena" deve ser null, salvo se o próprio texto legal trouxer sanção penal expressa.`;

  return `Dado os dispositivos legais abaixo, retorne um array JSON.
Para CADA dispositivo identificado, gere um objeto com TODOS estes campos:

[
  {
    "dispositivo": "Transcrição do dispositivo COM a hierarquia completa do artigo-mãe usando [...] para abreviar trechos intermediários. Ex: Art. 12. São brasileiros: [...] I - natos: [...] a) os nascidos na República...",
    "explicacao": "Explicação consolidada, rica e precisa, em texto corrido. Priorize a lei seca, destrinche os elementos da norma, mostre sujeitos, condições, alcance, limites, efeitos e consequências práticas. Se houver hipóteses distintas, explique cada uma com clareza, sem inventar doutrina ou jurisprudência.",
    "exemplos": [
      "STRING de texto puro, parágrafo único narrativo de 60–120 palavras. Narre a situação e explique no mesmo parágrafo se a regra se aplica ou não e o motivo. NUNCA retorne objeto {}, campos separados ou JSON dentro do array."
    ],
    "jurisprudencia": "Súmulas relacionadas (apenas se tiver certeza que existem) ou null.",
    "pena": "Descrição textual da pena quando houver (ex: reclusão, de 6 a 20 anos) ou null.",
    "fundamentacao": "Ex: Art. 312, Código Penal."
  }
]

${ramoSection}
REGRAS PARA A EXPLICAÇÃO — OBRIGATÓRIO:
- A lei seca é a fonte prioritária.
- Explique a lógica da norma, não apenas sua conclusão.
- Mostre expressamente o que está incluído, o que está excluído e o que depende de condição.
- Se houver incisos, alíneas ou parágrafos relevantes, destrinche-os.
- Se o dispositivo for conceitual, definidor, competencial ou organizatório, priorize alcance, enquadramento, sujeitos, critérios e limites, evitando inflar consequências mediatas do regime jurídico.
- Só trate hipótese de não incidência como certa quando faltar requisito textual indispensável ou quando a própria redação excluir a hipótese com nitidez.
- Não invente jurisprudência, evolução histórica, analogias extensas ou princípios genéricos se isso não for indispensável para compreender o texto.
- Linguagem: técnica, clara e didática, em texto puro.

${penaField}

REGRAS PARA EXEMPLOS — OBRIGATÓRIO:
- Gere de 2 a 5 exemplos cobrindo todas as hipóteses do dispositivo.
- Cada exemplo deve ser uma STRING de texto puro, em um único parágrafo narrativo contínuo de 60–120 palavras.
- NUNCA retorne objetos, chaves {}, campos "situacao"/"aplicacao"/"fundamento" ou qualquer estrutura JSON dentro do array.
  Errado:  {"situacao": "...", "aplicacao": "..."}
  Correto: "Caio, auditor fiscal, recebeu de Tício a promessa de R$ 30 mil para emitir certidão falsa. A regra se aplica porque..."
- Sempre que o texto permitir com segurança, inclua ao menos um exemplo de incidência clara e um de não incidência clara.
- Se não for possível construir com segurança um exemplo de não incidência clara, use um caso limítrofe e diga que a conclusão depende de elemento adicional.
- Só diga que a regra não se aplica quando faltar requisito textual indispensável ou quando a própria redação excluir a hipótese com nitidez.
- FORMATAÇÃO: Sem asteriscos, sem negrito, sem itálico, sem markdown. Texto puro.

${GRANULARIDADE}

DISPOSITIVOS:
${text}`;
};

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

// ── Funções de chamada para cada provider ───────────────────────────────────

// OpenRouter
const callOpenRouter = async (model, messages, apiKey, temperature = 0.4, maxTokens = 5000, timeoutMs = 30000) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(OR_URL, {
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

// DeepSeek API (para fallback direto)
const callDeepSeek = async (model, messages, apiKey, temperature = 0.4, maxTokens = 5000, timeoutMs = 30000) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(DEEPSEEK_URL, {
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

// Mistral API
const callMistral = async (model, messages, apiKey, temperature = 0.4, maxTokens = 5000, timeoutMs = 30000) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(MISTRAL_URL, {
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

// Google API
const callGoogle = async (model, messages, apiKey, temperature = 0.2, maxOutputTokens = 5000, timeoutMs = 45000) => {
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

// ── Função genérica com fallback multi-provider ───────────────────────────────
const callWithMultiProviderFallback = async (config, messages, env, logs = null, step = "", options = {}) => {
  const {
    temperature = 0.4,
    maxTokens = 5000,
    timeoutMs = 30000,
  } = options;
  let lastErr = null;

  // 1. Tenta OpenRouter (primário)
  if (env.OPENROUTER_API_KEY) {
    try {
      const timeout = typeof timeoutMs === "function" ? timeoutMs(config.primary) : timeoutMs;
      const { parsed, raw } = await callOpenRouter(config.primary, messages, env.OPENROUTER_API_KEY, temperature, maxTokens, timeout);
      if (logs) logs.push({ provider: "OpenRouter", model: config.primary, ok: true, step, ts: Date.now(), raw });
      return { parsed, usedFallback: false };
    } catch (e) {
      lastErr = e;
      if (logs) logs.push({ provider: "OpenRouter", model: config.primary, ok: false, error: e.message, step, ts: Date.now() });
    }
  }

  // 2. Fallback 1 - tenta DeepSeek API direta (se fallback for deepseek-chat)
  for (const model of config.fallbacks) {
    // DeepSeek direto via API própria
    if (model === "deepseek-chat" && env.DEEPSEEK_API_KEY) {
      try {
        const timeout = typeof timeoutMs === "function" ? timeoutMs(model) : timeoutMs;
        const { parsed, raw } = await callDeepSeek(model, messages, env.DEEPSEEK_API_KEY, temperature, maxTokens, timeout);
        if (logs) logs.push({ provider: "DeepSeek", model, ok: true, step, ts: Date.now(), raw });
        return { parsed, usedFallback: true };
      } catch (e) {
        lastErr = e;
        if (logs) logs.push({ provider: "DeepSeek", model, ok: false, error: e.message, step, ts: Date.now() });
      }
      continue;
    }

    // Outros fallbacks (Mistral, Google)
    const provider = model.startsWith("mistral/") ? "Mistral" : "Google";
    const apiKey = provider === "Mistral" ? env.MISTRAL_API_KEY : env.GEMINI_API_KEY;

    if (!apiKey) continue;

    try {
      const timeout = typeof timeoutMs === "function" ? timeoutMs(model) : timeoutMs;
      const { parsed, raw } = provider === "Mistral"
        ? await callMistral(model.replace("mistral/", ""), messages, apiKey, temperature, maxTokens, timeout)
        : await callGoogle(model.replace("google/", ""), messages, apiKey, temperature, maxTokens, timeout);
      if (logs) logs.push({ provider, model, ok: true, step, ts: Date.now(), raw });
      return { parsed, usedFallback: true };
    } catch (e) {
      lastErr = e;
      if (logs) logs.push({ provider, model, ok: false, error: e.message, step, ts: Date.now() });
    }
  }

  throw new Error(`[${step}] All providers failed${lastErr ? `: ${lastErr.message}` : ""}`);
};

const callEstrutura = async (messages, env, logs = null, step = "estrutura") => {
  const { parsed } = await callWithMultiProviderFallback(STRUCTURE_MODELS, messages, env, logs, step, {
    temperature: 0.2,
    maxTokens: 5000,
    timeoutMs: 20000,
  });
  return parsed;
};

const callExemplos = async (messages, env, logs = null, step = "exemplos") => {
  const { parsed } = await callWithMultiProviderFallback(EXAMPLES_MODELS, messages, env, logs, step, {
    temperature: 0.3,
    maxTokens: 9000,
    timeoutMs: 25000,
  });
  return parsed;
};

const callExplicacaoFeynman = async (messages, env, logs = null, step = "exp.B") => {
  const { parsed } = await callWithMultiProviderFallback(EXPLANATION_MODELS, messages, env, logs, step, {
    temperature: 0.4,
    maxTokens: 8000,
    timeoutMs: 30000,
  });
  return parsed;
};

const callExplicacaoTecnica = async (messages, env, logs = null, step = "exp.A") => {
  const { parsed } = await callWithMultiProviderFallback(EXPLANATION_MODELS, messages, env, logs, step, {
    temperature: 0.4,
    maxTokens: 8000,
    timeoutMs: 30000,
  });
  return parsed;
};

const callFinalAnalysis = async (messages, env, logs = null, step = "fusão") => {
  const { parsed } = await callWithMultiProviderFallback(FUSION_MODELS, messages, env, logs, step, {
    temperature: 0.3,
    maxTokens: 8000,
    timeoutMs: 30000,
  });
  return parsed;
};

const callFullFallback = async (messages, env, logs = null, step = "fallback-total", originalText = "") => {
  const { parsed } = await callWithMultiProviderFallback(FALLBACK_MODELS, messages, env, logs, step, {
    temperature: 0.4,
    maxTokens: 12000,
    timeoutMs: 60000,
  });
  return normalizeFullResult(parsed, originalText);
};

// ── Merge helpers ─────────────────────────────────────────────────────────────
const normalizeStageResults = (arr, expectedLen, step, logs = null) => {
  // Se array vazio, retorna placeholders para manter o pipeline
  if (!Array.isArray(arr) || arr.length === 0) {
    if (logs) logs.push({
      provider: "validation",
      model: "cardinality-check",
      ok: false,
      step,
      error: "Array vazio",
      ts: Date.now(),
    });
    return Array(expectedLen).fill({}).map(() => ({}));
  }
  // Se quantidade não bate, preenche com placeholders
  if (arr.length !== expectedLen) {
    if (logs) logs.push({
      provider: "validation",
      model: "cardinality-check",
      ok: false,
      step,
      error: `Retornou ${arr.length}/${expectedLen} itens`,
      ts: Date.now(),
    });
    const result = [...arr];
    for (let i = arr.length; i < expectedLen; i++) {
      result.push({});
    }
    return result;
  }
  return arr;
};

const normalizePlainText = (value = "") => String(value || "").replace(/\s+/g, " ").trim();

const splitSentences = (value = "") => normalizePlainText(value)
  .split(/(?<=[.!?])\s+/)
  .map((part) => part.trim())
  .filter(Boolean);

const inferNormativeProfile = (value = "") => {
  const txt = normalizeSearchText(value);
  if (/\bpara os efeitos\b|\bconsideram-se\b|\bconsidera-se\b|\bentende-se\b|\bdefine-se\b|\bconceitua-se\b|\bsao considerados\b|\be considerado\b/.test(txt)) return "conceitual";
  if (/\bprazo\b|\brecurso\b|\bcontestacao\b|\bcitacao\b|\bintimacao\b|\baudiencia\b|\bprocedimento\b|\bprocesso\b|\bpeticao\b|\bonus\b/.test(txt)) return "processual";
  if (/\bpena\b|\bsancoes\b|\bsancao\b|\bmulta\b|\breclusao\b|\bdetencao\b|\bpunid[oa]\b|\bsujeita-se as sancoes\b|\bsujeitam-se as sancoes\b/.test(txt)) return "sancionatorio";
  if (/\bcompete\b|\bcompetencia\b|\bincumbe\b|\bcabe a\b|\batribuicao\b|\batribui-se\b|\bsera exercid[ao]\b/.test(txt)) return "organizatorio";
  return "geral";
};

const INTERPRETIVE_OVERREACH_PATTERNS = [
  /\brol taxativo\b/i,
  /\brol exemplificativo\b/i,
  /\blista fechada\b/i,
  /\bequipara(?:cao|ção)\b/i,
  /\bequiparad[oa]s?\b/i,
  /\bvedacao absoluta\b/i,
  /\bvedação absoluta\b/i,
  /\bexclusao categorica\b/i,
  /\bexclusão categórica\b/i,
];

const SPECIFIC_SANCTION_OVERREACH_PATTERNS = [
  /\bsuspens[aã]o dos direitos pol[ií]ticos\b/i,
  /\bperda da fun[cç][aã]o p[uú]blica\b/i,
  /\bproibi[cç][aã]o de contratar\b/i,
  /\bdeclara[cç][aã]o de inidoneidade\b/i,
  /\bsuspens[aã]o de atividades\b/i,
];

const hasSpecificSanctionAnchor = (value = "") => /\breclus[aã]o\b|\bdeten[cç][aã]o\b|\bmulta\b|\bsuspens[aã]o\b|\bperda\b|\bproibi[cç][aã]o\b/.test(normalizeSearchText(value));

const filterRiskySentences = (value = "", profile = "geral", dispositivo = "") => {
  const dispositivoHasSpecificSanction = hasSpecificSanctionAnchor(dispositivo);
  const filtered = splitSentences(value).filter((sentence) => {
    const normalizedSentence = normalizeSearchText(sentence);
    if (INTERPRETIVE_OVERREACH_PATTERNS.some((pattern) => pattern.test(normalizedSentence))) return false;
    if ((profile === "conceitual" || profile === "organizatorio" || !dispositivoHasSpecificSanction)
      && SPECIFIC_SANCTION_OVERREACH_PATTERNS.some((pattern) => pattern.test(normalizedSentence))) return false;
    return true;
  });
  return normalizePlainText(filtered.join(" "));
};

const buildGenericLimits = (profile = "geral") => {
  if (profile === "processual") {
    return "Os limites de incidência decorrem dos requisitos processuais expressamente descritos no texto. Fora dessas condições objetivas, a conclusão depende da análise do caso concreto e do restante da disciplina aplicável.";
  }
  if (profile === "sancionatorio") {
    return "Os limites de incidência decorrem das condições expressamente previstas no próprio dispositivo. Fora dos requisitos descritos pela lei, a responsabilização ou a sujeição ao regime correspondente depende da análise do caso concreto e do restante do regime jurídico aplicável.";
  }
  if (profile === "organizatorio") {
    return "Os limites da norma decorrem da própria distribuição de competências, deveres ou atribuições descrita no texto. Situações que escapem desses elementos expressos exigem leitura conjunta do restante do regime jurídico pertinente.";
  }
  return "Os limites de incidência decorrem dos requisitos expressamente previstos no próprio dispositivo. Fora das hipóteses claramente descritas pelo texto, a conclusão depende da análise do caso concreto e do restante do regime jurídico aplicável.";
};

const buildGenericConsequence = (profile = "geral") => {
  if (profile === "conceitual") {
    return "A consequência imediata do dispositivo é delimitar o enquadramento jurídico da situação ou da pessoa descrita pelo texto, definindo quem ou o que fica dentro do alcance da norma e do regime correspondente, quando presentes os demais requisitos legais.";
  }
  if (profile === "processual") {
    return "A consequência imediata do dispositivo é produzir o efeito processual ou procedimental indicado no texto, condicionando a prática do ato, o exercício da faculdade processual ou o ônus correspondente.";
  }
  if (profile === "sancionatorio") {
    return "A consequência imediata do dispositivo é sujeitar a pessoa, a conduta ou a situação descrita ao regime sancionatório previsto na lei, nos limites e condições expressamente estabelecidos pelo próprio texto.";
  }
  if (profile === "organizatorio") {
    return "A consequência imediata do dispositivo é distribuir atribuições, competências, deveres ou limites de atuação entre os sujeitos previstos na norma, delimitando a atuação juridicamente exigida.";
  }
  return "A consequência imediata do dispositivo é definir o alcance normativo da regra e os efeitos jurídicos básicos decorrentes de sua incidência, conforme os requisitos expressos no texto.";
};

const sanitizeExampleText = (value = "") => {
  const clean = normalizePlainText(value);
  const hasNegativeConclusion = /\b(?:a regra )?(?:n[aã]o se aplica|n[aã]o incide)\b/i.test(clean);
  const hasPublicOrNormativeLink = /\badministra[cç][aã]o\b|\b[óo]rg[aã]o\b|\bservidor\b|\bcargo\b|\bfun[cç][aã]o\b|\bmandato\b|\bnomea[cç][aã]o\b|\bdesigna[cç][aã]o\b|\bconv[eê]nio\b|\bcontrato\b|\btermo de parceria\b|\btermo de coopera[cç][aã]o\b|\brepasse\b|\brecursos? p[úu]blicos?\b/i.test(clean);
  const hasClearAbsenceMarker = /\baus[eê]ncia de\b|\bn[aã]o houve\b|\bnunca recebeu\b|\bsem qualquer\b|\bsem v[ií]nculo\b|\bsem investidura\b|\bsem designa[cç][aã]o\b|\bsem nomea[cç][aã]o\b|\bn[aã]o possui\b|\bn[aã]o recebeu\b|\bsem repasse\b|\bsem recursos? p[úu]blicos?\b|\bmera rela[cç][aã]o privada\b|\bestritamente privada\b/i.test(clean);

  if (hasNegativeConclusion && hasPublicOrNormativeLink && !hasClearAbsenceMarker) {
    return clean.replace(/\b(?:a regra )?(?:n[aã]o se aplica|n[aã]o incide)\b/i, "a incidência da regra dependerá de elementos adicionais");
  }

  return clean;
};

const sanitizeExplicacaoStruct = (explicacaoStruct, dispositivo = "") => {
  if (!explicacaoStruct || typeof explicacaoStruct !== "object") return null;
  const profile = inferNormativeProfile(dispositivo);
  const sanitized = {
    sintese: filterRiskySentences(explicacaoStruct.sintese || "", profile, dispositivo) || normalizePlainText(explicacaoStruct.sintese || ""),
    detalhamento: filterRiskySentences(explicacaoStruct.detalhamento || "", profile, dispositivo) || normalizePlainText(explicacaoStruct.detalhamento || ""),
    excecoes_limites: null,
    consequencias: buildGenericConsequence(profile),
  };

  const rawLimites = normalizePlainText(explicacaoStruct.excecoes_limites || "");
  if (rawLimites) {
    sanitized.excecoes_limites = filterRiskySentences(rawLimites, profile, dispositivo) || buildGenericLimits(profile);
  }

  const rawConsequencias = normalizePlainText(explicacaoStruct.consequencias || "");
  if (rawConsequencias) {
    const filteredConsequencias = filterRiskySentences(rawConsequencias, profile, dispositivo);
    sanitized.consequencias = filteredConsequencias || buildGenericConsequence(profile);
  }

  return sanitized;
};

const buildDualInput = (estruturaArr, exemplosArr, explicacaoTecnicaArr, explicacaoFeynmanArr) => {
  const maxLen = Math.max(
    Array.isArray(estruturaArr) ? estruturaArr.length : 0,
    Array.isArray(exemplosArr) ? exemplosArr.length : 0,
    Array.isArray(explicacaoTecnicaArr) ? explicacaoTecnicaArr.length : 0,
    Array.isArray(explicacaoFeynmanArr) ? explicacaoFeynmanArr.length : 0
  );

  const getDispositivo = (idx) => {
    if (estruturaArr?.[idx]?.dispositivo) return estruturaArr[idx].dispositivo;
    return `Dispositivo ${idx + 1}`;
  };

  return Array.from({ length: maxLen }, (_, idx) => {
    const estruturaItem = estruturaArr?.[idx] || null;
    const exemplosItem = exemplosArr?.[idx] || null;
    const explicacaoTecnicaItem = explicacaoTecnicaArr?.[idx] || null;
    const explicacaoFeynmanItem = explicacaoFeynmanArr?.[idx] || null;
    return {
      dispositivo: getDispositivo(idx),
      explicacaoA: explicacaoTecnicaItem?.explicacao || "",
      explicacaoB: explicacaoFeynmanItem?.explicacao || "",
      exemplos: Array.isArray(exemplosItem?.exemplos) ? exemplosItem.exemplos : [],
      fundamentacao: estruturaItem?.fundamentacao || "",
    };
  });
};

const applyMergeValidation = (dualInput, valArr) => {
  return dualInput.map((item, idx) => {
    const v = idx < valArr.length ? valArr[idx] : null;
    let explicacao_text = "";
    let explicacao_struct = null;
    const profile = inferNormativeProfile(item.dispositivo);

    if (v && v.explicacao) {
      if (typeof v.explicacao === 'object') {
        explicacao_struct = sanitizeExplicacaoStruct(v.explicacao, item.dispositivo);
        const parts = [
          explicacao_struct?.sintese || "",
          explicacao_struct?.detalhamento || "",
          explicacao_struct?.excecoes_limites || "",
          explicacao_struct?.consequencias || "",
        ].filter(Boolean);
        explicacao_text = parts.join("\n\n");
      } else {
        explicacao_text = filterRiskySentences(v.explicacao, profile, item.dispositivo) || normalizePlainText(v.explicacao);
      }
    } else {
      // fallback to provided A or B raw texts
      const rawFallback = item.explicacaoA || item.explicacaoB || "";
      explicacao_text = filterRiskySentences(rawFallback, profile, item.dispositivo) || normalizePlainText(rawFallback) || "Explicação não disponível";
    }

    return {
      dispositivo: item.dispositivo,
      explicacao: explicacao_text || "Explicação não disponível",
      explicacao_struct: explicacao_struct,
      exemplos: Array.isArray(item.exemplos)
        ? item.exemplos
          .map(ex => typeof ex === 'string' ? ex : (ex?.texto || ex?.exemplo || ex?.descricao || JSON.stringify(ex)))
          .map(sanitizeExampleText)
        : [],
      jurisprudencia: v?.jurisprudencia && v.jurisprudencia !== "null" ? v.jurisprudencia : null,
      pena: v?.pena ?? null,
      fundamentacao: item.fundamentacao || v?.fundamentacao || "",
    };
  });
};

// ── Normaliza resultado do fallback total ─────────────────────────────────────
const normalizeFullResult = (arr, originalText = "") => {
  // Se o array está vazio, cria um resultado mínimo com o texto original
  if (!Array.isArray(arr) || arr.length === 0) {
    return [{
      dispositivo: originalText.slice(0, 500) || "Dispositivo não identificado",
      explicacao: "O texto fornecido não contém dispositivo legal identificável ou está em formato não reconhecível.",
      explicacao_struct: null,
      exemplos: [],
      jurisprudencia: null,
      pena: null,
      fundamentacao: "",
    }];
  }
  return arr.map(item => {
    const profile = inferNormativeProfile(item.dispositivo || "");
    const rawExplicacao = item.explicacao || item.traducao || "";
    const filteredExplicacao = filterRiskySentences(rawExplicacao, profile, item.dispositivo || "");
    return {
      dispositivo: item.dispositivo || "",
      explicacao: filteredExplicacao || normalizePlainText(rawExplicacao) || "Explicação não disponível",
      explicacao_struct: null,
      exemplos: Array.isArray(item.exemplos) ? item.exemplos.map(sanitizeExampleText) : [],
      jurisprudencia: item.jurisprudencia && item.jurisprudencia !== "null" ? item.jurisprudencia : null,
      pena: item.pena ?? null,
      fundamentacao: item.fundamentacao || "",
    };
  });
};

// ══════════════════════════════════════════════════════════════════════════════
//  HANDLER — SSE Streaming Pipeline (5 etapas + contingência)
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
    // LIMITS controla elegibilidade diária do produto.
    // evaluateRateLimit controla rajadas de uso por janela curta, mesmo quando
    // o plano não tem direito diário ao recurso.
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
        const ramoNormalizado = normalizeRamoInput(materiaFornecida);
        const cls = {
          ramo: ramoNormalizado,
          tem_pena: ramoNormalizado === "penal",
        };
        logs.push({ provider: "InputRamo", model: "user-provided", ok: true, step: "classificacao", ramo: cls.ramo, ts: Date.now() });

        try {
          // ══════════════════════════════════════════════════════════════════════════
          //  CHAMADA 1 — Estrutura
          // ══════════════════════════════════════════════════════════════════════════
          const estruturaMsgs = [{ role: "system", content: SYS_STRUCTURE }, { role: "user", content: estruturaUserPrompt(inputText, cls) }];
          let estruturaArr = await callEstrutura(estruturaMsgs, context.env, logs, "estrutura");

          // Se estrutura retornou vazio, tenta fallback total imediatamente
          if (estruturaArr.length === 0) {
            console.log("[explain] Estrutura retornou 0 dispositivos, tentando fallback total");
            throw new Error("Estrutura retornou 0 dispositivos");
          }

          await sendEvent({ progress: 20, message: "Estrutura dos dispositivos identificada" });

          // ══════════════════════════════════════════════════════════════════════════
          //  CHAMADAS 2, 3 e 4 — PARALELAS: Exemplos + Explicações A/B
          // ══════════════════════════════════════════════════════════════════════════
          const exemplosMsgs = [{ role: "system", content: SYS_EXAMPLES }, { role: "user", content: exemplosUserPrompt(estruturaArr, cls) }];
          const msgsA = [{ role: "system", content: SYS_EXPLANATION }, { role: "user", content: tecnicaExplicacaoPrompt(estruturaArr, cls) }];
          const msgsB = [{ role: "system", content: SYS_EXPLANATION }, { role: "user", content: feynmanExplicacaoPrompt(estruturaArr, cls) }];

          // Executa exemplos + explicações em paralelo para reduzir tempo total
          const [resExemplos, resTecnica, resFeynman] = await Promise.allSettled([
            callExemplos(exemplosMsgs, context.env, logs, "exemplos"),
            callExplicacaoTecnica(msgsA, context.env, logs, "exp.A"),
            callExplicacaoFeynman(msgsB, context.env, logs, "exp.B"),
          ]);

          const exemplosRaw = resExemplos.status === "fulfilled" ? resExemplos.value : [];
          const exemplosArr = normalizeStageResults(exemplosRaw, estruturaArr.length, "exemplos", logs);
          // Preenche exemplos vazios se falhou
          if (exemplosArr.length !== estruturaArr.length) {
            console.log(`[explain] Exemplos retornaram ${exemplosArr.length}/${estruturaArr.length} itens, usando exemplos vazios`);
            for (let i = exemplosArr.length; i < estruturaArr.length; i++) {
              exemplosArr.push({ exemplos: [] });
    }
  }

          const explicacaoTecnicaRaw = resTecnica.status === "fulfilled" ? resTecnica.value : [];
          const explicacaoFeynmanRaw = resFeynman.status === "fulfilled" ? resFeynman.value : [];
          const explicacaoTecnicaArr = normalizeStageResults(explicacaoTecnicaRaw, estruturaArr.length, "exp.A", logs);
          const explicacaoFeynmanArr = normalizeStageResults(explicacaoFeynmanRaw, estruturaArr.length, "exp.B", logs);

          console.log(`[explain] Exemplos: ${resExemplos.status} (${exemplosArr.length})`);
          console.log(`[explain] Explicação A técnica: ${resTecnica.status} (${explicacaoTecnicaArr.length})`);
          console.log(`[explain] Explicação B Feynman: ${resFeynman.status} (${explicacaoFeynmanArr.length})`);

          // Se ambas explicações falharam, lança erro para cair no fallback total
          if (explicacaoTecnicaArr.length === 0 && explicacaoFeynmanArr.length === 0) {
            throw new Error("Ambas explicações (A + B) falharam");
          }

          const dualInput = buildDualInput(estruturaArr, exemplosArr, explicacaoTecnicaArr, explicacaoFeynmanArr);

          await sendEvent({ progress: 55, message: "Explicações técnica e Feynman geradas, iniciando consolidação..." });

          // ══════════════════════════════════════════════════════════════════
          //  CHAMADA 5 — ANÁLISE FINAL / FUSÃO
          // ══════════════════════════════════════════════════════════════════
          const valMsgs = [{ role: "system", content: SYS_FUSION }, { role: "user", content: mergeValidatePrompt(dualInput, cls) }];
          let fused = null;
          try {
            const valRaw = await callFinalAnalysis(valMsgs, context.env, logs, "fusão");
            const valArr = normalizeStageResults(valRaw, dualInput.length, "fusão", logs);
            if (valArr.length === dualInput.length) {
              fused = applyMergeValidation(dualInput, valArr);
            }
          } catch (analysisErr) {
            console.log(`[explain] Análise final falhou (${analysisErr.message}), usando merge cru`);
          }
          if (!fused || fused.length === 0) {
            if (logs) logs.push({ provider: "fallback", model: "raw", ok: true, step: "fusão-raw", ts: Date.now() });
            fused = dualInput.map((d) => ({
              dispositivo: d.dispositivo,
              explicacao: d.explicacaoA || d.explicacaoB || "Explicação não disponível",
              exemplos: d.exemplos,
              jurisprudencia: null,
              pena: null,
              fundamentacao: d.fundamentacao,
            }));
          }

          result = fused;

          await sendEvent({ progress: 90, message: "Fusão, validação e jurisprudências concluídas" });

        } catch (pipeErr) {
          // ── Fallback total: trilha curta de contingência gera o resultado final ──
          console.log(`[explain] Pipeline falhou (${pipeErr.message}), tentando fallback total`);
          await sendEvent({ progress: 50, message: "Recalculando via trilha de contingência..." });

          const fbMsgs = [{ role: "system", content: SYS_FALLBACK }, { role: "user", content: fullFallbackPrompt(inputText, cls) }];
          try {
            result = await callFullFallback(fbMsgs, context.env, logs, "fallback-total", inputText);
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
