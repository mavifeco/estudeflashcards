// example-spec-builder.js - file purpose: .js code
// functions/_lib/example-spec-builder.js
// Constrói uma especificação rigidamente controlada ("exampleSpec") para cada dispositivo
// para evitar contaminação doutrinária ou cruzamento de blocos nos exemplos.

/**
 * Cria o exampleSpec para um dispositivo específico e vizinhos.
 */
function buildExampleSpec(dispositivo, segType, ramo, index, allDispositivos) {
    const spec = {
        dispositivoId: `seg-${index}`,
        segType: segType,
        ramo: ramo,
        nuclearVerbs: extractNuclearVerbs(dispositivo),
        materialObjects: extractMaterialObjects(dispositivo),
        internalHypotheses: deriveInternalHypotheses(dispositivo),
        excludedObjects: deriveExcludedObjects(index, allDispositivos),
        neighboringDistinctions: deriveNeighborDistinctions(index, allDispositivos)
    };
    return spec;
}

/**
 * Extrai verbos nucleares (aproximação baseada em heurística/regex de verbos fortes).
 */
const STRONG_VERBS = [
    "falsificar","fabricar","alterar","adulterar","suprimir","destruir","subtrair","matar","lesionar",
    "ameaçar","constranger","induzir","instigar","auxiliar","receptar","apropriar","desviar","exigir",
    "solicitar","receber","aceitar","obter","usar","utilizar","empregar","portar","possuir","guardar",
    "transportar","importar","exportar","vender","comprar","fornecer","ceder","colocar em circulação",
    "introduzir","praticar","exercer","promover","constituir","organizar","financiar","integrar",
    "associar-se","formar","explorar","expor","abandonar","reter","omitir","prestar","violar","corromper",
    "oferecer","dar","entregar","impedir","embaraçar","dificultar","fraudar","sonegar","inserir","atestar",
    "instituir","cobrar","vedar","é","são","fica","passa","tem"
];

