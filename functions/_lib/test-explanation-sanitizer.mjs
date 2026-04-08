import { sanitizeExplanationText } from "./explanation-sanitizer.js";

function runTests() {
    let passed = true;
    let tests = [];

    const check = (desc, actual, expected) => {
        const ok = actual === expected;
        if (!ok) passed = false;
        tests.push(` ${ok ? '✅' : '❌'} ${desc}\n   Esperado: ${expected}\n   Recebido: ${actual}`);
    };

    // Test 1: Remove generic doctrinal phrases
    const t1 = sanitizeExplanationText("Trata-se de um crime de mera conduta. O bem jurídico tutelado é o patrimônio. Isso proíbe subtrair.", "Art. 155 Subtrair", "penal");
    check("Remove frase de doutrina (trata-se, bem jurídico)", t1, "Isso proíbe subtrair.");

    // Test 2: Low anchor claims (tentativa without anchor in texto penal)
    const t2 = sanitizeExplanationText("Admite tentativa. A ação penal pública incondicionada aplica-se. A norma pune a falsificação.", "Art. 293 Falsificar selo", "penal");
    check("Remove tentativa e ação penal sem lastro", t2, "A norma pune a falsificação.");

    // Test 3: Maintain claims if present in texto
    const t3 = sanitizeExplanationText("Admite tentativa. Ação penal pública condicionada.", "Art. 14 Pune-se a tentativa. A ação penal é condicionada", "penal");
    check("Mantém tentativa e ação penal se for explicitado", t3, "Admite tentativa. Ação penal pública condicionada.");

    // Test 4: Cross contamination
    const t4 = sanitizeExplanationText("Temos aqui um concurso de crimes. Pena do parágrafo.", "Art. 293 caput", "penal");
    check("Remove concurso de crimes", t4, "Pena do parágrafo.");

    // Test 5: Mantém fluxo de blocos
    const blockText = "A lei diz X.\n\nBem jurídico é patrimônio. Ação penal condicionada.\n\nExceção é Y.\n\nConsequência Z.";
    const t5 = sanitizeExplanationText(blockText, "Art. X", "penal");
    check("Mantém estrutura 4 blocos", t5, "A lei diz X.\n\nExceção é Y.\n\nConsequência Z.");

    console.log("═══════════════════════════════════════════════════════════════");
    console.log("  TESTE DO SANITIZADOR DE EXPLICAÇÕES");
    console.log("═══════════════════════════════════════════════════════════════");
    tests.forEach(t => console.log(t));
    console.log(`\n  RESULTADO: ${passed ? "✅ TODOS PASSARAM" : "❌ ALGUM FALHOU"}`);
    
    process.exit(passed ? 0 : 1);
}

runTests();
