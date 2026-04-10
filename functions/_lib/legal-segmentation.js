// legal-segmentation.js - file purpose: .js code
// functions/_lib/legal-segmentation.js
// Camada de classificação estrutural jurídica — transforma dispositivos brutos
// em unidades semânticas tipadas antes da geração de explicação.

// ══════════════════════════════════════════════════════════════════════════════
//  REGEX PATTERNS — padrões recorrentes em textos legais brasileiros
// ══════════════════════════════════════════════════════════════════════════════

// Marcadores de pena isolada (bloco que contém apenas pena)
const RE_PENA_ISOLADA = /^\s*(?:\*\*)?(?:Pena|Penas)\s*[–—-]\s*/i;

// Fórmulas de remissão de pena ("incorre na mesma pena", "nas mesmas penas")
const RE_MESMA_PENA = /(?:incorre?m?\s+n[ao]s?\s+mesma?s?\s+pena|nas?\s+mesmas?\s+penas?\s+incorre|aplica(?:-se|m-se)\s+(?:a\s+)?mesma\s+pena|sujeito\s+[àa]\s+mesma\s+pena)/i;

// Fórmulas interpretativas / equiparação
const RE_EQUIPARA = /(?:equipara(?:-se|m-se)\s+a|(?:é|são)\s+equiparad[oa]s?\s+a)/i;
const RE_CONSIDERA = /(?:considera(?:-se|m-se)|(?:é|são)\s+considerad[oa]s?\s+como?)/i;
const RE_PARA_FINS = /para\s+(?:os\s+)?(?:fins|efeitos?)\s+(?:d(?:o|a|e(?:ste|sta|ss[ea]))|previst)/i;

// Fórmulas de referência/remissão a outro dispositivo
const RE_REFERENCIA = /(?:a\s+que\s+se\s+refere|d[oa]\s+par[áa]grafo\s+anterior|nos?\s+casos?\s+d[oa]|(?:d[oa]|previst[oa]s?\s+n[oa])\s+(?:inciso|al[íi]nea|par[áa]grafo|caput)|de\s+que\s+trata\s+(?:o|a|este|esta))/i;

// Fórmulas de extensão/aplicação de regra
const RE_APLICA_DISPOSTO = /aplica(?:-se|m-se)\s+o\s+dispost/i;

// Extrai marcador hierárquico (Art., §, inciso, alínea)
const RE_MARCADOR = /\*{0,2}(Art\.?\s*\d+[A-Z]?(?:-[A-Z])?\b|§\s*\d+[ºo°]?|Parágrafo\s+[úu]nico|[IVXLCDM]+\s*[-–—]|[a-z]\))/i;

// Detecta verbo nuclear de conduta penal típica
const RE_VERBO_NUCLEAR = /(?:^|\s)(?:falsificar|fabricar|alterar|adulterar|suprimir|destruir|subtrair|matar|lesionar|ameaçar|constranger|induzir|instigar|auxiliar|receptar|apropriar|desviar|exigir|solicitar|receber|aceitar|obter|usar|utilizar|empregar|portar|possuir|guardar|transportar|importar|exportar|vender|comprar|fornecer|ceder|colocar\s+em\s+circulação|introduzir|praticar|exercer|promover|constituir|organizar|financiar|integrar|associar-se|formar|explorar|expor|abandonar|reter|omitir|prestar|violar|corromper|oferecer|dar|entregar|prestar|impedir|embaraçar|dificultar|frustrar|fraudar|sonegar|inserir|fazer\s+inserir|atestar|opor-se|resistir)\b/i;

// Detecta se o bloco contém cominação de pena (reclusão, detenção, multa)
const RE_CONTEM_PENA = /(?:reclusão|detenção|multa|pena\s+de|penas?\s+(?:de|prevista))/i;

// Extrai texto de pena expressa — padrões: "Pena – ...", "pena de reclusão, ...",
// "incorre na pena de detenção, de X a Y anos, (e|ou) multa"
const RE_PENA_EXPRESSA_BLOCO = /(?:Pena|Penas)\s*[–—-]\s*([^.]+(?:\.[^.]*(?:multa|anos|meses))?)/i;
const RE_PENA_INLINE = /(?:incorre|incorrer[áa]?)\s+(?:na|em)\s+pena\s+de\s+([^.]+(?:\.[^.]*(?:multa|anos|meses))?)/i;
const RE_PENA_COMINADA = /(?:reclusão|detenção),\s+de\s+[^,.]+(?:a\s+[^,.]+)?(?:,\s*(?:e|ou)\s+multa)?/i;


// ══════════════════════════════════════════════════════════════════════════════
//  EXTRAÇÃO DE LABEL
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Extrai o label hierárquico do campo "dispositivo" (ex: "Art. 293 §5º").
 * Retorna string normalizada ou "item-N" como fallback.
 */
