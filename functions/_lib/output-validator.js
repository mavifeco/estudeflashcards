// output-validator.js - file purpose: .js code
// functions/_lib/output-validator.js

// Camada de validação programática pós-fusão.

// Detecta erros estruturais e jurídicos comuns na saída final da IA.

// Princípio: em caso de dúvida, prefira saída conservadora.



// ══════════════════════════════════════════════════════════════════════════════

import { extractMaterialObjects } from "./example-spec-builder.js";
//  EXTRAÇÃO DE MARCADORES DO DISPOSITIVO

// ══════════════════════════════════════════════════════════════════════════════



/**

 * Extrai todos os marcadores hierárquicos presentes no campo "dispositivo":

 * parágrafos, incisos romanos e alíneas.

 */

function extractEnumeratedMarkers(dispositivo) {

  const clean = (dispositivo || "").replace(/\*\*/g, "");



  // Parágrafos: § 1º, § 2º, Parágrafo único

  const paragraphs = [];

  const reParag = /§\s*(\d+)[°ºo]?/g;

  let m;

  while ((m = reParag.exec(clean)) !== null) {

    paragraphs.push(`§${m[1]}`);

  }

  if (/Parágrafo\s+[úu]nico/i.test(clean)) paragraphs.push("parágrafo único");



  // Incisos romanos: I –, II –, etc. (apenas marcadores de lista, não em meio a frase)

  const incisos = [];

  const reInciso = /(?:^|[\n;:,])\s*([IVXLCDM]+)\s*[–—-]/gm;

  while ((m = reInciso.exec(clean)) !== null) {

    const inciso = m[1].toUpperCase();

    if (!incisos.includes(inciso)) incisos.push(inciso);

  }



  // Alíneas: a), b), c)

  const alineas = [];

  const reAlinea = /(?:^|[\n;:,])\s*([a-z])\)/gm;

  while ((m = reAlinea.exec(clean)) !== null) {

    const a = m[1].toLowerCase();

    if (!alineas.includes(a)) alineas.push(a);

  }



  return { paragraphs, incisos, alineas };

}



/**

 * Converte numeral romano para inteiro.

 */

function romanToInt(roman) {

  const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

  let result = 0;

  const r = roman.toUpperCase();

  for (let i = 0; i < r.length; i++) {

    const curr = map[r[i]] || 0;

    const next = map[r[i + 1]] || 0;

    result += curr < next ? -curr : curr;

  }

  return result;

}



/**

 * Verifica se um numeral romano é válido (fica na sequência do conjunto).

 */

function isValidRoman(s) {

  return /^[IVXLCDM]+$/.test(s) && romanToInt(s) > 0;

}





// ══════════════════════════════════════════════════════════════════════════════

//  DETECÇÃO DE REFERÊNCIAS INVENTADAS

// ══════════════════════════════════════════════════════════════════════════════



/**

 * Detecta se a explicação menciona incisos, alíneas ou parágrafos

 * que NÃO existem no dispositivo real.

 *

 * Retorna { hasInvented, invented: [...] }

 */

