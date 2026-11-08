#!/usr/bin/env node
// ============================================================
// GERADOR DE CHAVES DE ATIVAÇÃO
// Uso: node generate_keys.mjs --type paid --count 10
//      node generate_keys.mjs --type test --count 10
//      node generate_keys.mjs --type dev  --count 1
//
// Saída: chaves formatadas + SQL pronto para colar no D1
// ============================================================

import { randomInt } from "node:crypto";

// Caracteres seguros — sem I, O, 0, 1 para evitar confusão
const SAFE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateKey() {
  // Gera 6 blocos de 5 caracteres: XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX
  // Total: 30 chars sem traços, 35 com traços.
  // Usa CSPRNG (randomInt) para evitar previsibilidade de chaves.
  const blocks = Array.from({ length: 6 }, () =>
    Array.from({ length: 5 }, () =>
      SAFE_CHARS[randomInt(SAFE_CHARS.length)]
    ).join("")
  );
  return blocks.join("-");
}

// Lê os argumentos da linha de comando
const args = process.argv.slice(2);
const typeIndex = args.indexOf("--type");
const countIndex = args.indexOf("--count");

const type = typeIndex !== -1 ? args[typeIndex + 1] : "paid";
const count = countIndex !== -1 ? parseInt(args[countIndex + 1], 10) : 1;

const validTypes = ["dev", "test", "paid", "free"];
if (!validTypes.includes(type)) {
  console.error(`Tipo inválido: "${type}". Use: dev | test | paid | free`);
  process.exit(1);
}

if (isNaN(count) || count < 1 || count > 500) {
  console.error("Quantidade inválida. Use um número entre 1 e 500.");
  process.exit(1);
}

// Gera as chaves
const keys = Array.from({ length: count }, generateKey);

console.log("\n========================================");
console.log(`  ${count} chave(s) do tipo: ${type.toUpperCase()}`);
console.log("========================================\n");

// Exibe as chaves formatadas
keys.forEach((k, i) => {
  console.log(`  [${String(i + 1).padStart(3, "0")}]  ${k}`);
});

// Exibe o SQL para colar no D1
console.log("\n----------------------------------------");
console.log("  SQL para colar no Console do D1:");
console.log("----------------------------------------\n");

keys.forEach((k) => {
  console.log(`INSERT OR IGNORE INTO activation_keys (key, type) VALUES ('${k}', '${type}');`);
});

console.log(`\n✓ ${count} chave(s) gerada(s). Cole os INSERTs no painel D1.\n`);