function extractLabel(dispositivo, index) {
  if (!dispositivo) return `item-${index + 1}`;

  const clean = dispositivo.replace(/\*\*/g, "").trim();

  // Para extrair o label, usar apenas o PREFIXO hierárquico do dispositivo,
  // não o corpo inteiro. O Qwen usa "Art. X [...] § Y [...] III –" como prefixo.
  // Precisamos pegar antes do primeiro texto descritivo.
  // Estratégia: pegar tudo antes do primeiro verbo/substantivo longo (>= 3 chars minúsculas seguidas)
  // ou antes do primeiro [...] se houver apenas Art.
  const headerMatch = clean.match(/^((?:Art\.?\s*\d+[A-Z]?(?:-[A-Z])?[.:]?\s*(?:\[\.\.\.]\s*)?(?:§\s*\d+[ºo°]?\s*(?:\[\.\.\.]\s*)?)?(?:Parágrafo\s+[úu]nico\.?\s*(?:\[\.\.\.]\s*)?)?(?:[IVXLCDM]+\s*[-–—]\s*(?:\[\.\.\.]\s*)?)?(?:[a-z]\)\s*)?))/);
  const header = headerMatch ? headerMatch[1].trim() : clean.slice(0, 80);

  // Tenta extrair Art. + complementos (§, inciso, alínea)
  const artMatch = header.match(/Art\.?\s*(\d+[A-Z]?(?:-[A-Z])?)\b/i);
  const artNum = artMatch ? artMatch[1] : null;

  // Tenta extrair § ou Parágrafo único (do header apenas)
  const parMatch = header.match(/§\s*(\d+)[ºo°]?/i);
  const parUnico = /Parágrafo\s+[úu]nico/i.test(header);

  // Tenta extrair inciso romano — apenas se aparece no header antes do texto descritivo
  // Caput com incisos no CORPO não deve pegar o inciso como label principal
  const hasParOrCaputOnly = !parMatch && !parUnico;
  let incisoMatch = null;
  if (!hasParOrCaputOnly) {
    // Se tem §, o inciso a seguir no header pode ser parte do label
    incisoMatch = header.match(/\b([IVXLCDM]+)\s*[-–—]/);
  }

  // Tenta extrair alínea (somente se há inciso ou § antes)
  let alineaMatch = null;
  if (incisoMatch || parMatch) {
    alineaMatch = header.match(/\b([a-z])\)/);
  }

  let label = "";
  if (artNum) label = `Art. ${artNum}`;

  if (parUnico) {
    label += " Parágrafo único";
  } else if (parMatch) {
    label += ` §${parMatch[1]}º`;
  }

  if (incisoMatch) label += ` ${incisoMatch[1]}`;
  if (alineaMatch) label += ` ${alineaMatch[1]})`;

  // Se só temos Art. sem nenhum qualificador, é o caput
  if (artNum && !parMatch && !parUnico && !incisoMatch && !alineaMatch) {
    label += " caput";
  }

  return label.trim() || `item-${index + 1}`;
}


// ══════════════════════════════════════════════════════════════════════════════
//  CLASSIFICAÇÃO SEMÂNTICA DE BLOCO JURÍDICO
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Classifica um bloco legal em uma das categorias semânticas.
 * Recebe o texto do campo "dispositivo" (transcrição literal).
 *
 * Retorna: { type, references, penaltyRef }
 * - type: uma das categorias definidas
 * - references: array de labels referenciados (ex: ["Art. 293 §1º III"])
 * - penaltyRef: label do item cuja pena é remissiva, ou null
 */
