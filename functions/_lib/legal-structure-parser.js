// legal-structure-parser.js - file purpose: .js code
// functions/_lib/legal-structure-parser.js
// Parser estrutural primário — separa texto legal bruto em blocos mínimos
// ANTES de qualquer chamada de IA. Independente de ramo do direito.

// ══════════════════════════════════════════════════════════════════════════════
//  NORMALIZAÇÃO
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Normaliza formatação do texto legal: whitespace, encoding, dashes.
 */
function normalizeLegalFormatting(text) {
  let t = text || "";
  t = t.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  // Normaliza dashes tipográficos inconsistentes
  // (mantém en-dash e em-dash como estão; apenas garante consistência de espaços)
  // Normaliza espaços (preserva newlines)
  t = t.replace(/[^\S\n]+/g, " ");
  // Remove linhas em branco excessivas (máx 1)
  t = t.replace(/\n{3,}/g, "\n\n");
  return t.trim();
}


// ══════════════════════════════════════════════════════════════════════════════
//  DETECÇÃO DE MARCADORES ESTRUTURAIS
// ══════════════════════════════════════════════════════════════════════════════

// Prefixos que indicam contexto de REFERÊNCIA (o marcador seguinte NÃO é bloco novo)
const REFERENCE_PREFIX = /(?:d[oa]s?\s+|n[oa]s?\s+|pel[oa]s?\s+|a[oa]s?\s+|seu\s+|sua\s+|ao?\s+|este\s+|dest[ea]\s+|aquel[ea]\s+|referid[oa]\s+|previst[oa]s?\s+n[oa]\s+|dispost[oa]\s+n[oa]\s+|(?:se\s+)?refere[m]?\s+(?:[oa]\s+)?|trat[ao]\s+(?:[oa]\s+)?)$/i;

/**
 * Verifica se a posição é início de bloco estrutural (não referência).
 */
function isBlockStartContext(text, position) {
  if (position === 0) return true;
  const preceding = text.slice(Math.max(0, position - 50), position);
  // Após newline → bloco novo (alta confiança)
  if (/\n\s*$/.test(preceding)) return true;
  // Após ponto/dois-pontos/ponto-e-vírgula → provável bloco novo
  // mas verifica se há prefixo de referência
  if (/[.;:]\s*$/.test(preceding)) return !REFERENCE_PREFIX.test(preceding);
  // Mid-text → bloco novo só se NÃO houver prefixo de referência
  return !REFERENCE_PREFIX.test(preceding);
}

/**
 * Detecta todos os pontos de divisão estrutural no texto.
 * Retorna array de { position, type, marker } ordenado por posição.
 */
function detectStructuralSplitPoints(text) {
  const points = [];

  const patterns = [
    { type: "article",         re: /\*{0,2}Art\.?\s*\d+[A-Z]?(?:-[A-Z])?\s*[.°ºo]?\s*\*{0,2}/gi },
    { type: "paragraph",       re: /\*{0,2}§\s*\d+[°ºo]?\s*\.?\s*\*{0,2}/gi },
    { type: "paragraph_unico", re: /\*{0,2}Parágrafo\s+[úu]nico\.?\s*\*{0,2}/gi },
    { type: "penalty",         re: /\*{0,2}(?:Pena|Penas)\s*[–—-]\s*\*{0,2}/gi },
  ];

  for (const { type, re } of patterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      if (isBlockStartContext(text, m.index)) {
        points.push({
          position: m.index,
          type,
          marker: m[0].replace(/\*/g, "").trim(),
        });
      }
    }
  }

  // Ordena e deduplica
  points.sort((a, b) => a.position - b.position);
  const deduped = [];
  for (const p of points) {
    if (deduped.length === 0 || p.position !== deduped[deduped.length - 1].position) {
      deduped.push(p);
    }
  }
  return deduped;
}

/**
 * Detecta marcadores hierárquicos menores (incisos, alíneas) para metadata.
 * NÃO gera divisão — apenas para enriquecer blocos.
 */
function detectMinorMarkers(text) {
  const clean = text.replace(/\*\*/g, "");
  const markers = [];
  // Incisos romanos: I –, II –, III –, etc.
  const reInciso = /\b([IVXLCDM]+)\s*[–—-]/g;
  let m;
  while ((m = reInciso.exec(clean)) !== null) {
    markers.push({ type: "inciso", marker: m[1], position: m.index });
  }
  // Alíneas: a), b), c)
  const reAlinea = /\b([a-z])\)/g;
  while ((m = reAlinea.exec(clean)) !== null) {
    markers.push({ type: "alinea", marker: m[1] + ")", position: m.index });
  }
  return markers;
}


