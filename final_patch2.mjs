import fs from 'fs';

const filePath = 'functions/api/explain.js';
let content = fs.readFileSync(filePath, 'utf-8');

const regex = /const allDispositivos = result\.map\(it => it\.dispositivo\);[\s\S]*?\} catch \(pipeErr\) \{/g;

const replacement = \`const allDispositivos = result.map(it => it.dispositivo);
          
          const EXAMPLES_CONCURRENCY_LIMIT = 3;

          async function runInBatches(items, limit, worker) {
            for (let i = 0; i < items.length; i += limit) {
              const batch = items.slice(i, i + limit);
              if (isDev) console.log(\\\`[explain] stage: "examples-batch" fromIndex: \${i} toIndex: \${i + batch.length - 1} batchSize: \${batch.length}\\\`);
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
                  // Usa runStage por possuir a cadeia completa de failovers
                  let exResult = await runStage("examples", msgs, context.env, logs, requestState, { requiresJson: true });
                  if (!Array.isArray(exResult)) exResult = [];
                  const validEx = validateExamplesAgainstSpec(exResult, spec);
                  it.exemplos = validEx.length > 0 ? validEx : [];
              } catch (e) {
                  console.error(\\\`[explain] Erro ao gerar exemplos para dispositivo \${i}:\\\`, e.message);
                  it.exemplos = [];
              }
          });

        } catch (pipeErr) {\`;

if (content.match(regex)) {
    content = content.replace(regex, replacement);
    fs.writeFileSync(filePath, content, 'utf-8');
    console.log("Successfully replaced the loop using regex boundaries!");
} else {
    console.log("Regex match failed.");
}
