// Teste do validador de saída — node functions/_lib/test-output-validator.mjs
import { debugOutputValidator, validateFinalOutput } from "./output-validator.js";

console.log("═══════════════════════════════════════════════════════════════");
console.log("  TESTE DO VALIDADOR DE SAÍDA FINAL");
console.log("═══════════════════════════════════════════════════════════════\n");

const { passed, details } = debugOutputValidator();
details.forEach(d => console.log(`  ${d}`));

// ── Teste de integração: Art. 293 ──────────────────────────────────────────
console.log("\n── Teste de integração Art. 293 ─────────────────────────────────");

const mockResult = [
  {
    dispositivo: "**Art. 293.** Falsificar, fabricando-os ou alterando-os: **I** – selo destinado; **II** – papel de crédito; **III** – vale postal:",
    explicacao: "O dispositivo criminaliza a falsificação de documentos fiscais como selos, papéis de crédito e vales postais. O sujeito ativo pode ser qualquer pessoa. Admite tentativa. A ação penal pública incondicionada é cabível.",
    exemplos: ["Caio falsificou um selo tributário para evitar pagamento de impostos. Semprônio descobriu e denunciou às autoridades."],
    jurisprudencia: "Texto genérico sem base específica.",
    pena: "detenção, de 6 meses a 2 anos",  // IA errou - deveria ser reclusão 2-8 anos
    fundamentacao: "Art. 293, CP",
  },
  {
    dispositivo: "**Art. 293** [...] **§ 1º** Incorre na mesma pena quem: **I** – usa; **II** – importa; **III** – ...: **a)** com selo falsificado; **b)** sem selo oficial.",
    explicacao: "O parágrafo primeiro tipifica condutas equiparadas ao caput. O inciso IV também prevê situação adicional. A alínea c) completa as hipóteses da alínea b).",
    exemplos: ["Mévia usou um selo falsificado em produto que comercializava."],
    jurisprudencia: "Súmula 711 do STF: A lei penal mais grave aplica-se ao crime continuado, se sua vigência é anterior à cessação da continuidade.",
    pena: "reclusão, de dois a oito anos, e multa",
    fundamentacao: "Art. 293, §1º, CP",
  },
];

const mockSegmented = [
  { _resolvedPenalty: "reclusão, de dois a oito anos, e multa", _segType: "autonomous_offense" },
  { _resolvedPenalty: "reclusão, de dois a oito anos, e multa", _segType: "autonomous_offense_same_penalty" },
];

const { validatedResult, validationLog } = validateFinalOutput(
  mockResult,
  mockSegmented,
  { ramo: "penal" }
);

console.log("\n  Log de validação:");
validationLog.forEach(l => console.log(`  ${l}`));

console.log("\n  Resultado validado:");
validatedResult.forEach((item, i) => {
  console.log(`\n  Item ${i + 1}:`);
  console.log(`    pena:           "${item.pena}"`);
  console.log(`    jurisprudencia: "${item.jurisprudencia}"`);
  console.log(`    explicacao:     "${item.explicacao.slice(0, 100)}..."`);
});

// Verificações do teste de integração
let integrationPassed = true;
const checks = [];

// Pena corrigida no item 1
if (validatedResult[0].pena === "reclusão, de dois a oito anos, e multa") {
  checks.push("✅ Item 1: pena determinística corrigiu a IA");
} else {
  checks.push(`❌ Item 1: pena errada = "${validatedResult[0].pena}"`);
  integrationPassed = false;
}

// Jurisprudência genérica removida no item 1
if (!validatedResult[0].jurisprudencia) {
  checks.push("✅ Item 1: jurisprudência genérica removida");
} else {
  checks.push(`❌ Item 1: jurisprudência deveria ter sido removida`);
  integrationPassed = false;
}

// Jurisprudência válida mantida no item 2
if (validatedResult[1].jurisprudencia) {
  checks.push("✅ Item 2: jurisprudência válida (Súmula 711 STF) mantida");
} else {
  checks.push("❌ Item 2: jurisprudência válida foi removida indevidamente");
  integrationPassed = false;
}

// Pena do item 2 mantida
if (validatedResult[1].pena === "reclusão, de dois a oito anos, e multa") {
  checks.push("✅ Item 2: pena correta mantida");
} else {
  checks.push(`❌ Item 2: pena incorreta = "${validatedResult[1].pena}"`);
  integrationPassed = false;
}

console.log("\n  Verificações:");
checks.forEach(c => console.log(`    ${c}`));

const allPassed = passed && integrationPassed;
console.log(`\n═══════════════════════════════════════════════════════════════`);
console.log(`  RESULTADO: ${allPassed ? "✅ TODOS OS TESTES PASSARAM" : "❌ ALGUM FALHOU"}`);
console.log("═══════════════════════════════════════════════════════════════\n");

process.exit(allPassed ? 0 : 1);
