// src/utils/cardImportExport.js
// Utilitários para importação e exportação de flashcards em CSV e formato Anki (TSV).

import { todayLocal } from "./appCore.js";

/**
 * Escapa uma string para inclusão segura em arquivo CSV segundo RFC 4180.
 */
export function escapeCsvField(val) {
  if (val == null) return "";
  const str = String(val);
  if (str.includes('"') || str.includes(",") || str.includes(";") || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exporta array de cards para formato CSV padrão.
 */
export function exportCardsToCsv(cards = []) {
  const headers = ["Frente", "Verso", "Fundamentação", "Matéria", "Submatéria"];
  const rows = cards.map((c) => [
    escapeCsvField(c.front || ""),
    escapeCsvField(c.back || ""),
    escapeCsvField(c.citation || ""),
    escapeCsvField(c.materia || "Geral"),
    escapeCsvField(c.submateria || ""),
  ].join(","));

  return [headers.join(","), ...rows].join("\r\n");
}

/**
 * Exporta array de cards para formato Anki (separado por tabulação - TSV).
 */
export function exportCardsToAnki(cards = []) {
  // O Anki usa tabulação entre campos e \n entre notas
  return cards
    .map((c) => {
      const front = (c.front || "").replace(/\t/g, " ").replace(/\r?\n/g, "<br>");
      const back = (c.back || "").replace(/\t/g, " ").replace(/\r?\n/g, "<br>");
      const citation = (c.citation || "").replace(/\t/g, " ");
      const materia = (c.materia || "Geral").replace(/\t/g, " ");
      const submateria = (c.submateria || "").replace(/\t/g, " ");
      return `${front}\t${back}\t${citation}\t${materia}\t${submateria}`;
    })
    .join("\r\n");
}

/**
 * Faz parser de uma linha CSV com suporte a aspas duplas escapadas e quebras de linha internas.
 */
function parseCsvLines(text, delimiter = ",") {
  const rows = [];
  let currentRow = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentField += '"';
          i++; // pula aspa dupla escapada
        } else {
          inQuotes = false;
        }
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === delimiter) {
        currentRow.push(currentField);
        currentField = "";
      } else if (char === "\r") {
        if (nextChar === "\n") i++;
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
      } else if (char === "\n") {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
      } else {
        currentField += char;
      }
    }
  }

  if (currentField || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Detecta o melhor delimitador para o texto (vírgula, ponto-e-vírgula ou tab).
 */
function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/)[0] || "";
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;

  if (tabCount > semiCount && tabCount > commaCount) return "\t";
  if (semiCount > commaCount) return ";";
  return ",";
}

/**
 * Normaliza rótulo de cabeçalho para comparação.
 */
function normalizeHeader(h) {
  return String(h || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Importa cards a partir de texto CSV/TSV/Anki.
 * Retorna `{ cards: Card[], errors: string[] }`.
 */
export function parseCardsFromText(text, defaultMateria = "Geral") {
  if (!text || typeof text !== "string") {
    return { cards: [], errors: ["Arquivo vazio ou formato inválido."] };
  }

  const delimiter = detectDelimiter(text);
  const rawRows = parseCsvLines(text.trim(), delimiter);
  if (rawRows.length === 0) {
    return { cards: [], errors: ["Nenhuma linha identificada no arquivo."] };
  }

  // Identifica se a primeira linha é cabeçalho
  const firstRowNorm = rawRows[0].map(normalizeHeader);
  let frontIdx = -1;
  let backIdx = -1;
  let citIdx = -1;
  let matIdx = -1;
  let subIdx = -1;
  let startIndex = 0;

  firstRowNorm.forEach((col, idx) => {
    if (col === "frente" || col === "front" || col === "pergunta" || col === "questao") frontIdx = idx;
    if (col === "verso" || col === "back" || col === "resposta") backIdx = idx;
    if (col === "fundamentacao" || col === "citation" || col === "fonte" || col === "lei") citIdx = idx;
    if (col === "materia" || col === "subject" || col === "disciplina") matIdx = idx;
    if (col === "submateria" || col === "subcat" || col === "assunto" || col === "tema") subIdx = idx;
  });

  const hasHeader = frontIdx !== -1 && backIdx !== -1;
  if (hasHeader) {
    startIndex = 1;
  } else {
    // Ordem padrão posicional: 0 = Frente, 1 = Verso, 2 = Fundamentação, 3 = Matéria, 4 = Submatéria
    frontIdx = 0;
    backIdx = 1;
    citIdx = 2;
    matIdx = 3;
    subIdx = 4;
    startIndex = 0;
  }

  const cards = [];
  const errors = [];
  const today = todayLocal();

  for (let i = startIndex; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row || row.every((c) => !c || !c.trim())) continue;

    const front = (row[frontIdx] || "").trim();
    const back = (row[backIdx] || "").trim();

    if (!front || !back) {
      errors.push(`Linha ${i + 1} ignorada: campo Frente ou Verso em branco.`);
      continue;
    }

    const citation = citIdx >= 0 && row[citIdx] ? row[citIdx].trim() : "";
    const materia = matIdx >= 0 && row[matIdx] && row[matIdx].trim() ? row[matIdx].trim() : defaultMateria;
    const submateria = subIdx >= 0 && row[subIdx] ? row[subIdx].trim() : "";

    const id = `card-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
    cards.push({
      id,
      front,
      back,
      citation,
      materia,
      submateria,
      createdAt: today,
      repetitions: 0,
      interval: 1,
      easeFactor: 2.5,
      nextReview: today,
      reviewHistory: [],
    });
  }

  return { cards, errors };
}

/**
 * Dispara o download de um arquivo de texto no navegador.
 */
export function downloadFile(content, fileName, mimeType = "text/csv;charset=utf-8;") {
  const blob = new Blob(["\uFEFF" + content], { type: mimeType }); // BOM para UTF-8 no Excel
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", fileName);
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