function detectInventedReferences(dispositivo, explicacao) {

  const markers = extractEnumeratedMarkers(dispositivo);

  const text = (explicacao || "").replace(/\*\*/g, "");

  const invented = [];



  // ── Incisos inventados ──

  if (markers.incisos.length > 0) {

    // Encontra incisos mencionados na explicação

    const reInText = /\binciso\s+([IVXLCDM]+)\b/gi;

    let m;

    while ((m = reInText.exec(text)) !== null) {

      const mentioned = m[1].toUpperCase();

      if (isValidRoman(mentioned) && !markers.incisos.includes(mentioned)) {

        invented.push({ type: "inciso", value: mentioned });

      }

    }

    // Também detecta padrões como "I, II, III e IV" onde IV não existe

    const reListInciso = /\b([IVXLCDM]+)\s*(?:,|\be\b)/gi;

    while ((m = reListInciso.exec(text)) !== null) {

      const candidate = m[1].toUpperCase();

      if (isValidRoman(candidate) && candidate.length <= 5 && !markers.incisos.includes(candidate)) {

        // Só marca como inventado se o dispositivo tem incisos mas não tem esse

        if (markers.incisos.length > 0 &&

            romanToInt(candidate) > romanToInt(markers.incisos[markers.incisos.length - 1])) {

          invented.push({ type: "inciso_overflow", value: candidate });

        }

      }

    }

  }



  // ── Alíneas inventadas ──

  if (markers.alineas.length > 0) {

    const maxAlinea = markers.alineas.sort().slice(-1)[0];

    const maxCode = maxAlinea.charCodeAt(0);

    const reAlineaText = /\balínea\s+([a-z])\b/gi;

    let m2;

    while ((m2 = reAlineaText.exec(text)) !== null) {

      const a = m2[1].toLowerCase();

      if (!markers.alineas.includes(a) && a.charCodeAt(0) > maxCode) {

        invented.push({ type: "alinea", value: a + ")" });

      }

    }

  }



  return { hasInvented: invented.length > 0, invented };

}





// ══════════════════════════════════════════════════════════════════════════════

//  VALIDAÇÃO DO CAMPO JURISPRUDÊNCIA

// ══════════════════════════════════════════════════════════════════════════════



// Padrões que indicam jurisprudência genérica/boilerplate não ancorada

const JURISPRUDENCIA_GENERIC_PATTERNS = [

  /Súmula\s+\d+\s+do\s+STF:\s*É\s+inconstitucional\b/i,  // genérica demais

  /ampla\s+defesa\s+e\s+contraditório/i,

  /princípio\s+da\s+legalidade/i,

  /princípio\s+da\s+proporcionalidade/i,

  /dignidade\s+da\s+pessoa\s+humana/i,

  /razoável\s+duração\s+do\s+processo/i,

  /acesso\s+à\s+justiça/i,

];



// Marcadores de qualidade — indicam jurisprudência específica (boa)

const JURISPRUDENCIA_QUALITY_SIGNALS = [

  /Súmula\s+(?:Vinculante\s+)?\d+/i,

  /\bSTF\b|\bSTJ\b|\bTST\b|\bTSE\b/,

  /Recurso\s+(?:Especial|Extraordinário|Repetitivo)/i,

  /Tese\s+(?:de\s+)?Repercussão\s+Geral/i,

  /Tema\s+\d+/i,

];



/**

 * Valida o campo jurisprudência. Retorna null se não houver base confiável,

 * ou a string limpa se houver qualidade suficiente.

 */

function validateJurisprudenciaField(jurisprudencia, dispositivo) {

  if (!jurisprudencia || jurisprudencia === "null") return null;



  const text = String(jurisprudencia);



  // Muito curto → provável boilerplate ou placeholder

  if (text.trim().length < 30) return null;



  // Sem nenhum sinal de qualidade (tribunal, súmula, tema) → nula

  const hasQualitySignal = JURISPRUDENCIA_QUALITY_SIGNALS.some(re => re.test(text));

  if (!hasQualitySignal) return null;



  // Muitos padrões genéricos sem especificidade → nula

  const genericCount = JURISPRUDENCIA_GENERIC_PATTERNS.filter(re => re.test(text)).length;

  if (genericCount >= 2) return null;



  // Dispositivo tem art. → verifica se a jurisprudência menciona algum artigo próximo

  // (heurística leve: não invalidamos com base nisso, apenas logamos)



  return text;

}





// ══════════════════════════════════════════════════════════════════════════════

//  DETECÇÃO DE BOILERPLATE GENÉRICO

// ══════════════════════════════════════════════════════════════════════════════



// Frases de boilerplate penal que só são válidas se o dispositivo as sustenta

