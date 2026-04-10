// explain.js - file purpose: .js code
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
import { runStage } from "../_lib/model-orchestrator.js";

// Extrai o primeiro array JSON válido da resposta — sobrevive a texto extra,
// múltiplos blocos de código e formatação inesperada do modelo
// ── Prompts ───────────────────────────────────────────────────────────────────
const SYS = "Você é um professor de direito brasileiro, especialista em todas as áreas (penal, civil, constitucional, administrativo, tributário, trabalhista, etc.). Sua missão é ensinar de forma clara, didática e precisa. Retorne APENAS JSON válido, sem texto antes ou depois, sem blocos de código markdown. Nos campos 'explicacao' e 'exemplos' use texto absolutamente puro (sem asteriscos, negrito, itálico, HTML ou markdown). No campo 'dispositivo', use **negrito** apenas nos marcadores hierárquicos (Art., §, I, II, a), b), etc.).";
const DS_CHAT = "deepseek-chat";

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

// ── Contexto dinâmico por ramo (prompt geral + módulos específicos) ───────────
const PROMPT_BASE_UNIVERSAL = [
  "- Use linguagem técnica, sóbria e objetiva, sempre ancorada na literalidade útil do dispositivo.",
  "- Evite doutrina aberta, histórico legislativo e comparações não pedidas pelo texto.",
  "- Não crie elementos que não estejam no dispositivo (ou que não sejam inferência jurídica mínima e inevitável).",
  "- Se houver incerteza sobre jurisprudência específica, prefira retornar null no campo jurisprudencia.",
];

const CONTEXTO_RAMO = {
  penal: {
    focus: "Conduta, elemento subjetivo e consequência penal/civil expressa no texto.",
    guardrails: [
      "Boilerplate penal é proibido salvo indispensável para entender o dispositivo.",
      "Não extrapolar para tentativa, concurso de crimes, continuidade delitiva ou causas de aumento não expressas.",
      "Pena textual deve ficar no campo pena; não repetir no campo explicacao.",
    ],
  },
  constitucional: {
    focus: "Princípio, garantia e alcance normativo do texto constitucional.",
    guardrails: [
      "Não existe pena neste ramo para este pipeline.",
      "Evitar filosofia constitucional abstrata; focar carga normativa aplicável.",
    ],
  },
  tributário: {
    focus: "Hipótese de incidência, base de cálculo, sujeito e obrigação definida.",
    guardrails: [
      "Não inserir pena criminal.",
      "Evitar taxonomia teórica longa de espécies tributárias se não estiver no texto.",
    ],
  },
  trabalhista: {
    focus: "Direito, verba, prazo, dever e efeito prático imediato.",
    guardrails: [
      "Não inserir pena privativa de liberdade.",
      "Focar aplicação prática da regra no contrato/trabalho.",
    ],
  },
  civil: {
    focus: "Requisitos legais, efeitos patrimoniais/pessoais e consequências diretas.",
    guardrails: [
      "Não inserir pena criminal.",
      "Evitar digressões históricas e comparadas.",
    ],
  },
  administrativo: {
    focus: "Competência, procedimento, conduta administrativa e sanções administrativas/civis.",
    guardrails: [
      "Não confundir ilícito administrativo com tipo penal sem base textual expressa.",
      "Manter aderência aos elementos do dispositivo.",
    ],
  },
  processual: {
    focus: "Legitimidade, prazo, competência, recurso e efeito processual.",
    guardrails: [
      "Não discutir mérito material além do que o texto processual impõe.",
    ],
  },
  misto: {
    focus: "Consequências e estrutura normativa restrita ao dispositivo.",
    guardrails: [
      "Sem digressões teóricas extensas.",
    ],
  },
};

