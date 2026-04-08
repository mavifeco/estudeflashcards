// Teste manual da segmentação jurídica — Art. 293 CP
// Executar: node functions/_lib/test-segmentation.mjs

import {
  debugArt293,
  classifyLegalBlock,
  extractPenaltyText,
  normalizePenaltyText,
} from "./legal-segmentation.js";

console.log("═══════════════════════════════════════════════════════════════");
console.log("  TESTE DE ACEITAÇÃO — Art. 293 do Código Penal");
console.log("  Inclui: segmentação + resolução determinística de pena");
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
  const pena = item._resolvedPenalty || "(null)";
  console.log(`  ${i + 1}. [${type}] ${label} (${attached} anexos) → pena: "${pena}"`);
});

console.log("\n═══════════════════════════════════════════════════════════════");
console.log(`  RESULTADO ART. 293: ${passed ? "✅ PASSOU" : "❌ FALHOU"}`);
console.log("═══════════════════════════════════════════════════════════════\n");

// ── Testes de classifyLegalBlock ──
console.log("── Testes de classifyLegalBlock ────────────────────────────────");

const classifyCases = [
  { desc: "Pena isolada", input: "Pena — reclusão, de 2 a 6 anos, e multa.", expected: "penalty_only" },
  { desc: "§ com 'incorre na mesma pena quem'", input: "**§ 1º** Incorre na mesma pena quem usa, guarda, possui ou detém selo falsificado.", expected: "autonomous_offense_same_penalty" },
  { desc: "§ com 'Equipara-se a...'", input: "**§ 5º** Equipara-se a atividade comercial, para os fins do inciso III do § 1º, qualquer forma de comércio irregular.", expected: "interpretive_rule" },
  { desc: "§ com 'Considera-se...'", input: "**§ 2º** Considera-se causa de aumento de pena a reincidência.", expected: "interpretive_rule" },
  { desc: "§ com 'Para os fins do inciso...'", input: "**§ 3º** Para os fins do inciso II, entende-se como documento público qualquer papel oficial.", expected: "interpretive_rule" },
  { desc: "§ com 'Aplica-se o disposto...'", input: "**§ 4º** Aplica-se o disposto no parágrafo anterior ao funcionário público.", expected: "reference_rule" },
  { desc: "Caput com conduta penal", input: "**Art. 155.** Subtrair, para si ou para outrem, coisa alheia móvel:", expected: "autonomous_offense" },
  { desc: "§ com conduta autônoma + mesma pena", input: "**§ 3º** Incorre na mesma pena quem usa, depois de alterado, qualquer dos papéis a que se refere o parágrafo anterior.", expected: "autonomous_offense_same_penalty" },
];

let classifyOk = true;
for (const tc of classifyCases) {
  const result = classifyLegalBlock(tc.input);
  const ok = result.type === tc.expected;
  if (!ok) classifyOk = false;
  console.log(`  ${ok ? "✅" : "❌"} ${tc.desc}: ${result.type} (esperado: ${tc.expected})`);
}

console.log(`\n  Classificação isolada: ${classifyOk ? "✅ TODOS PASSARAM" : "❌ ALGUM FALHOU"}`);

// ── Testes de extractPenaltyText ──
console.log("\n── Testes de extractPenaltyText ─────────────────────────────────");

const penaltyCases = [
  {
    desc: "Bloco 'Pena –' padrão",
    input: "Pena – reclusão, de dois a oito anos, e multa.",
    expected: "reclusão, de dois a oito anos, e multa",
  },
  {
    desc: "Pena inline 'incorre na pena de'",
    input: "Quem usa ou restitui à circulação, embora recibo de boa-fé, incorre na pena de detenção, de seis meses a dois anos, ou multa.",
    expected: "detenção, de seis meses a dois anos, ou multa",
  },
  {
    desc: "Sem pena (conduta sem cominação)",
    input: "Falsificar, fabricando-os ou alterando-os: I – selo destinado a controle tributário;",
    expected: null,
  },
  {
    desc: "'Incorre na mesma pena' NÃO deve extrair pena",
    input: "Incorre na mesma pena quem usa, guarda, possui ou detém qualquer dos papéis falsificados.",
    expected: null,
  },
  {
    desc: "'Equipara-se' NÃO deve extrair pena",
    input: "Equipara-se a atividade comercial, para os fins do inciso III do § 1º, qualquer forma de comércio irregular.",
    expected: null,
  },
  {
    desc: "Pena com 'Pena —' (em-dash)",
    input: "Pena — reclusão, de um a quatro anos, e multa.",
    expected: "reclusão, de um a quatro anos, e multa",
  },
  {
    desc: "Pena com 'Pena -' (hífen)",
    input: "Pena - detenção, de três meses a um ano.",
    expected: "detenção, de três meses a um ano",
  },
];

let penaltyOk = true;
for (const tc of penaltyCases) {
  const result = extractPenaltyText(tc.input);
  const ok = result === tc.expected || (result && tc.expected && result.toLowerCase() === tc.expected.toLowerCase());
  if (!ok) penaltyOk = false;
  const display = result === null ? "(null)" : `"${result}"`;
  const expectedDisplay = tc.expected === null ? "(null)" : `"${tc.expected}"`;
  console.log(`  ${ok ? "✅" : "❌"} ${tc.desc}: ${display} (esperado: ${expectedDisplay})`);
}

console.log(`\n  Extração de pena: ${penaltyOk ? "✅ TODOS PASSARAM" : "❌ ALGUM FALHOU"}`);

// ── Teste de normalizePenaltyText ──
console.log("\n── Testes de normalizePenaltyText ───────────────────────────────");

const normCases = [
  { input: " reclusão, de 2 a 8 anos, e multa. ", expected: "reclusão, de 2 a 8 anos, e multa" },
  { input: "Pena – detenção, de 1 a 3 anos;", expected: "detenção, de 1 a 3 anos" },
  { input: null, expected: null },
  { input: "  ", expected: null },
];

let normOk = true;
for (const tc of normCases) {
  const result = normalizePenaltyText(tc.input);
  const ok = result === tc.expected;
  if (!ok) normOk = false;
  console.log(`  ${ok ? "✅" : "❌"} "${tc.input}" → "${result}" (esperado: "${tc.expected}")`);
}

console.log(`\n  Normalização: ${normOk ? "✅ TODOS PASSARAM" : "❌ ALGUM FALHOU"}`);

// ── Resultado final ──
const allPassed = passed && classifyOk && penaltyOk && normOk;
console.log("\n═══════════════════════════════════════════════════════════════");
console.log(`  RESULTADO GERAL: ${allPassed ? "✅ TODOS OS TESTES PASSARAM" : "❌ ALGUM TESTE FALHOU"}`);
console.log("═══════════════════════════════════════════════════════════════\n");

process.exit(allPassed ? 0 : 1);