const BOILERPLATE_PATTERNS = [

  { re: /\bação\s+penal\s+pública\s+incondicionada\b/i,    tag: "acao_penal_incondicionada" },

  { re: /\bação\s+penal\s+pública\s+condicionada\b/i,      tag: "acao_penal_condicionada" },

  { re: /\bcrime\s+impossível\b/i,                          tag: "crime_impossivel" },

  { re: /\btentativa\s+(?:é\s+)?(?:admitida|possível|cabível)\b|\badmite\s+tentativa\b/i, tag: "tentativa" },

  { re: /\bsujeito\s+ativo\b|\bsujeito\s+passivo\b/i,      tag: "sujeitos_crime" },

  { re: /\btipo\s+subjetivo\b|\bdolo\s+específico\b/i,      tag: "tipo_subjetivo" },

  { re: /\bbem\s+jurídico\s+(?:tutelado|protegido)\b/i,     tag: "bem_juridico" },

  { re: /\bcausa\s+de\s+aumento\b/i,                        tag: "causa_aumento" },

  { re: /\bcausa\s+de\s+diminuição\b/i,                     tag: "causa_diminuicao" },

  { re: /\bconcurso\s+(?:de\s+)?(?:crimes|pessoas|agentes)\b/i, tag: "concurso" },

  { re: /\bclassifica(?:-se|ção)\s+como\s+crime\b/i,        tag: "classificacao_crime" },

];



/**

 * Detecta frases de boilerplate genérico na explicação.

 * Retorna array de tags encontradas.

 */

function detectGenericBoilerplate(explicacao, dispositivo) {

  const text = (explicacao || "").toLowerCase();

  const dispLower = (dispositivo || "").toLowerCase();

  const found = [];



  for (const { re, tag } of BOILERPLATE_PATTERNS) {

    if (re.test(text)) {

      // "causa de aumento" só é boilerplate se o dispositivo não menciona aumento

      if (tag === "causa_aumento" && /aumento|agrav/i.test(dispLower)) continue;

      if (tag === "causa_diminuicao" && /diminui|atenua/i.test(dispLower)) continue;

      if (tag === "tentativa" && /tentativa|tentado/i.test(dispLower)) continue;

      found.push(tag);

    }

  }



  return found;

}





// ══════════════════════════════════════════════════════════════════════════════

//  VALIDAÇÃO DE ANCORAGEM NO DOMÍNIO

// ══════════════════════════════════════════════════════════════════════════════



/**

 * Extrai termos-chave do objeto material do dispositivo

 * (substantivos concretos do texto legal).

 */

function extractDomainTerms(dispositivo) {

  const clean = (dispositivo || "").replace(/\*\*/g, "").toLowerCase();

  // Remove marcadores hierárquicos e pontuação

  const stripped = clean

    .replace(/art\.?\s*\d+[a-z]?[-\s]*/gi, "")

    .replace(/§\s*\d+[°ºo]?/g, "")

    .replace(/parágrafo\s+[úu]nico/gi, "")

    .replace(/\b[ivxlcdm]+\s*[–—-]/g, "")

    .replace(/[a-z]\)/g, "")

    .replace(/\[\.\.\.]/g, "");

  // Extrai palavras com 5+ chars (termos substantivos)

  const words = stripped.match(/\b[a-záéíóúâêîôûãõüç]{5,}\b/g) || [];

  // Remove stopwords comuns

  const stopwords = new Set([

    "quando", "quais", "quem", "como", "para", "sobre", "entre", "desde",

    "antes", "depois", "ainda", "todos", "todas", "tanto", "assim", "também",

    "qualquer", "outros", "outras", "neste", "nesta", "deste", "desta",

    "mediante", "conforme", "incluindo", "exceto", "salvo", "sendo",

    "podendo", "devendo", "sendo", "estiver", "houver", "tiver",

  ]);

  return [...new Set(words.filter(w => !stopwords.has(w)))];

}



/**

 * Verifica se a explicação está ancorada no domínio do dispositivo.

 * Retorna { anchored, score, missingTerms }

 */

