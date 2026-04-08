import fs from 'fs';

const filePath = 'functions/api/explain.js';
let content = fs.readFileSync(filePath, 'utf-8');
const lines = content.split('\\n');

const newCode = `          const EXAMPLES_CONCURRENCY_LIMIT = 3;

          async function runInBatches(items, limit, worker) {
            for (let i = 0; i < items.length; i += limit) {
              const batch = items.slice(i, i + limit);
              if (isDev) console.log(\`[explain] stage: "examples-batch" fromIndex: \${i} toIndex: \${i + batch.length - 1} batchSize: \${batch.length}\`);
              await Promise.all(
                batch.map((item, batchIndex) => worker(item, i + batchIndex))
              );
            }
          }

          await runInBatches(result, EXAMPLES_CONCURRENCY_LIMIT, async (it, i) => {
              const spec = buildExampleSpec(it.dispositivo, segmentedArr[i]?._segType || 'unknown', cls.ramo, i, allDispositivos);
              const msgs = [
                  { role: "system", content: "Responda APENAS com um array JSON válido contendo strings puras. Sem tags, sem conversas. Exemplo de saída: [\\"Exemplo 1\\", \\"Exemplo 2\\"]" },
                  { role: "user", content: examplesPrompt(it.dispositivo, it.explicacao, spec) }
              ];
              try {
                  let exResult = await runStage("examples", msgs, context.env, logs, requestState, { requiresJson: true });
                  if (!Array.isArray(exResult)) exResult = [];
                  const validEx = validateExamplesAgainstSpec(exResult, spec);
                  it.exemplos = validEx.length > 0 ? validEx : [];
              } catch (e) {
                  console.error(\`[explain] Erro ao gerar exemplos para dispositivo \${i}:\`, e.message);
                  it.exemplos = [];
              }
          });`;

let startIdx = -1;
let endIdx = -1;

for (let i = 0; i < lines.length; i++) {
   if (lines[i].includes('await Promise.all(result.map(async (it, i) => {')) {
       startIdx = i;
   }
   if (startIdx !== -1 && i > startIdx && lines[i].includes('}));') && lines[i-1].includes('it.exemplos = [];')) {
       endIdx = i;
       break;
   }
}

if (startIdx !== -1 && endIdx !== -1) {
    const pre = lines.slice(0, startIdx).join('\\n');
    const post = lines.slice(endIdx + 1).join('\\n');
    fs.writeFileSync(filePath, pre + '\\n' + newCode + '\\n' + post, 'utf-8');
    console.log("Successfully patched using index slices!");
} else {
    console.error("Could not find start or end.", startIdx, endIdx);
}