// ══════════════════════════════════════════════════════════════════════════════
//  DIVISÃO ESTRUTURAL
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Divide texto legal bruto em blocos estruturais mínimos.
 * Divide em: Art. / § / Parágrafo único / Pena –
 * NÃO divide em incisos ou alíneas (ficam com o bloco-pai).
 *
 * Retorna: [{ type, text, marker, index, minorMarkers }]
 */
function splitLegalTextIntoStructuralBlocks(rawText) {
  const normalized = normalizeLegalFormatting(rawText);
  if (!normalized) return [];

  const splitPoints = detectStructuralSplitPoints(normalized);

  if (splitPoints.length === 0) {
    return [{
      type: "unknown",
      text: normalized,
      marker: null,
      index: 0,
      minorMarkers: detectMinorMarkers(normalized),
    }];
  }

  const blocks = [];

  // Texto antes do primeiro marcador (preâmbulo/epígrafe)
  if (splitPoints[0].position > 0) {
    const before = normalized.slice(0, splitPoints[0].position).trim();
    if (before) {
      blocks.push({
        type: "preamble",
        text: before,
        marker: null,
        index: blocks.length,
        minorMarkers: detectMinorMarkers(before),
      });
    }
  }

  // Divide nos marcadores
  for (let i = 0; i < splitPoints.length; i++) {
    const start = splitPoints[i].position;
    const end = i + 1 < splitPoints.length ? splitPoints[i + 1].position : normalized.length;
    const text = normalized.slice(start, end).trim();
    if (text) {
      blocks.push({
        type: splitPoints[i].type,
        text,
        marker: splitPoints[i].marker,
        index: blocks.length,
        minorMarkers: detectMinorMarkers(text),
      });
    }
  }

  return blocks;
}


// ══════════════════════════════════════════════════════════════════════════════
//  ANTI-MONOLITO — pós-processamento da saída do Qwen
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Garante que nenhum item do Qwen contenha múltiplos blocos estruturais.
 * Se um item é monolítico (contém Art + §§ + Pena), divide em sub-blocos.
 * Retorna novo array com itens granulares.
 */
function ensureBlocksNotMonolithic(qwenArr) {
  const result = [];

  for (const item of qwenArr) {
    const dispositivo = item.dispositivo || "";
    const blocks = splitLegalTextIntoStructuralBlocks(dispositivo);

    if (blocks.length <= 1) {
      result.push(item);
      continue;
    }

    // Item contém múltiplos blocos → dividir
    for (let i = 0; i < blocks.length; i++) {
      result.push({
        dispositivo: blocks[i].text,
        // Exemplos ficam com o primeiro sub-bloco; demais começam sem
        exemplos: i === 0 ? (Array.isArray(item.exemplos) ? item.exemplos : []) : [],
        fundamentacao: i === 0 ? (item.fundamentacao || "") : "",
      });
    }
  }

  return result;
}


// ══════════════════════════════════════════════════════════════════════════════
//  PRÉ-FORMATAÇÃO PARA PROMPT
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Formata blocos estruturais com separadores visuais para o prompt do LLM.
 * Ajuda o modelo a enxergar a estrutura esperada sem mudar o texto legal.
 */
function preformatBlocksForPrompt(blocks) {
  if (blocks.length <= 1) {
    return blocks[0]?.text || "";
  }
  return blocks
    .map((b, i) => `--- BLOCO ${i + 1} de ${blocks.length} ---\n${b.text}`)
    .join("\n\n");
}

/**
 * Retorna dica textual para o prompt do LLM sobre a quantidade de blocos.
 */
function buildStructureHint(blocks) {
  if (blocks.length <= 1) return "";
  const types = blocks.map(b => b.marker || b.type).join(", ");
  return `\nATENÇÃO: O texto abaixo foi pré-segmentado em ${blocks.length} unidades estruturais (${types}). Gere EXATAMENTE um objeto JSON para cada unidade. NÃO junte múltiplos parágrafos ou artigos em um único objeto.\n`;
}


// ══════════════════════════════════════════════════════════════════════════════
//  CONSTRUÇÃO DE UNIDADES ESTRUTURAIS
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Converte blocos estruturais em unidades com metadados enriquecidos.
 */
function buildRawStructuralUnits(blocks) {
  return blocks.map((block, idx) => ({
    id: `struct-${idx + 1}`,
    type: block.type,
    text: block.text,
    marker: block.marker,
    hasIncisos: block.minorMarkers.some(m => m.type === "inciso"),
    hasAlineas: block.minorMarkers.some(m => m.type === "alinea"),
    incisoCount: block.minorMarkers.filter(m => m.type === "inciso").length,
    alineaCount: block.minorMarkers.filter(m => m.type === "alinea").length,
  }));
}