function classifyLegalBlock(dispositivo) {
  const text = (dispositivo || "").replace(/\*\*/g, "").trim();
  const textLower = text.toLowerCase();

  const result = {
    type: "autonomous_offense",
    references: [],
    penaltyRef: null,
  };

  // 1. Pena isolada — "Pena — reclusão, de 2 a 6 anos..."
  if (RE_PENA_ISOLADA.test(text)) {
    result.type = "penalty_only";
    return result;
  }

  // 2. "Incorre na mesma pena quem..." — conduta autônoma com pena por remissão
  if (RE_MESMA_PENA.test(textLower)) {
    // Tem verbo nuclear próprio? Se sim, é conduta autônoma com pena remissiva
    if (RE_VERBO_NUCLEAR.test(textLower) || hasAutonomousConduct(textLower)) {
      result.type = "autonomous_offense_same_penalty";
      result.penaltyRef = "anterior"; // será resolvido em resolveBlockRelations
      return result;
    }
    // Sem verbo nuclear: mero complemento com remissão
    result.type = "non_autonomous_complement";
    result.penaltyRef = "anterior";
    return result;
  }

  // 3. Regras interpretativas — "Equipara-se a...", "Considera-se..."
  if (RE_EQUIPARA.test(textLower)) {
    result.type = "interpretive_rule";
    result.references = extractReferences(text);
    return result;
  }

  if (RE_CONSIDERA.test(textLower)) {
    result.type = "interpretive_rule";
    result.references = extractReferences(text);
    return result;
  }

  // 4. "Para os fins do inciso..." / "Para os efeitos deste artigo..."
  if (RE_PARA_FINS.test(textLower)) {
    result.type = "interpretive_rule";
    result.references = extractReferences(text);
    return result;
  }

  // 5. "Aplica-se o disposto..." — extensão ou complemento remissivo
  if (RE_APLICA_DISPOSTO.test(textLower)) {
    result.type = hasAutonomousConduct(textLower) ? "extension_rule" : "reference_rule";
    result.references = extractReferences(text);
    return result;
  }

  // 6. Referência explícita sem conduta autônoma
  if (RE_REFERENCIA.test(textLower) && !RE_VERBO_NUCLEAR.test(textLower) && !RE_CONTEM_PENA.test(textLower)) {
    result.type = "reference_rule";
    result.references = extractReferences(text);
    return result;
  }

  // 7. Conduta autônoma — tem verbo nuclear e/ou pena própria
  if (RE_VERBO_NUCLEAR.test(textLower) || hasAutonomousConduct(textLower)) {
    if (RE_CONTEM_PENA.test(textLower)) {
      result.type = "autonomous_offense";
    } else {
      // Verbo nuclear sem pena própria — provavelmente a pena vem em bloco separado
      result.type = "autonomous_offense";
    }
    return result;
  }

  // 8. Contém pena sem conduta — provavelmente penalty_only
  if (RE_CONTEM_PENA.test(textLower) && !RE_VERBO_NUCLEAR.test(textLower)) {
    result.type = "penalty_only";
    return result;
  }

  // 9. Default: na dúvida, trata como complemento (evita item autônomo errado)
  // Mas se for um caput ou tiver certa extensão, mantém como autônomo
  if (isCaput(text)) {
    result.type = "autonomous_offense";
    return result;
  }

  // Blocos curtos sem conduta, pena ou marcador forte → complemento
  result.type = "non_autonomous_complement";
  return result;
}

/**
 * Heurística auxiliar: verifica se o texto indica conduta autônoma
 * mesmo sem verbo nuclear típico (ex: "quem ... X" como fórmula penal).
 */
function hasAutonomousConduct(textLower) {
  // Padrão "quem [verbo]" ou "quem:" (com lista de condutas) é fórmula típica de tipo penal
  const hasQuem = /\bquem\s+\w+|\bquem\s*:/i.test(textLower);
  const isInterpretive = /equipara|considera|para\s+os\s+fins/i.test(textLower);
  return hasQuem && !isInterpretive;
}

/**
 * Verifica se o dispositivo é o caput do artigo.
 */
function isCaput(text) {
  const clean = text.replace(/\*\*/g, "").trim();
  const hasArt = /^Art\.?\s*\d+/i.test(clean);
  const hasPar = /§\s*\d+|Parágrafo\s+[úu]nico/i.test(clean);
  return hasArt && !hasPar;
}


// ══════════════════════════════════════════════════════════════════════════════
//  EXTRAÇÃO DE REFERÊNCIAS
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Extrai referências textuais a outros dispositivos mencionados no bloco.
 * Ex: "para os fins do inciso III do § 1º" → ["§1º III"]
 */
function extractReferences(text) {
  const clean = text.replace(/\*\*/g, "");
  const refs = [];

  // Padrão: "do inciso X do § Y"
  const incisoParMatch = clean.match(/(?:d[oa]s?\s+)?inciso\s+([IVXLCDM]+)\s+d[oa]\s+§\s*(\d+)[ºo°]?/i);
  if (incisoParMatch) {
    refs.push(`§${incisoParMatch[2]}º ${incisoParMatch[1]}`);
  }

  // Padrão: "do § X" sozinho
  const parSoloMatch = clean.match(/d[oa]\s+§\s*(\d+)[ºo°]?/i);
  if (parSoloMatch && !incisoParMatch) {
    refs.push(`§${parSoloMatch[1]}º`);
  }

  // Padrão: "do caput"
  if (/d[oa]\s+caput/i.test(clean)) {
    refs.push("caput");
  }

  // Padrão: "do parágrafo anterior"
  if (/d[oa]\s+par[áa]grafo\s+anterior/i.test(clean)) {
    refs.push("parágrafo anterior");
  }

  // Padrão: "deste artigo" (referência genérica ao artigo inteiro)
  if (/d(?:este|a\s+presente)\s+artigo/i.test(clean) && refs.length === 0) {
    refs.push("caput");
  }

  // Padrão: "do inciso X" sem parágrafo explícito
  const incisoSoloMatch = clean.match(/(?:d[oa]s?\s+)?inciso\s+([IVXLCDM]+)(?!\s+d[oa]\s+§)/i);
  if (incisoSoloMatch && !incisoParMatch) {
    refs.push(incisoSoloMatch[1]);
  }

  return refs;
}