function validateDomainAnchoring(dispositivo, explicacao) {

  const domainTerms = extractDomainTerms(dispositivo);

  if (domainTerms.length === 0) return { anchored: true, score: 1, missingTerms: [] };



  const explLower = (explicacao || "").toLowerCase();

  const present = domainTerms.filter(t => explLower.includes(t));

  const score = present.length / Math.min(domainTerms.length, 10);

  // Considera ancorado se >= 25% dos termos do domínio aparecem na explicação

  // ou se o dispositivo é muito curto (poucos termos únicos)

  const threshold = domainTerms.length <= 5 ? 0.2 : 0.25;

  const anchored = score >= threshold || domainTerms.length <= 3;

  const missingTerms = domainTerms

    .filter(t => !explLower.includes(t))

    .slice(0, 5); // limita para debug



  return { anchored, score: Math.round(score * 100) / 100, missingTerms };

}



function extractArticleReference(text) {

  const match = text && text.match(/art\.?\s*(\d+[A-Z]?(?:-[A-Z])?)/i);

  return match ? match[1].toUpperCase() : null;

}



function detectWrongArticleReferences(dispositivo, explicacao) {

  const deviceArticle = extractArticleReference(dispositivo);

  const explArticle = extractArticleReference(explicacao);

  if (deviceArticle && explArticle && deviceArticle !== explArticle) {

    return `referência a artigo errado: ${explArticle} em vez de ${deviceArticle}`;

  }

  return null;

}



function detectIncompleteEnumeration(dispositivo, explicacao) {

  const markers = extractEnumeratedMarkers(dispositivo);

  const text = (explicacao || "").toLowerCase();

  if (markers.incisos.length > 1) {

    const referenced = markers.incisos.filter(i => {
      const lowered = i.toLowerCase();
      const incisoPattern = new RegExp(`\\binciso\\s+${lowered}\\b`, "i");
      const barePattern = new RegExp(`(^|[^A-Za-z0-9À-ÖØ-öø-ÿ])${lowered}($|[^A-Za-z0-9À-ÖØ-öø-ÿ])`, "i");
      return incisoPattern.test(text) || barePattern.test(text);
    });

    if (referenced.length < Math.max(1, markers.incisos.length - 1) && text.length < 180) {

      return `enumeração possivelmente incompleta de incisos (${markers.incisos.length} no dispositivo)`;

    }

  }

  if (markers.alineas.length > 1) {

    const referenced = markers.alineas.filter(a => {
      const lowered = a.toLowerCase();
      const alineaPattern = new RegExp(`\\balínea\\s+${lowered}\\b`, "i");
      const barePattern = new RegExp(`(^|[^A-Za-z0-9À-ÖØ-öø-ÿ])${lowered}\\)($|[^A-Za-z0-9À-ÖØ-öø-ÿ])`, "i");
      return alineaPattern.test(text) || barePattern.test(text);
    });

    if (referenced.length < Math.max(1, markers.alineas.length - 1) && text.length < 180) {

      return `enumeração possivelmente incompleta de alíneas (${markers.alineas.length} no dispositivo)`;

    }

  }

  if (markers.paragraphs.length > 0 && !/par[aá]grafo/.test(text) && text.length < 220) {

    return `parágrafo mencionado sem explicação específica do parágrafo`;

  }

  return null;

}

function detectMaterialObjectMismatch(dispositivo, explicacao) {
  const objects = extractMaterialObjects(dispositivo).map(o => o.toLowerCase()).filter(Boolean);
  const text = (explicacao || "").toLowerCase();
  if (!objects.length || !text || text.length > 260) return null;
  const referencedCount = objects.filter(obj => text.includes(obj)).length;
  if (referencedCount === 0) {
    return `objeto material possivelmente omitido ou trocado; falta referência a ${objects.slice(0, 2).join(", ")}`;
  }
  return null;
}