function extractNuclearVerbs(text) {
    const clean = (text || "").toLowerCase();
    const verbs = new Set();
    const escaped = STRONG_VERBS
        .map(v => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("|");
    const regex = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escaped})(?=[^\\p{L}\\p{N}_]|$)`, "giu");
    let match;
    while ((match = regex.exec(clean)) !== null) {
        verbs.add(match[2].toLowerCase());
    }

    const quemPattern = /quem\s+([a-zçãõáíóúâêôú]+)(?:\s|,|;|\.|:)/giu;
    while ((match = quemPattern.exec(clean)) !== null) {
        verbs.add(match[1].toLowerCase());
    }

    return [...verbs].filter(Boolean);
}

/**
 * Extrai objetos materiais (substantivos ou frases de conduta próximas aos verbos).
 */
function extractMaterialObjects(text) {
    const clean = (text || "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
    const objects = new Set();

    const listPattern = /(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\s*[–-]\s*([^.;]+)/gi;
    let match;
    while ((match = listPattern.exec(clean)) !== null) {
        const candidate = match[1].trim().replace(/\s+$/, "");
        if (candidate.length > 5) {
            objects.add(candidate);
        }
    }

    const verbPattern = new RegExp(`(?:${STRONG_VERBS.join("|")})\\s+([^.;,]+)`, "gi");
    while ((match = verbPattern.exec(clean)) !== null) {
        const candidate = match[1].trim().replace(/\s+$/, "");
        if (candidate.length > 5) {
            objects.add(candidate);
        }
    }

    const explicitObjectPattern = /\b(?:produto ou mercadoria|produto|mercadoria|tributo|imposto|recurso|prazo|legitimidade|autoridade|serviço|papel|selo|coisa móvel alheia|bem jurídico)\b[^.;,]*/gi;
    while ((match = explicitObjectPattern.exec(clean)) !== null) {
        const candidate = match[0].trim();
        if (candidate.length > 5) objects.add(candidate);
    }

    const afterColon = clean.split(/[:;]/);
    if (objects.size === 0 && afterColon.length > 1) {
        const fallback = afterColon[1].trim().split(/\.|,|;/)[0].trim();
        if (fallback.length > 5) objects.add(fallback);
    }

    if (objects.size === 0) {
        const nounPattern = /\b(?:prazo|recurso|legitimidade|produto|mercadoria|tributo|imposto|sanção|suspensão|advertência|selo|papel|serviço|atividade|autoridade|coisa móvel alheia)\b/gi;
        while ((match = nounPattern.exec(clean)) !== null) {
            objects.add(match[0].toLowerCase());
        }
    }
    return [...objects].slice(0, 5);
}

/**
 * Deriva hipóteses internas explícitas.
 */
function deriveInternalHypotheses(text) {
    const hypotheses = [];
    const clean = (text || "").replace(/\*\*/g, "").trim();

    const ordinalPattern = /(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\s*[–-]\s*([^;.]+)/ig;
    let match;
    while ((match = ordinalPattern.exec(clean)) !== null) {
        const candidate = match[1].trim();
        if (candidate.length > 5) hypotheses.push(candidate);
    }

    const alineaPattern = /\b([a-z])\)\s*([^;.]+)/ig;
    while ((match = alineaPattern.exec(clean)) !== null) {
        const candidate = match[2].trim();
        if (candidate.length > 5) hypotheses.push(candidate);
    }

    const conditionalPattern = /\b(?:quando|se|desde que|enquanto|após|antes de|mediante)\b\s*([^;.]+)/ig;
    while ((match = conditionalPattern.exec(clean)) !== null) {
        const candidate = match[1].trim();
        if (candidate.length > 5) hypotheses.push(candidate);
    }

    if (hypotheses.length === 0) {
        const paragraphMatch = clean.match(/§\s*\d+[ºo°]?|Parágrafo\s+[úu]nico/);
        if (paragraphMatch) {
            hypotheses.push(`Regra ou condição específica do ${paragraphMatch[0]}`);
        } else {
            hypotheses.push("Regra geral do dispositivo (caput ou parágrafo único)");
        }
    }

    return [...new Set(hypotheses)].slice(0, 4);
}

/**
 * Coleta objetos dos vizinhos (para excluir do atual).
 */
function deriveExcludedObjects(index, allDispositivos) {
    const excluded = [];
    const contextStart = Math.max(0, index - 2);
    const contextEnd = Math.min(allDispositivos.length - 1, index + 2);
    for (let i = contextStart; i <= contextEnd; i++) {
        if (i !== index) {
            const neighborText = allDispositivos[i];
            const objs = extractMaterialObjects(neighborText);
            excluded.push(...objs);
        }
    }
    return [...new Set(excluded)].slice(0, 6);
}

/**
 * Deriva distinções baseadas nos vizinhos para garantir exemplos precisos.
 */
function deriveNeighborDistinctions(index, allDispositivos) {
    const dist = [];
    const current = allDispositivos[index] || "";
    const prev = index > 0 ? allDispositivos[index - 1] : null;
    const next = index < allDispositivos.length - 1 ? allDispositivos[index + 1] : null;

    if (current.includes("§")) {
        dist.push(`Foque na regra específica deste parágrafo, não na conduta do caput ou em outros parágrafos.`);
    }
    if (current.includes("Parágrafo único")) {
        dist.push(`Este parágrafo único define uma condição específica do artigo, não uma regra geral.`);
    }
    if (current.match(/\b(I|II|III|IV|V|VI|VII|VIII|IX|X)\b/) && next && next.includes("§")) {
        dist.push(`Não confunda esta enumeração com as regras do parágrafo seguinte.`);
    }
    if (current.includes("incorre na mesma pena")) {
        dist.push(`Esta hipótese menciona a mesma pena do caput; não trate como regra autônoma.`);
    }
    if (prev && prev.includes("§")) {
        dist.push(`Não traga elementos do parágrafo anterior para este dispositivo.`);
    }
    if (prev && prev.includes("Art.")) {
        dist.push(`Não misture a hipótese deste dispositivo com o caput do artigo anterior.`);
    }

    return [...new Set(dist)];
}

/**
 * Validador super conservador contra os exemplos gerados.
 */
function validateExamplesAgainstSpec(exemplos, spec) {
    if (!exemplos || !Array.isArray(exemplos)) return [];
    
    const valid = [];
    
    for (let ex of exemplos) {
        let isContaminated = false;
        const exLower = ex.toLowerCase();
        
        // 1. Verifica se usou objetos que são EXCLUSIVOS de vizinhos
        for (let exc of spec.excludedObjects) {
             // Só pune se o excluded tiver mais de 5 caracteres e for muito específico
             if (exc.length > 5 && exLower.includes(exc.toLowerCase())) {
                  isContaminated = true;
                  break;
             }
        }
        
        if (!isContaminated) valid.push(ex);
    }
    
    // Se todos falharem ou sobrou vazio, retorna no máx 1 mais genérico,
    // ou array vazio para indicar falha e usar fallback
    return valid;
}

export {
    buildExampleSpec,
    extractNuclearVerbs,
    extractMaterialObjects,
    deriveInternalHypotheses,
    deriveExcludedObjects,
    deriveNeighborDistinctions,
    validateExamplesAgainstSpec
};
