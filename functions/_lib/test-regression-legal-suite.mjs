import { splitLegalTextIntoStructuralBlocks } from "./legal-structure-parser.js";
import { segmentLegalText } from "./legal-segmentation.js";
import { buildExampleSpec, validateExamplesAgainstSpec } from "./example-spec-builder.js";
import { validateFinalOutputItem } from "./output-validator.js";

const cases = [
  {
    name: "Art. 293 CP - caput + §1º mesma pena",
    text: `Art. 293. Falsificar, fabricando-os ou alterando-os: I - selo destinado a controle tributário; II - papel destinado a fins fiscais.;
§ 1º Incorre na mesma pena quem: I - usa, guarda, possui ou detém qualquer dos papéis falsificados a que se refere este artigo;`,
    ramo: "penal",
    segType: "autonomous_offense",
    expectedSegments: 2,
  },
  {
    name: "Caput com pena em linha separada",
    text: `Art. 320. Subtrair, para si ou para outrem, coisa móvel alheia pertencente a terceiro.
Pena - reclusão, de 1 a 4 anos, e multa.`,
    ramo: "penal",
    segType: "autonomous_offense",
    expectedSegments: 1,
  },
  {
    name: "Parágrafo único constitucional com incisos",
    text: `Art. 5º. Todos são iguais perante a lei, sem distinção de qualquer natureza.
I - homens e mulheres são iguais em direitos e obrigações, nos termos desta Constituição.
II - ninguém será obrigado a fazer ou deixar de fazer alguma coisa senão em virtude de lei.`,
    ramo: "constitucional",
    segType: "autonomous_offense",
    expectedSegments: 1,
  },
  {
    name: "Dispositivo tributário com hipótese de incidência",
    text: `Art. 150. Sem prejuízo de outras garantias, é vedado à União, aos Estados, ao Distrito Federal e aos Municípios:
I - instituir tributo sem lei que o estabeleça;
II - cobrar tributo não previsto em lei.`,
    ramo: "tributário",
    segType: "autonomous_offense",
    expectedSegments: 1,
  },
  {
    name: "Dispositivo processual com prazo e legitimidade",
    text: `Art. 1. O prazo para interposição do recurso é de 15 (quinze) dias.
§ 1º Só é parte legítima para recorrer quem foi atingido pela decisão.`,
    ramo: "processual",
    segType: "autonomous_offense",
    expectedSegments: 2,
  },
  {
    name: "Parágrafo único com regra específica",
    text: `Art. 123. O servidor que faltar injustificadamente ao serviço fica sujeito a advertência.
Parágrafo único. Em caso de reincidência no prazo de 12 meses, aplica-se suspensão.`,
    ramo: "administrativo",
    segType: "autonomous_offense",
    expectedSegments: 1,
  },
];

let passed = true;
const results = [];

const assert = (desc, condition) => {
  const ok = Boolean(condition);
  if (!ok) passed = false;
  results.push(`${ok ? "✅" : "❌"} ${desc}`);
};

for (const testCase of cases) {
  const blocks = splitLegalTextIntoStructuralBlocks(testCase.text);
  assert(`${testCase.name} - split in at least one block`, blocks.length >= 1);

  const qwenItems = blocks.map(block => ({ dispositivo: block.text, exemplos: [], fundamentacao: "" }));
  const { explainableItems, debugLog } = segmentLegalText(qwenItems);
  assert(`${testCase.name} - segmented items`, explainableItems.length === testCase.expectedSegments);

  const first = explainableItems[0];
  assert(`${testCase.name} - first segment has dispositivo`, typeof first.dispositivo === "string" && first.dispositivo.length > 0);

  const spec = buildExampleSpec(first.dispositivo, testCase.segType, testCase.ramo, 0, explainableItems.map(item => item.dispositivo));
  assert(`${testCase.name} - extracted nuclear verbs`, spec.nuclearVerbs.length >= 1);
  assert(`${testCase.name} - extracted material objects`, spec.materialObjects.length >= 1);
  assert(`${testCase.name} - extracted internal hypotheses`, spec.internalHypotheses.length >= 1);

  const sampleExamples = spec.internalHypotheses.slice(0, 2).map((hyp, idx) => `Exemplo ${idx + 1} com ${spec.nuclearVerbs[0]} e ${spec.materialObjects[0]}.`);
  const validated = validateExamplesAgainstSpec(sampleExamples, spec);
  assert(`${testCase.name} - validateExamplesAgainstSpec accepts simple examples`, Array.isArray(validated));
}

// Semantic validation regression checks
const wrongArticle = validateFinalOutputItem(
  {
    dispositivo: "Art. 150. Sem prejuízo...",
    explicacao: "Art. 151. A regra é vedada por ausência de lei.",
    exemplos: [],
    jurisprudencia: null,
    pena: null,
    fundamentacao: "",
  },
  { ramo: "tributário", segType: "autonomous_offense" }
);
assert("Wrong article reference detection", wrongArticle.issues.some(i => i.includes("referência a artigo errado")));

const incompleteEnumeration = validateFinalOutputItem(
  {
    dispositivo: "Art. 150. Sem prejuízo de outras garantias, é vedado à União, aos Estados, ao Distrito Federal e aos Municípios: I - instituir tributo sem lei que o estabeleça; II - cobrar tributo não previsto em lei.",
    explicacao: "O dispositivo veda instituir tributo sem lei.",
    exemplos: [],
    jurisprudencia: null,
    pena: null,
    fundamentacao: "",
  },
  { ramo: "tributário", segType: "autonomous_offense" }
);
assert("Incomplete enumeration detection", incompleteEnumeration.issues.some(i => i.includes("enumeração possivelmente incompleta")));

const missingParagraph = validateFinalOutputItem(
  {
    dispositivo: "Art. 123. O servidor que faltar injustificadamente ao serviço fica sujeito a advertência. § 1º Em caso de reincidência no prazo de 12 meses, aplica-se suspensão.",
    explicacao: "A regra pune a falta injustificada ao serviço com advertência.",
    exemplos: [],
    jurisprudencia: null,
    pena: null,
    fundamentacao: "",
  },
  { ramo: "administrativo", segType: "autonomous_offense" }
);
assert("Paragraph specificity detection", missingParagraph.issues.some(i => i.includes("simplificação indevida de parágrafo/inciso")));

const missingMaterialObject = validateFinalOutputItem(
  {
    dispositivo: "Art. 150. É vedado instituir tributo sem lei que o estabeleça.",
    explicacao: "A norma veda a criação de uma obrigação sem respaldo legal.",
    exemplos: [],
    jurisprudencia: null,
    pena: null,
    fundamentacao: "",
  },
  { ramo: "tributário", segType: "autonomous_offense" }
);
assert("Material object omission detection", missingMaterialObject.issues.some(i => i.includes("objeto material possivelmente omitido")));

console.log("═══════════════════════════════════════════════════════════════════════════");
console.log("  TESTE DE REGRESSÃO JURÍDICA - legal-suite");
console.log("═══════════════════════════════════════════════════════════════════════════");
results.forEach(line => console.log(line));
console.log(`\nRESULTADO FINAL: ${passed ? "✅ TODOS PASSARAM" : "❌ ALGUM TESTE FALHOU"}`);
process.exit(passed ? 0 : 1);
