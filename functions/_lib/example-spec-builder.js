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
function extractNuclearVerbs(text) {
    const verbs = [];
    // Tenta encontrar palavras que terminem em 'ar', 'er', 'ir', seguidas ou não de pontuação,
    // que comumente denotam a conduta (especialmente se em minúsculo após o início).
    // Para simplificar, extraímos "potenciais verbos de conduta".
    const re = /\b([a-z-ç]+(?:ar|er|ir|or))\b/ig;
    let match;
    while ((match = re.exec(text)) !== null) {
        // Ignora termos muito óbvios de estrutura
        const verb = match[1].toLowerCase();
        if (!["incorrer", "aplicar", "dispor", "revogar", "entrar", "qualquer", "sequer"].includes(verb)) {
            verbs.push(verb);
        }
    }
    // Heurística secundária para a, e, i, o, u que terminam em a/e (muito rudimentar, ignora falsos negativos)
    const re2 = /\b(guarda|usa|possui|detém|falsifica|altera)\b/ig;
    while ((match = re2.exec(text)) !== null) {
         verbs.push(match[1].toLowerCase());
    }

    // Remove duplicatas
    return [...new Set(verbs)];
}

/**
 * Extrai objetos materiais (substantivos próximos aos verbos ou após dois pontos).
 */
function extractMaterialObjects(text) {
    // Uma heurística muito branda: pegamos termos que aparecem em incisos ou após verbos
    // Uma implementação completa usaria NLP, mas aqui usamos regex de blocos
    const objects = [];
    if (text.includes("I -") || text.includes("I –")) {
        // pega o que vem nos incisos
        const parts = text.split(/(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\s*[–-]/i);
        parts.slice(1).forEach(p => {
             const clean = p.replace(/[.;].*/, "").trim();
             if (clean.length > 3) objects.push(clean);
        });
    }
    
    // Fallback: retorna o trecho normativo principal como "objeto" genérico se não achou nada
    if (objects.length === 0) {
        // Pega frase logo após pontuações ou do meio
        const parts = text.split(/[:,]/);
        if (parts.length > 1) {
            objects.push(parts[1].trim().substring(0, 30));
        }
    }
    
    return [...new Set(objects)].filter(Boolean);
}

/**
 * Deriva hipóteses internas explícitas.
 */
function deriveInternalHypotheses(text) {
    const hypotheses = [];
    
    // Captura incisos e alíneas explicitamente enumerados
    const regex = /(?:I|II|III|IV|V|VI|VII|VIII|IX|X|a\)|b\)|c\)|d\))\s*[–-]?\s*([^;.]+)/ig;
    let match;
    while ((match = regex.exec(text)) !== null) {
        hypotheses.push(match[1].trim());
    }

    if (hypotheses.length === 0) {
        hypotheses.push("Regra geral do dispositivo (caput ou parágrafo único)");
    }
    return hypotheses;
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
    return [...new Set(excluded)].slice(0, 5); // limite para não poluir
}

/**
 * Deriva distinções baseadas nos vizinhos para garantir exemplos precisos.
 */
function deriveNeighborDistinctions(index, allDispositivos) {
    const dist = [];
    if (index > 0) {
        if (allDispositivos[index].includes("§")) {
             dist.push(`Não descrever conduta do caput, e sim focar exclusivamente na regra/condição deste parágrafo.`);
        }
    }
    
    // Se o próximo é parágrafo, não avançar
    if (index < allDispositivos.length - 1) {
         if (allDispositivos[index+1].includes("§")) {
              dist.push(`Não aplicar elemento/benefício que pertença ao parágrafo seguinte.`);
         }
    }
    return dist;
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