function detectParagraphSpecificity(dispositivo, explicacao) {
  const markers = extractEnumeratedMarkers(dispositivo);
  const text = (explicacao || "").toLowerCase();
  if (markers.paragraphs.length === 0 || !text || text.length > 260) return null;
  if (!/par[aá]grafo|par[aá]grafo único|caput|inciso|alínea/.test(text)) {
    return `simplificação indevida de parágrafo/inciso; falta distinção clara do ${markers.paragraphs.join(", ")}`;
  }
  return null;
}




function detectOverlyGenericExplanation(dispositivo, explicacao) {

  const domainTerms = extractDomainTerms(dispositivo);

  if (domainTerms.length < 4) return null;

  const explLower = (explicacao || "").toLowerCase();

  const missing = domainTerms.filter(t => !explLower.includes(t));

  if (missing.length >= Math.ceil(domainTerms.length * 0.6) && explicacao.trim().length < 140) {

    return `explicação muito genérica ou pouco ancorada; faltam termos-chave: ${missing.slice(0, 3).join(", ")}`;

  }

  return null;

}





// ══════════════════════════════════════════════════════════════════════════════

//  VALIDAÇÃO COMPLETA DE UM ITEM

// ══════════════════════════════════════════════════════════════════════════════



/**

 * Valida e sanitiza um item do resultado final.

 * Aplica todas as regras programáticas e retorna versão corrigida + log de issues.

 *

 * @param {Object} item - { dispositivo, explicacao, exemplos, jurisprudencia, pena, fundamentacao }

 * @param {Object} opts - { deterministicPenalty, ramo, segType }

 * @returns {{ item: Object, issues: string[], passed: boolean }}

 */