const getContextoRamo = (ramo) => {
  const def = CONTEXTO_RAMO[ramo] || CONTEXTO_RAMO.misto;
  const base = PROMPT_BASE_UNIVERSAL.map((l) => `- ${l.replace(/^- /, "")}`).join("\n");
  const guard = (def.guardrails || []).map((g) => `- ${g}`).join("\n");
  return `\nBASE GERAL:\n${base}\n\nFOCO DO RAMO:\n- ${def.focus}\n\nGUARDRAILS DO RAMO:\n${guard}\n`;
};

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
EXPLICAÇÃO B (Mistral): ${it.explicacaoB || "(não disponível)"}
EXPLICAÇÃO C (Paralela): ${it.explicacaoC || "(não disponível)"}`;
  }).join("\n\n");
  const contextoRamo = cls.ramo ? getContextoRamo(cls.ramo) : "";
  const ramoSection = cls.ramo ? `\nCONTEXTO DO RAMO (${cls.ramo.toUpperCase()}):${contextoRamo}\n` : "";
  const penaField = cls.tem_pena
    ? `- Extraia a descrição da pena (quando houver previsão expressa no dispositivo) e retorne-a como string no campo "pena". Se não houver pena, retorne null.`
    : `- O campo "pena" deve ser SEMPRE null neste ramo — não existe pena privativa de liberdade ou multa penal aplicável.`;

  return `Você receberá dispositivos legais, cada um com TRÊS explicações independentes (A, B e C) geradas por modelos diferentes.

Para CADA dispositivo, gere um único objeto final com os campos obrigatórios indicados abaixo.
${ramoSection}
REGRA CRÍTICA — O CAMPO "explicacao" É UM TEXTO FINAL PARA O LEITOR:
- NUNCA mencione "Explicação A", "Explicação B", "Explicação C", "o modelo anterior", "Gemini", "Mistral" ou qualquer fonte.
- NUNCA inclua comparações entre fontes: frases como "A incorretamente...", "B omitiu...", "C divergiu..." ou "diferentemente de A..." são proibidas.
- NUNCA exponha seu raciocínio de validação, processo de fusão ou meta-comentários sobre as explicações recebidas.
- Se alguma explicação estiver errada, simplesmente escreva a versão correta — sem mencionar o erro da fonte.
- Imagine que o leitor nunca viu as explicações A e B. O texto deve ser autocontido e direto.

REGRAS GERAIS DE FUSÃO:
- Combine o melhor das três explicações (A, B e C): preserve detalhes corretos; corrija erros factuais ou jurídicos silenciosamente.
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
  const hypotheses = spec.internalHypotheses.slice(0, 3).map(h => `- ${h}`).join("\n") || "- Regra geral do dispositivo.";
  const excluded = spec.excludedObjects.length ? spec.excludedObjects.slice(0, 5).join(", ") : "nenhum";
  const distinctions = spec.neighboringDistinctions.slice(0, 3).map(d => `- ${d}`).join("\n") || "- Sem distinções adicionais.";

  return `Você é um gerador de exemplos práticos para direito brasileiro. Responda apenas com um array JSON de strings.

Dispositivo: ${dispositivo}
Explicação técnica: ${explicacao}

Verbos nucleares: ${spec.nuclearVerbs.join(", ") || "nenhum"}
Objetos materiais: ${spec.materialObjects.join(", ") || "nenhum"}
Hipóteses internas:
${hypotheses}
Proibido usar objetos de blocos vizinhos: ${excluded}
Distinções relevantes:
${distinctions}

Regras:
- Gere no máximo 3 exemplos práticos.
- Cada exemplo deve ter entre 40 e 90 palavras.
- Use nomes fictícios simples.
- Não use markdown, não adicione campos extras e não retorne objetos.
- Cada exemplo deve ilustrar claramente a regra ou a hipótese mencionada.
`;
};

// ══════════════════════════════════════════════════════════════════════════════
//  FALLBACK TOTAL — DeepSeek Chat gera tudo sozinho
// ══════════════════════════════════════════════════════════════════════════════

const fullFallbackPrompt = (text) => `Você é um assistente jurídico sóbrio. Retorne apenas JSON válido, sem texto adicional.

[
  {
    "dispositivo": "Transcrição literal com hierarquia completa do dispositivo.",
    "explicacao": "Explicação final precisa, em 4 blocos separados por linha em branco.",
    "exemplos": ["Strings de texto puro, entre 60 e 100 palavras, mostrando aplicação ou não da regra."],
    "jurisprudencia": "Súmula ou tese relevante, ou null.",
    "pena": "Descrição da pena ou null.",
    "fundamentacao": "Artigos aplicáveis ou null."
  }
]

Regras:
- Retorne apenas JSON válido, sem markdown e sem campos extras.
- Use 4 blocos na explicação: regra principal; elementos/hipóteses; distinções; consequências.
- Gere até 3 exemplos claros, cada um com 60–100 palavras.
- Não invente jurisprudência genericamente.

${GRANULARIDADE}

DISPOSITIVOS:
${text}`;

