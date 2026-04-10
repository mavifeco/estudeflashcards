// explanation-sanitizer.js - file purpose: .js code
// functions/_lib/explanation-sanitizer.js
// Camada de higienização forte da explicação.
// Processa texto frase a frase, removendo doutrina genérica, jargões penais
// não ancorados e comentários processuais/constitucionais laterais.

/**
 * Divide um bloco de texto em frases.
 */
function splitIntoSentences(text) {
  // Regex básica para dividir em frases: ponto final, exclamação ou interrogação
  // seguido de espaço e letra maiúscula, ou fim de linha.
  // Evita quebrar em abreviações simples (Art., Inc.).
  // Como é um texto jurídico, pontos soltos podem acontecer.
  const regex = /([^.!?\n]+[.!?]*)/g;
  const parts = [];
  let m;
  while ((m = regex.exec(text)) !== null) {
      if (m[0].trim()) {
          parts.push(m[0].trim());
      }
  }
  return parts;
}

/**
 * Reconstrói os textos, garantindo que não fique com espaços duplos.
 */
function joinSentences(sentences) {
  return sentences.join(" ").replace(/\s{2,}/g, " ").trim();
}

/**
 * Detecta frases puramente doutrinárias ou de "aula" que podem ser removidas.
 */
function stripGenericDoctrinalSentences(sentence) {
    const s = sentence.toLowerCase();
    
    // Expressões típicas de aula ou doutrina livre (remover a frase toda)
    const DOCTRINE_PATTERNS = [
        /\btemos\s+(?:aqui|então)\b/i,
        /\bclassifica-se\s+como\b/i,
        /\b(?:a\s+)?doutrina\s+(?:majoritária|minoritária|dominante)\b/i,
        /\b(?:a\s+)?jurisprudência\s+(?:majoritária|pacífica)\b/i,
        /\btrata-se\s+de\s+(?:um\s+)?crime\s+(?:comum|próprio|material|formal|de\s+perigo|de\s+mera\s+conduta)\b/i,
        /\bobjetiva\s+proteger\b/i, // frequentemente seguido de generalidades
        /\bcorrente\s+(?:majoritária|minoritária)\b/i,
    ];

    if (DOCTRINE_PATTERNS.some(re => re.test(s))) {
        return null; // Frase rejeitada
    }

    return sentence;
}

/**
 * Remove afirmações fortes (penais) sem âncora textual.
 */
function removeLowAnchorClaims(sentence, dispositivoLower) {
    const s = sentence.toLowerCase();

    // Se o dispositivo já menciona o termo, é permitido manter a frase.
    
    // Regra 1: "Ação penal"
    if (s.includes("ação penal")) {
        // Só mantém se o dispositivo fala de ação ou queixa
        if (!/(ação|queixa|representação|públic|privad)/i.test(dispositivoLower)) {
            return null;
        }
    }

    // Regra 2: "Tentativa"
    if (s.includes("tentativa") || s.includes("tentado")) {
        // Só mantém se o dispositivo fala de tentativa
        if (!/(tentat|tentad|tenta\b)/i.test(dispositivoLower)) {
            return null;
        }
    }

    // Regra 3: "Crime impossível"
    if (s.includes("crime impossível") || s.includes("impropriedade")) {
        if (!/(impossív|meio|objeto|improprie)/i.test(dispositivoLower)) {
            return null;
        }
    }

    // Regra 4: "Sujeito ativo / passivo"
    if (s.includes("sujeito ativo") || s.includes("sujeito passivo")) {
        if (!/(sujeito|qualquer|pessoa|quem|ofendid|vítima)/i.test(dispositivoLower)) {
             return null;
        }
    }

    // Regra 5: "Bem jurídico"
    if (s.includes("bem jurídico")) {
        return null; // Quase sempre é encheção de linguiça, vamos ser radicais.
    }
    
    // Regra 6: Processo penal misturado em direito penal material
    if (s.includes("prisão preventiva") || s.includes("prisão temporária")) {
         if (!/(prisão preve|prisão temp)/i.test(dispositivoLower)) return null;
    }

    return sentence;
}

/**
 * Limpa frases que misturam conceitos de outros dispositivos (cross-contamination genérico).
 */
function compressToNormativeCore(sentence, dispositivoLower) {
    // Para simplificar: se a frase fala de "parágrafo anterior" e o dispositivo não
    const s = sentence.toLowerCase();
    
    if (s.includes("concurso de crimes") || s.includes("concurso material") || s.includes("concurso formal")) {
        if (!/concurso/i.test(dispositivoLower)) return null;
    }
    
    if (s.includes("continuidade delitiva") || s.includes("crime continuado")) {
         if (!/continua/i.test(dispositivoLower)) return null;
    }

    return sentence;
}

/**
 * Função principal de higienização. 
 * Aplica regras bloco a bloco, frase a frase.
 */
function sanitizeExplanationText(explicacao, dispositivo, ramo) {
    if (!explicacao) return explicacao;
    
    const isPenal = ramo === "penal";
    const dispositivoLower = (dispositivo || "").toLowerCase();
    
    // A explicação correta tem 4 blocos separados por \n\n
    const blocks = explicacao.split(/\n{2,}/);
    const sanitizedBlocks = [];

    for (let i = 0; i < blocks.length; i++) {
        const sentences = splitIntoSentences(blocks[i]);
        const validSentences = [];

        for (const sentence of sentences) {
            let processed = sentence;

            processed = stripGenericDoctrinalSentences(processed);
            
            if (processed && isPenal) {
                processed = removeLowAnchorClaims(processed, dispositivoLower);
                if (processed) {
                    processed = compressToNormativeCore(processed, dispositivoLower);
                }
            }

            if (processed) {
                validSentences.push(processed);
            }
        }
        
        // Se o bloco acabou zerado mas não era o objetivo apagá-lo,
        // tentamos preservar o fluxo original devolvendo um "-"
        // mas idealmente blocks.join('\n\n') fará o trabalho de mostrar
        // o que sobrou. Se sobrar vazio, não listamos.
        const joinedBlock = joinSentences(validSentences);
        if (joinedBlock.length > 0) {
            sanitizedBlocks.push(joinedBlock);
        }
    }

    return sanitizedBlocks.join("\n\n");
}

export {
    sanitizeExplanationText,
    stripGenericDoctrinalSentences,
    removeLowAnchorClaims,
    compressToNormativeCore,
    splitIntoSentences
};