function validateFinalOutputItem(item, opts = {}) {

  const issues = [];

  const { deterministicPenalty, ramo, segType } = opts;



  let {

    dispositivo,

    explicacao,

    exemplos,

    jurisprudencia,

    pena,

    fundamentacao,

  } = item;



  // ── 1. Pena: deterministicPenalty tem prioridade absoluta ──────────────────

  if (deterministicPenalty && pena !== deterministicPenalty) {

    if (pena && pena !== deterministicPenalty) {

      issues.push(`pena: IA retornou "${pena}", substituído por determinística "${deterministicPenalty}"`);

    }

    pena = deterministicPenalty;

  }

  // Tipos não-autônomos nunca têm pena

  const NON_AUTONOMOUS = ["interpretive_rule", "reference_rule", "non_autonomous_complement"];

  if (NON_AUTONOMOUS.includes(segType) && pena) {

    issues.push(`pena: tipo ${segType} não deve ter pena — removida`);

    pena = null;

  }

  // Ramo não penal: garante que pena seja null

  if (ramo && ramo !== "penal" && pena) {

    issues.push(`pena: ramo "${ramo}" não deve ter pena — removida`);

    pena = null;

  }



  // ── 2. Referências inventadas ──────────────────────────────────────────────

  const { hasInvented, invented } = detectInventedReferences(dispositivo, explicacao);

  if (hasInvented) {

    issues.push(`referências inventadas: ${invented.map(i => `${i.type} ${i.value}`).join(", ")}`);

    // Não alteramos a explicação automaticamente (falso-positivo possível),

    // apenas sinalizamos. A remoção aggressiva poderia piorar o texto.

  }



  // ── 3. Boilerplate genérico ────────────────────────────────────────────────

  const boilerplate = detectGenericBoilerplate(explicacao, dispositivo);

  if (boilerplate.length > 0) {

    issues.push(`boilerplate: ${boilerplate.join(", ")}`);

    // Para ramos não-penais: remove frases de boilerplate penal

    if (ramo && ramo !== "penal" && boilerplate.length > 0) {

      for (const { re } of BOILERPLATE_PATTERNS) {

        explicacao = explicacao.replace(re, "").replace(/\s{2,}/g, " ").trim();

      }

      issues.push("boilerplate penal removido (ramo não-penal)");

    }

  }



  // ── 4. Validação de jurisprudência ─────────────────────────────────────────

  const jurisprudenciaValidada = validateJurisprudenciaField(jurisprudencia, dispositivo);

  if (jurisprudencia && !jurisprudenciaValidada) {

    issues.push("jurisprudência: removida (sem qualidade suficiente)");

  }

  jurisprudencia = jurisprudenciaValidada;



  // ── 5. Ancoragem no domínio ────────────────────────────────────────────────

  const anchoring = validateDomainAnchoring(dispositivo, explicacao);
  if (!anchoring.anchored) {
    issues.push(`ancoragem baixa: score=${anchoring.score}, termos ausentes=[${anchoring.missingTerms.join(", ")}]`);
    // Log only — não alteramos (risco de piorar)
  }

  const wrongArticle = detectWrongArticleReferences(dispositivo, explicacao);
  if (wrongArticle) {
    issues.push(wrongArticle);
  }

  const enumerationIssue = detectIncompleteEnumeration(dispositivo, explicacao);
  if (enumerationIssue) {
    issues.push(enumerationIssue);
  }

  const materialIssue = detectMaterialObjectMismatch(dispositivo, explicacao);
  if (materialIssue) {
    issues.push(materialIssue);
  }

  const paragraphIssue = detectParagraphSpecificity(dispositivo, explicacao);
  if (paragraphIssue) {
    issues.push(paragraphIssue);
  }

  const genericIssue = detectOverlyGenericExplanation(dispositivo, explicacao);
  if (genericIssue) {
    issues.push(genericIssue);
  }



  // ── 6. Exemplos: sanitização básica ───────────────────────────────────────

  if (Array.isArray(exemplos)) {

    exemplos = exemplos

      .map(ex => typeof ex === "string" ? ex : (ex?.texto || ex?.exemplo || JSON.stringify(ex)))

      .filter(ex => ex && ex.trim().length > 10);  // remove exemplos vazios

  }



  // ── 7. Sanidade mínima ─────────────────────────────────────────────────────

  if (!explicacao || explicacao.trim().length < 20) {

    issues.push("explicacao: muito curta ou vazia");

  }



  const passed = issues.length === 0;



  return {

    item: { dispositivo, explicacao, exemplos, jurisprudencia, pena, fundamentacao },

    issues,

    passed,

  };

}





// ══════════════════════════════════════════════════════════════════════════════

//  PIPELINE DE VALIDAÇÃO DO ARRAY COMPLETO

// ══════════════════════════════════════════════════════════════════════════════



/**

 * Valida todos os itens do resultado final.

 * Retorna { validatedResult, validationLog }

 *

 * @param {Array} resultArr - Array de itens { dispositivo, explicacao, ... }

 * @param {Array} segmentedArr - Array de itens segmentados (com _resolvedPenalty, _segType)

 * @param {Object} cls - { ramo, tem_pena }

 */

function validateFinalOutput(resultArr, segmentedArr, cls = {}) {

  const validationLog = [];

  const ramo = cls.ramo || null;



  const validatedResult = resultArr.map((item, idx) => {

    // Busca metadados da segmentação correspondente

    const seg = idx < (segmentedArr || []).length ? segmentedArr[idx] : null;

    const deterministicPenalty = seg?._resolvedPenalty || null;

    const segType = seg?._segType || null;



    const { item: validItem, issues } = validateFinalOutputItem(item, {

      deterministicPenalty,

      ramo,

      segType,

    });



    if (issues.length > 0) {

      validationLog.push(`[val] item ${idx + 1}: ${issues.join(" | ")}`);

    }



    return validItem;

  });



  return { validatedResult, validationLog };

}





// ══════════════════════════════════════════════════════════════════════════════

//  DEBUG / TESTES

// ══════════════════════════════════════════════════════════════════════════════