// ── API wrappers orquestrados por functions/_lib/model-orchestrator.js ──
// ── Merge helpers ─────────────────────────────────────────────────────────────
const pickExplanationText = (obj) => {
  if (!obj || typeof obj !== "object") return "";
  const candidates = [
    obj.explicacao,
    obj.explanation,
    obj.texto,
    obj.text,
    obj.resumo,
    obj.conteudo,
    obj.content,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) return c.trim();
  }
  return "";
};

const buildParallelInput = (qwenArr, geminiArr, mistralArr, thirdArr) => {
  return qwenArr.map((qItem, idx) => {
    const gItem = idx < geminiArr.length ? geminiArr[idx] : null;
    const mItem = idx < mistralArr.length ? mistralArr[idx] : null;
    const cItem = idx < thirdArr.length ? thirdArr[idx] : null;
    return {
      dispositivo: qItem.dispositivo,
      explicacaoA: pickExplanationText(gItem),
      explicacaoB: pickExplanationText(mItem),
      explicacaoC: pickExplanationText(cItem),
      exemplos: Array.isArray(qItem.exemplos) ? qItem.exemplos : [],
      fundamentacao: qItem.fundamentacao,
      // Pena determinística da segmentação (prioridade sobre IA)
      _resolvedPenalty: qItem._resolvedPenalty || null,
    };
  });
};

const splitIntoBlocks = (text) => {
  if (typeof text !== "string") return [];
  return text.split(/\n\s*\n/g).map(b => b.trim()).filter(Boolean);
};

const forceFourBlocks = (text) => {
  const blocks = splitIntoBlocks(text);
  if (blocks.length === 4) return blocks.join("\n\n");
  const compact = String(text || "").replace(/\s+/g, " ").trim();
  if (!compact) return "";
  const sentences = compact.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length < 4) return compact;
  const chunkSize = Math.ceil(sentences.length / 4);
  const rebuilt = [];
  for (let i = 0; i < 4; i += 1) {
    const seg = sentences.slice(i * chunkSize, (i + 1) * chunkSize).join(" ").trim();
    if (seg) rebuilt.push(seg);
  }
  return rebuilt.join("\n\n");
};

const detectContradictions = (dispositivo, explicacao) => {
  const d = String(dispositivo || "").toLowerCase();
  const e = String(explicacao || "").toLowerCase();
  const contradictions = [];
  if (d.includes("constitui crime") && e.includes("infração administrativa")) {
    contradictions.push("crime_vs_infracao_administrativa");
  }
  if (d.includes("sabe inocente") && e.includes("sem necessidade de dolo")) {
    contradictions.push("dolo_required_but_denied");
  }
  return contradictions;
};

const scoreExplanationCandidate = (dispositivo, text) => {
  if (!text || !text.trim()) return { score: -100, contradictions: [], blocks: 0 };
  const contradictions = detectContradictions(dispositivo, text);
  const blocks = splitIntoBlocks(text).length;
  let score = 0;
  if (blocks === 4) score += 3;
  else if (blocks >= 3) score += 1;
  score -= contradictions.length * 8;
  score += Math.min(text.length / 600, 1);
  return { score, contradictions, blocks };
};

