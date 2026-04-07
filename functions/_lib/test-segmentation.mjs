// Teste manual da segmentação jurídica — Art. 293 CP
// Executar: node functions/_lib/test-segmentation.mjs

import { debugArt293, classifyLegalBlock } from "./legal-segmentation.js";

console.log("═══════════════════════════════════════════════════════════════");
console.log("  TESTE DE ACEITAÇÃO — Art. 293 do Código Penal");
console.log("═══════════════════════════════════════════════════════════════\n");

const { passed, details, debugLog, explainableItems } = debugArt293();

console.log("── Debug Log ──────────────────────────────────────────────────");
debugLog.forEach(msg => console.log(msg));

console.log("\n── Verificações ───────────────────────────────────────────────");
details.forEach(d => console.log(`  ${d}`));

console.log("\n── Itens Explicáveis Finais ────────────────────────────────────");
explainableItems.forEach((item, i) => {
  const label = item._segLabel || "?";
  const type = item._segType || "?";
  const attached = item._attachedCount || 0;
  console.log(`  ${i + 1}. [${type}] ${label} (${attached} anexos)`);
});

console.log("\n═══════════════════════════════════════════════════════════════");
console.log(`  RESULTADO: ${passed ? "✅ PASSOU" : "❌ FALHOU"}`);
console.log("═══════════════════════════════════════════════════════════════\n");

// Testes adicionais de classificação isolada
console.log("── Testes de classifyLegalBlock ────────────────────────────────");

const cases = [
  {
    desc: "Pena isolada",
    input: "Pena — reclusão, de 2 a 6 anos, e multa.",
    expected: "penalty_only",
  },
  {
    desc: "§ com 'incorre na mesma pena quem'",
    input: "**§ 1º** Incorre na mesma pena quem usa, guarda, possui ou detém selo falsificado.",
    expected: "autonomous_offense_same_penalty",
  },
  {
    desc: "§ com 'Equipara-se a...'",
    input: "**§ 5º** Equipara-se a atividade comercial, para os fins do inciso III do § 1º, qualquer forma de comércio irregular.",
    expected: "interpretive_rule",
  },
  {
    desc: "§ com 'Considera-se...'",
    input: "**§ 2º** Considera-se causa de aumento de pena a reincidência.",
    expected: "interpretive_rule",
  },
  {
    desc: "§ com 'Para os fins do inciso...'",
    input: "**§ 3º** Para os fins do inciso II, entende-se como documento público qualquer papel oficial.",
    expected: "interpretive_rule",
  },
  {
    desc: "§ com 'Aplica-se o disposto...'",
    input: "**§ 4º** Aplica-se o disposto no parágrafo anterior ao funcionário público.",
    expected: "reference_rule",
  },
  {
    desc: "Caput com conduta penal",
    input: "**Art. 155.** Subtrair, para si ou para outrem, coisa alheia móvel:",
    expected: "autonomous_offense",
  },
  {
    desc: "§ com conduta autônoma + mesma pena",
    input: "**§ 3º** Incorre na mesma pena quem usa, depois de alterado, qualquer dos papéis a que se refere o parágrafo anterior.",
    expected: "autonomous_offense_same_penalty",
  },
];

let allOk = true;
for (const tc of cases) {
  const result = classifyLegalBlock(tc.input);
  const ok = result.type === tc.expected;
  if (!ok) allOk = false;
  console.log(`  ${ok ? "✅" : "❌"} ${tc.desc}: ${result.type} (esperado: ${tc.expected})`);
}

console.log(`\n  Classificação isolada: ${allOk ? "✅ TODOS PASSARAM" : "❌ ALGUM FALHOU"}`);

process.exit(passed && allOk ? 0 : 1);
