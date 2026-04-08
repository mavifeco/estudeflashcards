import { buildExampleSpec, validateExamplesAgainstSpec } from "./example-spec-builder.js";

function runTests() {
    let passed = true;
    let tests = [];

    const check = (desc, actual, expected) => {
        const ok = JSON.stringify(actual) === JSON.stringify(expected);
        if (!ok) passed = false;
        tests.push(` ${ok ? '✅' : '❌'} ${desc}\n   Esperado: ${JSON.stringify(expected)}\n   Recebido: ${JSON.stringify(actual)}`);
    };

    const disp293Caput = "Art. 293. Falsificar, fabricando-os ou alterando-os: I - selo destinado a controle tributário;";
    const disp293P1 = "§ 1º Incorre na mesma pena quem: I - usa, guarda, possui ou detém qualquer dos papéis falsificados a que se refere este artigo;";

    const allDispositivos = [disp293Caput, disp293P1];

    const specCaput = buildExampleSpec(disp293Caput, "autonomous_offense", "penal", 0, allDispositivos);
    const specP1 = buildExampleSpec(disp293P1, "autonomous_offense_same_penalty", "penal", 1, allDispositivos);

    // Teste 1: Extração do caput
    check("Verbos Nucleares do caput", specCaput.nuclearVerbs, ["falsificar"]);
    check("Objetos materiais do caput", specCaput.materialObjects, ["selo destinado a controle tributário"]);
    
    // Teste 2: Distinção com vizinho (P1)
    check("Objetos Excluídos no P1", specP1.excludedObjects, ["selo destinado a controle tributário"]);
    check("Verbos Nucleares do P1", specP1.nuclearVerbs, ["usa", "guarda", "possui", "detém"]);

    // Teste 3: Validação
    const exemplosContaminados = [
        "Caio falsificou selo destinado a controle tributário para colar em embalagem.", // válido para caput, inválido para P1
        "Tício guardou papeis falsificados em casa." // Válido para P1
    ];

    const valCaput = validateExamplesAgainstSpec([exemplosContaminados[0]], specCaput);
    check("Validação Caput passa exemplo compatível", valCaput, [exemplosContaminados[0]]);

    const valP1 = validateExamplesAgainstSpec(exemplosContaminados, specP1);
    check("Validação P1 expulsa contaminação", valP1, [exemplosContaminados[1]]);

    console.log("═══════════════════════════════════════════════════════════════");
    console.log("  TESTE DO EXAMPLE SPEC BUILDER");
    console.log("═══════════════════════════════════════════════════════════════");
    tests.forEach(t => console.log(t));
    console.log(`\n  RESULTADO: ${passed ? "✅ TODOS PASSARAM" : "❌ ALGUM FALHOU"}`);
    
    process.exit(passed ? 0 : 1);
}

runTests();