const applyMergeValidation = (parallelInput, valArr) => {
  return parallelInput.map((item, idx) => {
    const v = idx < valArr.length ? valArr[idx] : null;
    const auditText = pickExplanationText(v);
    const candidates = [
      { source: "audit", text: auditText },
      { source: "A", text: item.explicacaoA || "" },
      { source: "B", text: item.explicacaoB || "" },
      { source: "C", text: item.explicacaoC || "" },
    ].map((c) => ({ ...c, metrics: scoreExplanationCandidate(item.dispositivo, c.text) }));
    candidates.sort((a, b) => b.metrics.score - a.metrics.score);
    const best = candidates[0];
    const fusedText = forceFourBlocks(best?.text || "");

    // Pena determinística tem prioridade absoluta sobre o que a IA retornou
    const aiPena = v?.pena ?? null;
    const deterministicPena = item._resolvedPenalty || null;
    const finalPena = deterministicPena || aiPena;
    return {
      dispositivo: item.dispositivo,
      explicacao: fusedText || item.explicacaoA || item.explicacaoB || item.explicacaoC || "",
      exemplos: Array.isArray(item.exemplos)
        ? item.exemplos.map(ex => typeof ex === 'string' ? ex : (ex?.texto || ex?.exemplo || ex?.descricao || JSON.stringify(ex)))
        : [],
      jurisprudencia: v?.jurisprudencia && v.jurisprudencia !== "null" ? v.jurisprudencia : null,
      pena: finalPena,
      fundamentacao: v?.fundamentacao || item.fundamentacao || "",
      _mergeDebug: {
        chosenSource: best?.source || "none",
        candidates: candidates.map((c) => ({
          source: c.source,
          score: c.metrics.score,
          blocks: c.metrics.blocks,
          contradictions: c.metrics.contradictions,
        })),
      },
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
//  HANDLER — SSE Streaming Pipeline (3 explicações paralelas + análise final)
// ══════════════════════════════════════════════════════════════════════════════

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  const startedAtMs = Date.now();
  let rateLimitHeaders = {};
  let rateLimitTelemetry = null;
  let keyType = "free";
  const requestState = { stageBlacklist: {}, explanationAFamily: "", explanationFamiliesUsed: new Set(), examplesFailures: 0 };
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

    // ── Pipeline (writes SSE events directly to stream writer) ────────────────
    const isDev = keyType === "dev";
    let streamDoneSent = false;
    const pipelinePromise = (async () => {
      const logs = [];
      let streamEndReason = "unknown";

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
        const devDebug = isDev ? { parallel: {}, audit: {}, merge: {} } : null;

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
          let qwenArr = await runStage("structure", qwenMsgs, context.env, logs, requestState, { requiresJson: true });

          if (qwenArr.length === 0) {
            console.log("[explain] Qwen retornou 0 dispositivos");
            streamEndReason = "empty_result";
            queueMetric("error", {
              errorCode: "empty_result",
              errorMessage: "Nenhum dispositivo identificado",
            });
            await sendEvent({ progress: 100, message: "Nenhum dispositivo encontrado.", result: [] });
            await writer.write(encoder.encode("data: [DONE]\n\n"));
            streamDoneSent = true;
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
          //  CHAMADA 2 — PARALELA: três explicações em paralelo (A, B, C)
          // ══════════════════════════════════════════════════════════════════
          const explicacaoMsgs = [{ role: "system", content: SYS }, { role: "user", content: mistralExplicacaoPrompt(segmentedArr, cls) }];

          const [resGemini, resMistral, resThird] = await Promise.allSettled([
            runStage("explanationA", explicacaoMsgs, context.env, logs, requestState, {
              requiresJson: true,
              preferredProviders: ["gemini", "openrouter", "groq", "deepseek", "mistral"],
            }),
            runStage("explanationB", explicacaoMsgs, context.env, logs, requestState, {
              requiresJson: true,
              disallowedProviders: ["gemini"],
              preferredProviders: ["groq", "openrouter", "mistral", "deepseek"],
            }),
            runStage("explanationC", explicacaoMsgs, context.env, logs, requestState, {
              requiresJson: true,
              disallowedProviders: ["gemini"],
              preferredProviders: ["openrouter", "mistral", "groq", "deepseek"],
            }),
          ]);

          const geminiArr  = resGemini.status === "fulfilled"  ? resGemini.value  : [];
          const mistralArr = resMistral.status === "fulfilled" ? resMistral.value : [];
          const thirdArr   = resThird.status === "fulfilled"   ? resThird.value   : [];
          if (devDebug) {
            devDebug.parallel.raw = {
              explanationA: geminiArr,
              explanationB: mistralArr,
              explanationC: thirdArr,
            };
          }

          console.log(`[explain] Explicação A: ${resGemini.status} (${geminiArr.length})`);
          console.log(`[explain] Explicação B: ${resMistral.status} (${mistralArr.length})`);
          console.log(`[explain] Explicação C: ${resThird.status} (${thirdArr.length})`);

          // Se todas falharam, lança erro para cair no fallback total
          if (geminiArr.length === 0 && mistralArr.length === 0 && thirdArr.length === 0) {
            throw new Error("Todas as explicações paralelas falharam");
          }

          const parallelInput = buildParallelInput(segmentedArr, geminiArr, mistralArr, thirdArr);
          if (devDebug) devDebug.parallel.input = parallelInput;
          const parallelWithText = parallelInput.filter((it) => (it.explicacaoA || it.explicacaoB || it.explicacaoC).trim().length > 0);
          if (parallelWithText.length === 0) {
            throw new Error("Explicações paralelas retornaram sem campo de explicação utilizável");
          }

          await sendEvent({ progress: 55, message: "Três explicações geradas, iniciando fusão e validação..." });

          // ══════════════════════════════════════════════════════════════════
          //  CHAMADA 3 — Audit validator: fusão + validação + jurisprudência
          // ══════════════════════════════════════════════════════════════════
          const valMsgs = [{ role: "system", content: SYS }, { role: "user", content: mergeValidatePrompt(parallelInput, cls) }];
          try {
            const valArr = await runStage("audit", valMsgs, context.env, logs, requestState, { requiresJson: true });
            if (devDebug) devDebug.audit.output = valArr;
            result = applyMergeValidation(parallelInput, valArr);
          } catch {
            console.log(`[explain] Todas fusões falharam, usando melhor explicação disponível`);
            if (logs) logs.push({ provider: "fallback", model: "raw", ok: true, step: "fusão-raw", ts: Date.now() });
            result = parallelInput.map(d => ({
              dispositivo: d.dispositivo,
              explicacao: d.explicacaoA || d.explicacaoB || d.explicacaoC || "",
              exemplos: d.exemplos,
              jurisprudencia: null,
              pena: d._resolvedPenalty || null,
              fundamentacao: d.fundamentacao,
            }));
          }
          if (devDebug) {
            devDebug.merge.decisions = result.map((r) => ({
              dispositivoPreview: (r.dispositivo || "").slice(0, 120),
              merge: r._mergeDebug || null,
            }));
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
          result = result.map((it) => {
            const original = typeof it.explicacao === "string" ? it.explicacao : "";
            const sanitized = sanitizeExplanationText(original, it.dispositivo, cls.ramo);
            const hasSanitizedContent = typeof sanitized === "string" && sanitized.trim().length > 0;
            return {
              ...it,
              // Fail-safe: nunca devolve explicação vazia por excesso de sanitização.
              explicacao: hasSanitizedContent ? sanitized : original,
            };
          });
          // Campo interno de depuração não deve ir para o payload final
          result = result.map(({ _mergeDebug, ...rest }) => rest);
          console.log(`[explain] Explicações higienizadas (sanitizer aplicado)`);

          // ══════════════════════════════════════════════════════════════════
          //  GERAÇÃO DE EXEMPLOS VIA ESPECIFICAÇÃO
          // ══════════════════════════════════════════════════════════════════
          await sendEvent({ progress: 95, message: "Gerando exemplos práticos construtivos..." });
          
          const allDispositivos = result.map(it => it.dispositivo);
          
          const EXAMPLES_CONCURRENCY_LIMIT = 3;
          const EXAMPLE_FAILURE_SKIP_THRESHOLD = 2;

          async function runInBatches(items, limit, worker) {
            for (let i = 0; i < items.length; i += limit) {
              const batch = items.slice(i, i + limit);
              if (isDev) console.log(`[explain] stage: "examples-batch" fromIndex: ${i} toIndex: ${i + batch.length - 1} batchSize: ${batch.length}`);
              await Promise.all(
                batch.map((item, batchIndex) => worker(item, i + batchIndex))
              );
            }
          }

          async function generateExamplesForItem(it, i) {
              if (requestState.examplesFailures >= EXAMPLE_FAILURE_SKIP_THRESHOLD) {
                  if (isDev) console.log(`[explain] examples stage reducing ambition após ${requestState.examplesFailures} falhas`);
                  if (logs) logs.push({ stage: "examples", provider: "examples-subpipeline", model: "reduced-ambition", ok: true, step: "reduced_ambition_after_failures", examplesFailures: requestState.examplesFailures, ts: Date.now() });
                  it.exemplos = [];
                  return;
              }

              const spec = buildExampleSpec(it.dispositivo, segmentedArr[i]?._segType || 'unknown', cls.ramo, i, allDispositivos);
              const msgs = [
                  { role: "system", content: "Responda APENAS com um array JSON válido contendo strings puras. Sem tags, sem conversas. Exemplo de saída: [\"Exemplo 1\", \"Exemplo 2\"]" },
                  { role: "user", content: examplesPrompt(it.dispositivo, it.explicacao, spec) }
              ];

              try {
                  let exResult = await runStage("examples", msgs, context.env, logs, requestState, { requiresJson: true });
                  if (!Array.isArray(exResult)) exResult = [];
                  const validEx = validateExamplesAgainstSpec(exResult, spec);
                  if (validEx.length > 0) {
                      it.exemplos = validEx;
                      return;
                  }
                  requestState.examplesFailures += 1;
                  if (logs) logs.push({ stage: "examples", provider: "examples-subpipeline", model: "validation", ok: false, step: "examples-empty-after-validation", examplesFailures: requestState.examplesFailures, ts: Date.now() });
              } catch (e) {
                  requestState.examplesFailures += 1;
                  if (logs) logs.push({ stage: "examples", provider: "examples-subpipeline", model: "subpipeline", ok: false, step: "examples-error", error: e.message, examplesFailures: requestState.examplesFailures, ts: Date.now() });
              }

              it.exemplos = [];
          }

          await runInBatches(result, EXAMPLES_CONCURRENCY_LIMIT, generateExamplesForItem);

        } catch (pipeErr) {

          // ── Fallback total: DeepSeek Chat gera tudo sozinho ─────────────
          console.log(`[explain] Pipeline falhou (${pipeErr.message}), tentando DeepSeek fallback total`);
          await sendEvent({ progress: 50, message: "Recalculando via modelo principal..." });

          const fbMsgs = [{ role: "system", content: SYS }, { role: "user", content: fullFallbackPrompt(inputText) }];
          try {
            const fbArr = await runStage("fallbackTotal", fbMsgs, context.env, logs, requestState, { requiresJson: true });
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
        if (isDev) {
          finalEvt.logs = logs;
          finalEvt.debug = devDebug;
        }
        await sendEvent(finalEvt);
        await writer.write(encoder.encode("data: [DONE]\n\n"));
        streamDoneSent = true;
        streamEndReason = "success";

      } catch (fatalErr) {
        streamEndReason = "fatal_error";
        console.error("[explain] Erro fatal no pipeline:", fatalErr);
        queueMetric("error", {
          errorCode: "pipeline_error",
          errorMessage: fatalErr?.message || "Erro interno",
        });
        captureException(context, trace, fatalErr, { stage: "explain-sse-pipeline" });
        logRequest(trace, 500, fatalErr, { stage: "explain-sse-pipeline" });
        try { await sendEvent({ error: fatalErr.message || "Erro interno." }); } catch { /* stream closed */ }
        if (!streamDoneSent) {
          try {
            await writer.write(encoder.encode("data: [DONE]\n\n"));
            streamDoneSent = true;
          } catch {
            // stream já fechada/abortada
          }
        }
      } finally {
        keepaliveActive = false;
        logs.push({
          stage: "sse",
          provider: "stream",
          model: "lifecycle",
          ok: streamEndReason === "success",
          reason: streamEndReason,
          doneSent: streamDoneSent,
          ts: Date.now(),
        });
        try { await writer.close(); } catch { /* already closed */ }
      }
    })();
    pipelinePromise.catch(() => {});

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