// ══════════════════════════════════════════════════════════════════════════════
//  RESOLUÇÃO DE RELAÇÕES ENTRE BLOCOS
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Recebe array de segmentos classificados e resolve referências relativas
 * (ex: "anterior" → label real do bloco anterior compatível).
 * Também atribui o artigo-base para enriquecer labels parciais.
 */
function resolveBlockRelations(segments) {
  // Identifica o artigo-base (primeiro Art. encontrado)
  let artBase = "";
  for (const seg of segments) {
    const artMatch = seg.label.match(/^Art\.\s*\d+[A-Z]?/i);
    if (artMatch) { artBase = artMatch[0]; break; }
  }

  return segments.map((seg, idx) => {
    const resolved = { ...seg };

    // Qualifica labels que só têm §/inciso sem artigo
    if (artBase && !seg.label.startsWith("Art.") && seg.label !== `item-${idx + 1}`) {
      resolved.label = `${artBase} ${seg.label}`;
    }

    // Resolve "anterior" em penaltyRef
    if (seg.penaltyRef === "anterior") {
      for (let i = idx - 1; i >= 0; i--) {
        if (segments[i].type === "autonomous_offense" || segments[i].type === "autonomous_offense_same_penalty") {
          resolved.penaltyRef = segments[i].label;
          break;
        }
      }
    }

    // Resolve referências relativas
    resolved.references = seg.references.map(ref => {
      if (ref === "parágrafo anterior") {
        for (let i = idx - 1; i >= 0; i--) {
          if (/§/.test(segments[i].label) || /Parágrafo/.test(segments[i].label)) {
            return segments[i].label;
          }
        }
      }
      // Qualifica referências parciais com artigo-base
      if (artBase && !ref.startsWith("Art.")) {
        return `${artBase} ${ref}`;
      }
      return ref;
    });

    return resolved;
  });
}


// ══════════════════════════════════════════════════════════════════════════════
//  CONSTRUÇÃO DE UNIDADES DE SEGMENTO
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Converte o array cru do Qwen (dispositivo/exemplos/fundamentacao) em
 * unidades de segmento com classificação semântica.
 */
function buildSegmentUnits(qwenItems) {
  return qwenItems.map((item, idx) => {
    const label = extractLabel(item.dispositivo, idx);
    const classification = classifyLegalBlock(item.dispositivo);
    const ownPenaltyText = extractPenaltyText(item.dispositivo);

    return {
      id: `seg-${idx + 1}`,
      label,
      type: classification.type,
      text: item.dispositivo || "",
      exemplos: Array.isArray(item.exemplos) ? item.exemplos : [],
      fundamentacao: item.fundamentacao || "",
      ownPenalty: null, // será preenchido por attachPenaltyOnlyBlocks se aplicável
      ownPenaltyText,   // pena extraída diretamente do texto do dispositivo
      penaltyRef: classification.penaltyRef,
      resolvedPenalty: ownPenaltyText, // começa com a pena própria, será resolvido depois
      references: classification.references,
      attachedRules: [],
      _originalIndex: idx,
    };
  });
}


// ══════════════════════════════════════════════════════════════════════════════
//  ACOPLAMENTO DE PENALTY_ONLY
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Anexa blocos penalty_only ao item autônomo anterior compatível.
 * Retorna novo array sem os blocos absorvidos.
 */
function attachPenaltyOnlyBlocks(segments) {
  const result = [];
  const consumed = new Set();

  for (let i = 0; i < segments.length; i++) {
    if (consumed.has(i)) continue;

    const seg = { ...segments[i], attachedRules: [...segments[i].attachedRules] };

    // Olha adiante: se o próximo é penalty_only, anexa ao corrente
    if (seg.type === "autonomous_offense" || seg.type === "autonomous_offense_same_penalty") {
      for (let j = i + 1; j < segments.length; j++) {
        if (segments[j].type === "penalty_only") {
          // Extrai texto da pena do bloco penalty_only
          const penaFromBlock = segments[j].ownPenaltyText
            || segments[j].text.replace(/\*\*/g, "").replace(/^\s*Pena\s*[–—-]\s*/i, "").trim();
          const normalized = normalizePenaltyText(penaFromBlock);
          seg.ownPenalty = normalized;
          // Se o item não tinha pena própria (extraída inline), herda do bloco
          if (!seg.ownPenaltyText && normalized) {
            seg.ownPenaltyText = normalized;
            seg.resolvedPenalty = normalized;
          }
          seg.attachedRules.push({
            id: segments[j].id,
            label: segments[j].label,
            type: "penalty_only",
            text: segments[j].text,
          });
          consumed.add(j);
        } else {
          break; // para na primeira não-pena
        }
      }
    }

    if (!consumed.has(i)) {
      result.push(seg);
    }
  }

  return result;
}


// ══════════════════════════════════════════════════════════════════════════════
//  ACOPLAMENTO DE REGRAS INTERPRETATIVAS E COMPLEMENTARES
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Anexa blocos interpretive_rule, reference_rule e non_autonomous_complement
 * ao item autônomo ao qual se referem.
 * Retorna novo array contendo apenas itens autônomos (com anexos).
 */