// ══════════════════════════════════════════════════════════════════════════════
//  DEBUG / TESTES
// ══════════════════════════════════════════════════════════════════════════════

function debugStructuralParser() {
  const details = [];
  let passed = true;

  const check = (desc, actual, expected) => {
    const ok = actual === expected;
    if (!ok) passed = false;
    details.push(`${ok ? "✅" : "❌"} ${desc}: ${actual} (esperado: ${expected})`);
  };

  // ── Teste 1: Art. 293 CP (caput + penas + parágrafos) ──
  details.push("── Teste 1: Art. 293 CP ──");
  const art293 = `Art. 293. Falsificar, fabricando-os ou alterando-os: I – selo destinado a controle tributário, papel selado ou qualquer papel de emissão legal destinado à arrecadação de tributo; II – papel de crédito público que não seja moeda de curso legal; III – vale postal; IV – cautela de penhor, caderneta de depósito de caixa econômica ou de outro estabelecimento mantido por entidade de direito público; V – talão, recibo, guia, alvará ou qualquer outro documento relativo a arrecadação de rendas públicas ou a depósito ou caução por que o poder público seja responsável; VI – bilhete, passe ou conhecimento de empresa de transporte administrada pela União, por Estado ou por Município: Pena – reclusão, de dois a oito anos, e multa. § 1º Incorre na mesma pena quem: I – usa, guarda, possui ou detém qualquer dos papéis falsificados a que se refere este artigo; II – importa, exporta, adquire, vende, troca, cede, empresta, guarda, fornece ou restitui à circulação selo falsificado destinado a controle tributário; III – importa, exporta, adquire, vende, expõe à venda, mantém em depósito, guarda, troca, cede, empresta, fornece, porta ou, de qualquer forma, utiliza em proveito próprio ou alheio, no exercício de atividade comercial ou industrial, produto ou mercadoria: a) em que tenha sido aplicado selo que se destine a controle tributário, falsificado; b) sem selo oficial, nos casos em que a legislação tributária determina a obrigatoriedade de sua aplicação. § 2º Suprimir, em qualquer desses papéis, quando legítimos, com o fim de torná-los novamente utilizáveis, carimbo ou sinal indicativo de sua inutilização: Pena – reclusão, de um a quatro anos, e multa. § 3º Incorre na mesma pena quem usa, depois de alterado, qualquer dos papéis a que se refere o parágrafo anterior. § 4º Quem usa ou restitui à circulação, embora recibo de boa-fé, qualquer dos papéis falsificados ou alterados, a que se referem este artigo e o seu § 2º, depois de conhecer a falsidade ou alteração, incorre na pena de detenção, de seis meses a dois anos, ou multa. § 5º Equipara-se a atividade comercial, para os fins do inciso III do § 1º, qualquer forma de comércio irregular ou clandestino, inclusive o exercido em vias, praças ou outros logradouros públicos e em residências.`;

  const blocks293 = splitLegalTextIntoStructuralBlocks(art293);
  check("Art. 293 total de blocos", blocks293.length, 8);
  if (blocks293.length >= 1) check("Bloco 1 tipo", blocks293[0].type, "article");
  if (blocks293.length >= 2) check("Bloco 2 tipo", blocks293[1].type, "penalty");
  if (blocks293.length >= 3) check("Bloco 3 tipo", blocks293[2].type, "paragraph");
  if (blocks293.length >= 4) check("Bloco 4 tipo", blocks293[3].type, "paragraph");
  if (blocks293.length >= 5) check("Bloco 5 tipo", blocks293[4].type, "penalty");
  if (blocks293.length >= 6) check("Bloco 6 tipo", blocks293[5].type, "paragraph");
  if (blocks293.length >= 7) check("Bloco 7 tipo", blocks293[6].type, "paragraph");
  if (blocks293.length >= 8) check("Bloco 8 tipo", blocks293[7].type, "paragraph");
  // § referenciados no texto NÃO devem gerar split extra
  check("§ 2º referenciado no §4 não gera split extra", blocks293.length, 8);

  // ── Teste 2: Artigo com Parágrafo único ──
  details.push("");
  details.push("── Teste 2: Artigo com Parágrafo único ──");
  const artParUnico = `Art. 10. É vedada a comercialização de produtos sem registro. Parágrafo único. O disposto neste artigo não se aplica aos produtos artesanais.`;
  const blocksParUnico = splitLegalTextIntoStructuralBlocks(artParUnico);
  check("ParUnico total de blocos", blocksParUnico.length, 2);
  if (blocksParUnico.length >= 1) check("ParUnico bloco 1", blocksParUnico[0].type, "article");
  if (blocksParUnico.length >= 2) check("ParUnico bloco 2", blocksParUnico[1].type, "paragraph_unico");

  // ── Teste 3: Artigo com incisos (sem §) — deve ficar 1 bloco ──
  details.push("");
  details.push("── Teste 3: Artigo com incisos (sem §) ──");
  const artIncisos = `Art. 5º Todos são iguais perante a lei, sem distinção de qualquer natureza, garantindo-se aos brasileiros e aos estrangeiros residentes no País a inviolabilidade do direito à vida, à liberdade, à igualdade, à segurança e à propriedade, nos termos seguintes: I – homens e mulheres são iguais em direitos e obrigações, nos termos desta Constituição; II – ninguém será obrigado a fazer ou deixar de fazer alguma coisa senão em virtude de lei; III – ninguém será submetido a tortura nem a tratamento desumano ou degradante;`;
  const blocksIncisos = splitLegalTextIntoStructuralBlocks(artIncisos);
  check("Art com incisos total", blocksIncisos.length, 1);
  if (blocksIncisos.length >= 1) check("Incisos ficam com caput", blocksIncisos[0].type, "article");

  // ── Teste 4: Artigo com alíneas ──
  details.push("");
  details.push("── Teste 4: Artigo com alíneas ──");
  const artAlineas = `Art. 12. São brasileiros: I – natos: a) os nascidos na República Federativa do Brasil, ainda que de pais estrangeiros, desde que estes não estejam a serviço de seu país; b) os nascidos no estrangeiro, de pai brasileiro ou mãe brasileira, desde que qualquer deles esteja a serviço da República Federativa do Brasil; § 1º Aos portugueses com residência permanente no País, se houver reciprocidade em favor de brasileiros, serão atribuídos os direitos inerentes ao brasileiro.`;
  const blocksAlineas = splitLegalTextIntoStructuralBlocks(artAlineas);
  check("Art com alíneas total", blocksAlineas.length, 2);
  if (blocksAlineas.length >= 1) check("Alíneas ficam com caput", blocksAlineas[0].type, "article");
  if (blocksAlineas.length >= 2) check("§ separado", blocksAlineas[1].type, "paragraph");

  // ── Teste 5: Pena em linha separada (com newline) ──
  details.push("");
  details.push("── Teste 5: Pena com newline ──");
  const artPenaNewline = "Art. 155. Subtrair, para si ou para outrem, coisa alheia móvel:\nPena – reclusão, de um a quatro anos, e multa.\n§ 1º A pena aumenta-se de um terço, se o crime é praticado durante o repouso noturno.";
  const blocksPenaNewline = splitLegalTextIntoStructuralBlocks(artPenaNewline);
  check("Pena newline total", blocksPenaNewline.length, 3);

  // ── Teste 6: Anti-monolito Qwen ──
  details.push("");
  details.push("── Teste 6: Anti-monolito Qwen ──");
  const monolithicQwen = [{
    dispositivo: art293,
    exemplos: ["Ex1", "Ex2"],
    fundamentacao: "Art. 293, CP",
  }];
  const fixed = ensureBlocksNotMonolithic(monolithicQwen);
  check("Anti-monolito: 1 item vira N", fixed.length, 8);
  check("Primeiro sub-bloco mantém exemplos", fixed[0]?.exemplos?.length, 2);
  check("Demais sub-blocos sem exemplos", fixed[1]?.exemplos?.length, 0);

  // ── Teste 7: Qwen já segmentado corretamente → não altera ──
  details.push("");
  details.push("── Teste 7: Qwen já segmentado ──");
  const goodQwen = [
    { dispositivo: "Art. 155. Subtrair...", exemplos: ["Ex"], fundamentacao: "" },
    { dispositivo: "Pena – reclusão...", exemplos: [], fundamentacao: "" },
  ];
  const notChanged = ensureBlocksNotMonolithic(goodQwen);
  check("Qwen correto: mantém 2 itens", notChanged.length, 2);

  return { passed, details };
}


// ══════════════════════════════════════════════════════════════════════════════
//  EXPORTS
// ══════════════════════════════════════════════════════════════════════════════

export {
  normalizeLegalFormatting,
  detectStructuralSplitPoints,
  detectMinorMarkers,
  splitLegalTextIntoStructuralBlocks,
  ensureBlocksNotMonolithic,
  preformatBlocksForPrompt,
  buildStructureHint,
  buildRawStructuralUnits,
  debugStructuralParser,
};