function debugOutputValidator() {

  const details = [];

  let passed = true;



  const check = (desc, actual, expected) => {

    const ok = actual === expected;

    if (!ok) passed = false;

    details.push(`${ok ? "✅" : "❌"} ${desc}: ${JSON.stringify(actual)} (esperado: ${JSON.stringify(expected)})`);

  };

  const checkTrue = (desc, val) => {

    if (!val) passed = false;

    details.push(`${val ? "✅" : "❌"} ${desc}`);

  };

  const checkFalse = (desc, val) => {

    if (val) passed = false;

    details.push(`${!val ? "✅" : "❌"} ${desc}`);

  };



  // ── Teste 1: extractEnumeratedMarkers ────────────────────────────────────

  details.push("── Teste 1: extractEnumeratedMarkers ──");

  const disp293s1 = "**Art. 293** [...] **§ 1º** Incorre na mesma pena quem: **I** – usa, guarda; **II** – importa, exporta; **III** – ...: **a)** em que tenha sido aplicado; **b)** sem selo oficial.";

  const markers = extractEnumeratedMarkers(disp293s1);

  check("§1 detectado", markers.paragraphs.includes("§1"), true);

  check("incisos I, II, III", markers.incisos.join(","), "I,II,III");

  check("alíneas a, b", markers.alineas.join(","), "a,b");



  // ── Teste 2: detectInventedReferences ───────────────────────────────────

  details.push("");

  details.push("── Teste 2: detectInventedReferences ──");

  const { hasInvented: inv1 } = detectInventedReferences(

    disp293s1,

    "O inciso IV também prevê hipótese adicional."

  );

  checkTrue("inciso IV inventado detectado", inv1);



  const { hasInvented: inv2 } = detectInventedReferences(

    disp293s1,

    "O inciso I trata de uso e guarda, o inciso II de importação."

  );

  checkFalse("incisos I e II existentes não são inventados", inv2);



  const { hasInvented: inv3 } = detectInventedReferences(

    disp293s1,

    "A alínea c prevê outra situação."

  );

  checkTrue("alínea c inventada detectada", inv3);



  // ── Teste 3: validateJurisprudenciaField ─────────────────────────────────

  details.push("");

  details.push("── Teste 3: validateJurisprudenciaField ──");

  check(

    "Súmula válida passada",

    validateJurisprudenciaField("Súmula 711 do STF: A lei penal mais grave aplica-se ao crime continuado, se a sua vigência é anterior à cessação da continuidade.", "") !== null,

    true

  );

  check(

    "Texto genérico sem tribunal rejeitado",

    validateJurisprudenciaField("É muito importante respeitar o princípio da legalidade em todos os casos.", ""),

    null

  );

  check("null passado retorna null", validateJurisprudenciaField(null, ""), null);

  check("string curta rejeitada", validateJurisprudenciaField("STF", ""), null);



  // ── Teste 4: detectGenericBoilerplate ───────────────────────────────────

  details.push("");

  details.push("── Teste 4: detectGenericBoilerplate ──");

  const bpResult = detectGenericBoilerplate(

    "A ação penal pública incondicionada é cabível. Admite tentativa. O crime impossível é relevante.",

    "Art. 155. Subtrair..."

  );

  checkTrue("boilerplate detectado: acao_penal_incondicionada", bpResult.includes("acao_penal_incondicionada"));

  checkTrue("boilerplate detectado: tentativa",               bpResult.includes("tentativa"));

  checkTrue("boilerplate detectado: crime_impossivel",        bpResult.includes("crime_impossivel"));



  const bpNone = detectGenericBoilerplate("Dispositivo que prevê aumento de pena.", "Art. X. Pena aumentada de 1/3, sendo possível aumento.");

  checkFalse("causa_aumento não é boilerplate se dispositivo menciona", bpNone.includes("causa_aumento"));



  // ── Teste 5: validateDomainAnchoring ────────────────────────────────────

  details.push("");

  details.push("── Teste 5: validateDomainAnchoring ──");

  const { anchored: a1 } = validateDomainAnchoring(

    "Art. 293. Falsificar, fabricando-os ou alterando-os: I – selo destinado a controle tributário, papel selado.",

    "O dispositivo trata da falsificação de selos destinados ao controle tributário e papel selado."

  );

  checkTrue("explicação ancorada no domínio (falsificação/selos)", a1);



  const { anchored: a2 } = validateDomainAnchoring(

    "Art. 293. Falsificar selos destinados a controle tributário.",

    "O princípio da legalidade é fundamental para o sistema jurídico como um todo."

  );

  checkFalse("explicação genérica sem ancoragem detectada", a2);



  // ── Teste 6: validateFinalOutputItem ────────────────────────────────────

  details.push("");

  details.push("── Teste 6: validateFinalOutputItem ──");



  // Pena determinística deve sobrescrever IA

  const { item: fixed1, issues: iss1 } = validateFinalOutputItem(

    {

      dispositivo: "**Art. 293** [...] **§ 1º** Incorre na mesma pena quem...",

      explicacao: "O parágrafo primeiro trata de quem usa ou guarda os papéis falsificados...",

      exemplos: ["Caio usou um selo falsificado..."],

      jurisprudencia: null,

      pena: "detenção, de 1 a 3 anos",  // IA errou

      fundamentacao: "Art. 293, §1º, CP",

    },

    { deterministicPenalty: "reclusão, de dois a oito anos, e multa", ramo: "penal" }

  );

  check("pena determinística sobrescreve IA", fixed1.pena, "reclusão, de dois a oito anos, e multa");

  checkTrue("issue de pena logada", iss1.some(i => i.includes("pena:")));



  // Ramo não-penal: remove pena

  const { item: fixed2 } = validateFinalOutputItem(

    {

      dispositivo: "Art. 37. A administração pública obedecerá aos princípios de legalidade...",

      explicacao: "O dispositivo estabelece os princípios da administração pública.",

      exemplos: [],

      jurisprudencia: "Súmula 633 do STJ: A Lei 9.784/1999 se aplica subsidiariamente.",

      pena: "reclusão, de 2 a 4 anos",

      fundamentacao: "Art. 37, CF/88",

    },

    { ramo: "constitucional" }

  );

  check("ramo não-penal: pena removida", fixed2.pena, null);



  // Jurisprudência ruim removida

  const { item: fixed3 } = validateFinalOutputItem(

    {

      dispositivo: "**§ 5º** Equipara-se a atividade comercial...",

      explicacao: "O § 5º define o que se equipara a atividade comercial.",

      exemplos: [],

      jurisprudencia: "Texto livre sem tribunal ou súmula específica.",

      pena: null,

      fundamentacao: "",

    },

    { segType: "interpretive_rule", ramo: "penal" }

  );

  check("jurisprudência sem qualidade removida", fixed3.jurisprudencia, null);



  // Tipo não-autônomo não deve ter pena

  const { item: fixed4 } = validateFinalOutputItem(

    {

      dispositivo: "**§ 5º** Equipara-se a atividade comercial...",

      explicacao: "Regra interpretativa.",

      exemplos: [],

      jurisprudencia: null,

      pena: "reclusão, de 2 a 8 anos",

      fundamentacao: "",

    },

    { segType: "interpretive_rule", ramo: "penal" }

  );

  check("interpretive_rule não tem pena", fixed4.pena, null);



  return { passed, details };

}





// ══════════════════════════════════════════════════════════════════════════════

//  EXPORTS

// ══════════════════════════════════════════════════════════════════════════════



export {

  // Pipeline principal

  validateFinalOutput,

  // Helpers unitários

  validateFinalOutputItem,

  extractEnumeratedMarkers,

  detectInventedReferences,

  validateJurisprudenciaField,

  detectGenericBoilerplate,

  validateDomainAnchoring,

  extractDomainTerms,

  // Debug

  debugOutputValidator,

};