function attachInterpretiveRules(segments) {
  const NON_AUTONOMOUS_TYPES = new Set([
    "interpretive_rule",
    "reference_rule",
    "non_autonomous_complement",
  ]);

  // Primeiro passo: separar autônomos de não-autônomos
  const autonomous = [];
  const toAttach = [];

  for (const seg of segments) {
    if (NON_AUTONOMOUS_TYPES.has(seg.type)) {
      toAttach.push(seg);
    } else {
      autonomous.push({ ...seg, attachedRules: [...seg.attachedRules] });
    }
  }

  // Segundo passo: para cada bloco não-autônomo, encontrar o melhor destino
  for (const rule of toAttach) {
    let targetIdx = findBestTarget(rule, autonomous);

    if (targetIdx === -1) {
      // Fallback: anexa ao último item autônomo
      targetIdx = autonomous.length - 1;
    }

    if (targetIdx >= 0) {
      autonomous[targetIdx].attachedRules.push({
        id: rule.id,
        label: rule.label,
        type: rule.type,
        text: rule.text,
        references: rule.references,
      });
    }
  }

  // Trata extension_rule: se não tem conduta autônoma forte, também anexa
  const finalResult = [];
  for (const seg of autonomous) {
    if (seg.type === "extension_rule") {
      // Extension rules sem pena própria nem conduta clara → anexar
      const hasConduct = RE_VERBO_NUCLEAR.test((seg.text || "").toLowerCase());
      if (!hasConduct) {
        // Encontra destino
        const target = findBestTargetForExtension(seg, finalResult);
        if (target >= 0) {
          finalResult[target].attachedRules.push({
            id: seg.id,
            label: seg.label,
            type: seg.type,
            text: seg.text,
            references: seg.references,
          });
          continue;
        }
      }
    }
    finalResult.push(seg);
  }

  return finalResult;
}

/**
 * Encontra o melhor item autônomo para receber uma regra não-autônoma,
 * baseado nas referências textuais.
 */
function findBestTarget(rule, autonomousSegments) {
  if (rule.references.length === 0) {
    // Sem referência explícita — tenta o item imediatamente anterior (by original index)
    const ruleOrigIdx = rule._originalIndex ?? Infinity;
    for (let i = autonomousSegments.length - 1; i >= 0; i--) {
      const aOrigIdx = autonomousSegments[i]._originalIndex ?? -1;
      if (aOrigIdx < ruleOrigIdx) return i;
    }
    return autonomousSegments.length - 1;
  }

  // Tenta match exato por label
  for (const ref of rule.references) {
    const refNorm = normalizeLabel(ref);
    for (let i = 0; i < autonomousSegments.length; i++) {
      const segLabel = normalizeLabel(autonomousSegments[i].label);
      if (segLabel.includes(refNorm) || refNorm.includes(segLabel)) {
        return i;
      }
    }
  }

  // Tenta match parcial (só artigo + parágrafo)
  for (const ref of rule.references) {
    const parMatch = ref.match(/§\s*(\d+)/);
    if (parMatch) {
      for (let i = 0; i < autonomousSegments.length; i++) {
        if (autonomousSegments[i].label.includes(`§${parMatch[1]}`)) {
          return i;
        }
      }
    }
  }

  return -1;
}

function findBestTargetForExtension(rule, autonomousSegments) {
  return findBestTarget(rule, autonomousSegments);
}

function normalizeLabel(label) {
  return label.replace(/[ºo°]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}


// ══════════════════════════════════════════════════════════════════════════════
//  EXTRAÇÃO E RESOLUÇÃO DETERMINÍSTICA DE PENA
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Extrai texto de pena expressa no dispositivo.
 * Retorna string normalizada ou null se não houver pena expressa.
 */
function extractPenaltyText(dispositivo) {
  const text = (dispositivo || "").replace(/\*\*/g, "").trim();
  if (!text) return null;

  // 1. Padrão "Pena – reclusão, de X a Y anos, e multa."
  const blocoMatch = text.match(RE_PENA_EXPRESSA_BLOCO);
  if (blocoMatch) {
    return normalizePenaltyText(blocoMatch[1]);
  }

  // 2. Padrão "incorre na pena de detenção, de X a Y anos, ou multa."
  const inlineMatch = text.match(RE_PENA_INLINE);
  if (inlineMatch) {
    return normalizePenaltyText(inlineMatch[1]);
  }

  // 3. Padrão solto de cominação: "reclusão, de 2 a 8 anos, e multa"
  //    Só usa este se o texto NÃO contiver fórmula de remissão ("mesma pena")
  if (!RE_MESMA_PENA.test(text.toLowerCase())) {
    const cominadaMatch = text.match(RE_PENA_COMINADA);
    if (cominadaMatch) {
      return normalizePenaltyText(cominadaMatch[0]);
    }
  }

  return null;
}

/**
 * Normaliza texto de pena: remove espaços extras, pontuação final, etc.
 */
function normalizePenaltyText(raw) {
  if (!raw) return null;
  let text = raw.trim();
  // Remove pontuação final
  text = text.replace(/[.;:]+$/, "").trim();
  // Remove "Pena – " residual
  text = text.replace(/^(?:Pena|Penas)\s*[–—-]\s*/i, "").trim();
  // Normaliza espaços
  text = text.replace(/\s+/g, " ");
  return text || null;
}

/**
 * Encontra o segmento que é a fonte da pena para um dado segmento,
 * seguindo a cadeia de remissão (penaltyRef).
 * Retorna o segmento fonte ou null.
 */
function findPenaltySource(segment, allSegments, visited = new Set()) {
  // Proteção contra loop infinito
  if (visited.has(segment.id)) return null;
  visited.add(segment.id);

  // Se tem pena própria extraída, ele mesmo é a fonte
  if (segment.ownPenaltyText) return segment;

  // Se tem referência de pena, segue a cadeia
  if (segment.penaltyRef) {
    const refLabel = normalizeLabel(segment.penaltyRef);
    const target = allSegments.find(s =>
      normalizeLabel(s.label) === refLabel ||
      normalizeLabel(s.label).includes(refLabel) ||
      refLabel.includes(normalizeLabel(s.label))
    );
    if (target) {
      return findPenaltySource(target, allSegments, visited);
    }
  }

  return null;
}

/**
 * Resolve remissões de pena para todos os segmentos.
 * Preenche resolvedPenalty em cada segmento que tem penaltyRef.
 * Mutação in-place para simplificar a cadeia de resolução.
 */
function resolvePenaltyReferences(segments) {
  // Passo 1: garantir que todos os segmentos com pena própria tenham resolvedPenalty
  for (const seg of segments) {
    if (seg.ownPenaltyText && !seg.resolvedPenalty) {
      seg.resolvedPenalty = seg.ownPenaltyText;
    }
  }

  // Passo 2: resolver remissões (pode precisar de múltiplas passadas para cadeias)
  let changed = true;
  let passes = 0;
  const MAX_PASSES = 5;

  while (changed && passes < MAX_PASSES) {
    changed = false;
    passes++;

    for (const seg of segments) {
      // Já tem pena resolvida? Pula.
      if (seg.resolvedPenalty) continue;

      // Tipo sem pena: interpretive_rule, reference_rule, non_autonomous_complement
      if (["interpretive_rule", "reference_rule", "non_autonomous_complement"].includes(seg.type)) {
        continue; // nunca deve ter pena resolvida
      }

      // Tenta resolver via penaltyRef
      if (seg.penaltyRef) {
        const source = findPenaltySource(seg, segments);
        if (source && source.resolvedPenalty) {
          seg.resolvedPenalty = source.resolvedPenalty;
          changed = true;
        }
      }
    }
  }

  return segments;
}


// ══════════════════════════════════════════════════════════════════════════════
//  PIPELINE PRINCIPAL
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Pipeline completo de segmentação jurídica.
 * Recebe o array cru do Qwen e retorna:
 *   { explainableItems, allSegments, debugLog }
 *
 * - explainableItems: itens prontos para montar prompt de explicação
 *   (com attachedRules incorporados ao texto do dispositivo)
 * - allSegments: array completo de segmentos classificados (para debug)
 * - debugLog: array de mensagens de debug
 */
function segmentLegalText(qwenItems) {
  const debugLog = [];

  // 1. Constrói unidades de segmento com classificação
  const rawSegments = buildSegmentUnits(qwenItems);
  debugLog.push(`[seg] ${rawSegments.length} blocos classificados`);
  rawSegments.forEach(s => debugLog.push(`  ${s.id} ${s.label}: ${s.type} | pena própria: ${s.ownPenaltyText || '(nenhuma)'}`));

  // 2. Resolve referências relativas
  const resolved = resolveBlockRelations(rawSegments);

  // 3. Anexa blocos penalty_only
  const afterPenalty = attachPenaltyOnlyBlocks(resolved);
  debugLog.push(`[seg] Após penalty_only: ${afterPenalty.length} blocos`);

  // 4. Resolve remissões de pena (determinístico)
  resolvePenaltyReferences(afterPenalty);
  debugLog.push(`[seg] Penas resolvidas:`);
  afterPenalty.forEach(s => {
    const rp = s.resolvedPenalty || '(null)';
    const ref = s.penaltyRef || '(nenhuma)';
    debugLog.push(`  ${s.id} ${s.label}: resolved="${rp}" ref="${ref}"`);
  });

  // 5. Anexa regras interpretativas e complementares
  const final = attachInterpretiveRules(afterPenalty);
  debugLog.push(`[seg] Itens explicáveis finais: ${final.length}`);
  final.forEach(s => {
    debugLog.push(`  ${s.id} ${s.label}: ${s.type} | pena="${s.resolvedPenalty || '(null)'}" (${s.attachedRules.length} anexos)`);
    s.attachedRules.forEach(r => debugLog.push(`    ↳ ${r.id} ${r.label}: ${r.type}`));
  });

  // 6. Reconstrói array no formato esperado pelo pipeline (compatível com qwenArr)
  const explainableItems = final.map(seg => {
    // Monta texto do dispositivo incluindo regras anexadas
    let dispositivo = seg.text;
    if (seg.attachedRules.length > 0) {
      const attached = seg.attachedRules
        .map(r => r.text)
        .filter(Boolean)
        .join("\n\n");
      if (attached) {
        dispositivo = dispositivo + "\n\n" + attached;
      }
    }

    return {
      dispositivo,
      exemplos: seg.exemplos,
      fundamentacao: seg.fundamentacao,
      // Metadados de segmentação
      _segId: seg.id,
      _segLabel: seg.label,
      _segType: seg.type,
      _ownPenalty: seg.ownPenalty,
      _ownPenaltyText: seg.ownPenaltyText,
      _resolvedPenalty: seg.resolvedPenalty || null,
      _penaltyRef: seg.penaltyRef || null,
      _attachedCount: seg.attachedRules.length,
    };
  });

  return { explainableItems, allSegments: resolved, debugLog };
}


// ══════════════════════════════════════════════════════════════════════════════
//  DEBUG / TESTE — Art. 293 do Código Penal
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Executa teste de aceitação com o Art. 293 do Código Penal.
 * Simula a saída do Qwen para verificar que o §5º NÃO vira item autônomo.
 * Retorna { passed, details, debugLog }
 */
function debugArt293() {
  // Simulação do que o Qwen retornaria para o Art. 293 CP
  // NOTA: caput e §2º normalmente teriam a pena em bloco separado ("Pena – ...")
  // mas aqui simulamos o cenário onde o Qwen já inclui a pena no bloco
  // e também o cenário de bloco separado.
  const mockQwenOutput = [
    {
      dispositivo: "**Art. 293.** Falsificar, fabricando-os ou alterando-os: **I** – selo destinado a controle tributário, papel selado ou qualquer papel de emissão legal destinado à arrecadação de tributo; **II** – papel de crédito público que não seja moeda de curso legal; **III** – vale postal; **IV** – cautela de penhor, caderneta de depósito de caixa econômica ou de outro estabelecimento mantido por entidade de direito público; **V** – talão, recibo, guia, alvará ou qualquer outro documento relativo a arrecadação de rendas públicas ou a depósito ou caução por que o poder público seja responsável; **VI** – bilhete, passe ou conhecimento de empresa de transporte administrada pela União, por Estado ou por Município:",
      exemplos: ["Exemplo 1...", "Exemplo 2..."],
      fundamentacao: "Art. 293, Código Penal",
    },
    {
      dispositivo: "Pena – reclusão, de dois a oito anos, e multa.",
      exemplos: [],
      fundamentacao: "",
    },
    {
      dispositivo: "**Art. 293** [...] **§ 1º** Incorre na mesma pena quem: **I** – usa, guarda, possui ou detém qualquer dos papéis falsificados a que se refere este artigo; **II** – importa, exporta, adquire, vende, troca, cede, empresta, guarda, fornece ou restitui à circulação selo falsificado destinado a controle tributário; **III** – importa, exporta, adquire, vende, expõe à venda, mantém em depósito, guarda, troca, cede, empresta, fornece, porta ou, de qualquer forma, utiliza em proveito próprio ou alheio, no exercício de atividade comercial ou industrial, produto ou mercadoria: **a)** em que tenha sido aplicado selo que se destine a controle tributário, falsificado; **b)** sem selo oficial, nos casos em que a legislação tributária determina a obrigatoriedade de sua aplicação.",
      exemplos: ["Exemplo 3..."],
      fundamentacao: "Art. 293, §1º, Código Penal",
    },
    {
      dispositivo: "**Art. 293** [...] **§ 2º** Suprimir, em qualquer desses papéis, quando legítimos, com o fim de torná-los novamente utilizáveis, carimbo ou sinal indicativo de sua inutilização:",
      exemplos: ["Exemplo 4..."],
      fundamentacao: "Art. 293, §2º, Código Penal",
    },
    {
      dispositivo: "Pena – reclusão, de um a quatro anos, e multa.",
      exemplos: [],
      fundamentacao: "",
    },
    {
      dispositivo: "**Art. 293** [...] **§ 3º** Incorre na mesma pena quem usa, depois de alterado, qualquer dos papéis a que se refere o parágrafo anterior.",
      exemplos: ["Exemplo 5..."],
      fundamentacao: "Art. 293, §3º, Código Penal",
    },
    {
      dispositivo: "**Art. 293** [...] **§ 4º** Quem usa ou restitui à circulação, embora recibo de boa-fé, qualquer dos papéis falsificados ou alterados, a que se referem este artigo e o seu § 2º, depois de conhecer a falsidade ou alteração, incorre na pena de detenção, de seis meses a dois anos, ou multa.",
      exemplos: ["Exemplo 6..."],
      fundamentacao: "Art. 293, §4º, Código Penal",
    },
    {
      dispositivo: "**Art. 293** [...] **§ 5º** Equipara-se a atividade comercial, para os fins do inciso III do § 1º, qualquer forma de comércio irregular ou clandestino, inclusive o exercido em vias, praças ou outros logradouros públicos e em residências.",
      exemplos: ["Exemplo 7..."],
      fundamentacao: "Art. 293, §5º, Código Penal",
    },
  ];

  const { explainableItems, allSegments, debugLog } = segmentLegalText(mockQwenOutput);

  // Verificações
  const details = [];
  let passed = true;

  // ── Verificações de segmentação (mantidas da v1) ──
  const seg5 = allSegments.find(s => s.label.includes("§5"));
  if (seg5) {
    if (seg5.type !== "interpretive_rule") {
      details.push(`FALHA: §5º classificado como '${seg5.type}', esperado 'interpretive_rule'`);
      passed = false;
    } else {
      details.push(`OK: §5º classificado como 'interpretive_rule'`);
    }
  } else {
    details.push("FALHA: §5º não encontrado nos segmentos");
    passed = false;
  }

  if (explainableItems.length === 5) {
    details.push(`OK: ${explainableItems.length} itens explicáveis (esperado 5)`);
  } else {
    details.push(`FALHA: ${explainableItems.length} itens explicáveis (esperado 5)`);
    passed = false;
  }

  const seg1Par = explainableItems.find(i => i._segLabel && i._segLabel.includes("§1"));
  if (seg1Par) {
    if (seg1Par._attachedCount > 0) {
      details.push(`OK: §1º tem ${seg1Par._attachedCount} regra(s) anexada(s)`);
    } else {
      details.push("FALHA: §1º não tem regras anexadas (§5º deveria estar anexado)");
      passed = false;
    }
  }

  const expectedAutonomous = ["caput", "§1", "§2", "§3", "§4"];
  for (const key of expectedAutonomous) {
    const found = explainableItems.find(i => i._segLabel && i._segLabel.includes(key));
    if (found) {
      details.push(`OK: ${key} é item explicável autônomo`);
    } else {
      details.push(`FALHA: ${key} não encontrado como item explicável`);
      passed = false;
    }
  }

  // ── Verificações de PENA (v2) ──
  details.push("");
  details.push("── Verificações de Pena ──");

  const penaltyExpected = {
    "caput":  "reclusão, de dois a oito anos, e multa",
    "§1":    "reclusão, de dois a oito anos, e multa",  // mesma pena do caput
    "§2":    "reclusão, de um a quatro anos, e multa",
    "§3":    "reclusão, de um a quatro anos, e multa",  // mesma pena do §2º
    "§4":    "detenção, de seis meses a dois anos, ou multa",
  };

  for (const [key, expectedPena] of Object.entries(penaltyExpected)) {
    const item = explainableItems.find(i => i._segLabel && i._segLabel.includes(key));
    if (!item) {
      details.push(`FALHA PENA: ${key} não encontrado`);
      passed = false;
      continue;
    }
    const resolved = item._resolvedPenalty;
    if (!resolved) {
      details.push(`FALHA PENA: ${key} → resolvedPenalty é null (esperado: "${expectedPena}")`);
      passed = false;
    } else if (resolved.toLowerCase() === expectedPena.toLowerCase()) {
      details.push(`OK PENA: ${key} → "${resolved}"`);
    } else {
      details.push(`FALHA PENA: ${key} → "${resolved}" (esperado: "${expectedPena}")`);
      passed = false;
    }
  }

  // §5º não deve ter pena resolvida (não é item autônomo)
  const seg5item = explainableItems.find(i => i._segLabel && i._segLabel.includes("§5"));
  if (seg5item) {
    details.push(`FALHA PENA: §5º apareceu como item explicável (não deveria)`);
    passed = false;
  } else {
    details.push(`OK PENA: §5º não é item explicável (correto, não tem pena própria)`);
  }

  return { passed, details, debugLog, explainableItems, allSegments };
}


// ══════════════════════════════════════════════════════════════════════════════
//  EXPORTS
// ══════════════════════════════════════════════════════════════════════════════

export {
  // Pipeline principal
  segmentLegalText,
  // Funções internas (exportadas para teste/debug)
  classifyLegalBlock,
  extractLabel,
  resolveBlockRelations,
  buildSegmentUnits,
  attachPenaltyOnlyBlocks,
  attachInterpretiveRules,
  extractReferences,
  // Pena — extração e resolução determinística
  extractPenaltyText,
  normalizePenaltyText,
  resolvePenaltyReferences,
  findPenaltySource,
  // Debug
  debugArt293,
};
