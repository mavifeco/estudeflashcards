// src/utils/cardImportExport.js
// Utilitários para importação e exportação de flashcards em CSV, formato Anki (TSV) e Pacote de Baralho (JSON).

import { todayLocal, hasCloze } from "./appCore.js";

// Limites de importação para suportar baralhos extensos de concursos com segurança no navegador.
const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_IMPORT_CARDS = 15000;
const MAX_FIELD_LENGTH = 5000;

// Planilhas interpretam campos iniciados por estes caracteres como fórmulas.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function generateUniqueCardId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `card-${crypto.randomUUID()}`;
  }
  return `card-${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Neutraliza CSV injection prefixando campos que o Excel/Sheets trataria como fórmula.
 */
export function neutralizeCsvFormula(val) {
  const str = val == null ? "" : String(val);
  return FORMULA_PREFIX.test(str) ? `'${str}` : str;
}

/**
 * Remove o apóstrofo de proteção inserido por `neutralizeCsvFormula` ao reimportar CSV.
 */
function unneutralizeCsvFormula(val) {
  const str = val == null ? "" : String(val);
  if (str.startsWith("'") && FORMULA_PREFIX.test(str.slice(1))) {
    return str.slice(1);
  }
  return str;
}

function truncateField(value, max = MAX_FIELD_LENGTH) {
  const str = value == null ? "" : String(value);
  return str.length > max ? str.slice(0, max) : str;
}

function textByteLength(text) {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 2;
}

/**
 * Converte HTML básico exportado pelo Anki para o Markdown seguro do EstudeFlashcards.
 */
function ankiHtmlToMarkdown(raw) {
  if (!raw || typeof raw !== "string") return "";
  let s = raw;

  // Quebras de linha e blocos HTML comuns do Anki
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(?:div|p|li|tr|h[1-6])>/gi, "\n");
  s = s.replace(/<li(?:\s[^>]*)?>/gi, "- ");
  s = s.replace(/<(?:div|p|ul|ol|table|tbody|thead|tr|h[1-6])(?:\s[^>]*)?>/gi, "");

  // Ênfase e destaque: <b>/<strong> -> **, <i>/<em> -> *, <mark> -> ==
  s = s.replace(/<(b|strong)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, "**$2**");
  s = s.replace(/<(i|em)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, "*$2*");
  s = s.replace(/<mark(?:\s[^>]*)?>([\s\S]*?)<\/mark>/gi, "==$1==");

  // Remove tags inline puramente visuais do Anki mantendo o texto
  s = s.replace(/<\/?(?:span|font|u|sub|sup|code)(?:\s[^>]*)?>/gi, "");

  // Decodifica entidades HTML básicas geradas pelo Anki
  s = s
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&#x0*27;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");

  return s.replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Escapa uma string para inclusão segura em arquivo CSV segundo RFC 4180.
 * Também neutraliza fórmulas de planilha (CSV injection).
 */
export function escapeCsvField(val) {
  if (val == null) return "";
  const str = neutralizeCsvFormula(val);
  if (str.includes('"') || str.includes(",") || str.includes(";") || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exporta array de cards para formato CSV padrão (incluindo Tags).
 */
export function exportCardsToCsv(cards = []) {
  const headers = ["Frente", "Verso", "Fundamentação", "Matéria", "Submatéria", "Tags"];
  const rows = cards.map((c) => [
    escapeCsvField(c.front || ""),
    escapeCsvField(c.back || ""),
    escapeCsvField(c.citation || ""),
    escapeCsvField(c.materia || "Geral"),
    escapeCsvField(c.submateria || ""),
    escapeCsvField((c.tags || []).join(", ")),
  ].join(","));

  return [headers.join(","), ...rows].join("\r\n");
}

/**
 * Exporta array de cards para formato Anki (separado por tabulação - TSV).
 */
export function exportCardsToAnki(cards = []) {
  // O Anki usa tabulação entre campos e \n entre notas; quebras internas viram <br>
  const normalizeTsvField = (val, convertNewlineToBr = true) => {
    const str = String(val || "").replace(/\t/g, " ");
    return convertNewlineToBr ? str.replace(/\r?\n/g, "<br>") : str.replace(/\r?\n/g, " ");
  };

  return cards
    .map((c) => {
      const front = normalizeTsvField(c.front || "", true);
      const back = normalizeTsvField(c.back || "", true);
      const citation = normalizeTsvField(c.citation || "", true);
      const materia = normalizeTsvField(c.materia || "Geral", false);
      const submateria = normalizeTsvField(c.submateria || "", false);
      const tags = normalizeTsvField((c.tags || []).join(" "), false);
      return `${front}\t${back}\t${citation}\t${materia}\t${submateria}\t${tags}`;
    })
    .join("\r\n");
}

/**
 * Exporta um baralho específico em formato de pacote JSON intercambiável.
 */
export function exportDeckPackage(deckName = "Baralho", cards = []) {
  const pkg = {
    version: "1.0",
    app: "EstudeFlashcards",
    name: deckName,
    exportedAt: new Date().toISOString(),
    totalCards: cards.length,
    cards: cards.map((c) => ({
      front: c.front,
      back: c.back,
      citation: c.citation || "",
      materia: c.materia || deckName,
      submateria: c.submateria || "",
      tags: c.tags || [],
      cardType: c.cardType || (hasCloze(c.front) ? "cloze" : "basic"),
    })),
  };
  return JSON.stringify(pkg, null, 2);
}

/**
 * Importa e valida um pacote de baralho JSON.
 */
export function parseDeckPackage(jsonString) {
  if (typeof jsonString !== "string" || textByteLength(jsonString) > MAX_IMPORT_BYTES) {
    return { valid: false, error: "Pacote muito grande. Limite: 10 MB.", cards: [] };
  }

  try {
    const data = JSON.parse(jsonString);
    if (!data || !Array.isArray(data.cards)) {
      return { valid: false, error: "Formato de pacote de baralho inválido.", cards: [] };
    }
    const today = todayLocal();
    const nowIso = new Date().toISOString();
    const importedCards = data.cards
      .filter((c) => c && c.front && (c.back || hasCloze(String(c.front))))
      .slice(0, MAX_IMPORT_CARDS)
      .map((c) => {
        const front = truncateField(String(c.front).trim());
        const back = truncateField(String(c.back || c.front).trim());
        const cardType = c.cardType || (hasCloze(front) ? "cloze" : "basic");
        return {
          id: generateUniqueCardId(),
          front,
          back,
          citation: c.citation ? truncateField(String(c.citation).trim()) : "",
          materia: c.materia ? truncateField(String(c.materia).trim()) : truncateField(data.name || "Geral"),
          submateria: c.submateria ? truncateField(String(c.submateria).trim()) : "",
          tags: Array.isArray(c.tags) ? c.tags.slice(0, 50).map((tag) => truncateField(String(tag), 80)) : [],
          cardType,
          createdAt: today,
          updatedAt: nowIso,
          repetitions: 0,
          interval: 1,
          lapses: 0,
          easeFactor: 2.5,
          nextReview: today,
          reviewHistory: [],
        };
      });

    return {
      valid: true,
      name: data.name || "Baralho Compartilhado",
      total: importedCards.length,
      cards: importedCards,
    };
  } catch (err) {
    return { valid: false, error: `Erro ao processar JSON: ${err.message}`, cards: [] };
  }
}

/**
 * Extrai diretivas de cabeçalho do Anki moderno (#separator:tab, #html:true, #deck column:N, etc.).
 */
function parseAnkiDirectives(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const directives = {
    separator: null,
    deck: null,
    guidCol: -1,
    notetypeCol: -1,
    deckCol: -1,
    tagsCol: -1,
    columns: null,
  };

  let contentStartLine = 0;
  const directiveRegex = /^#([a-z][a-z0-9 _-]*):(.*)$/i;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      contentStartLine = i + 1;
      continue;
    }
    const match = directiveRegex.exec(trimmed);
    if (!match) break;

    const key = match[1].trim().toLowerCase();
    const val = match[2].trim();

    if (key === "separator") {
      const lower = val.toLowerCase();
      if (lower === "tab" || val === "\\t" || val === "\t") directives.separator = "\t";
      else if (lower === "semicolon" || val === ";") directives.separator = ";";
      else if (lower === "comma" || val === ",") directives.separator = ",";
      else if (lower === "pipe" || val === "|") directives.separator = "|";
      else if (lower === "space") directives.separator = " ";
    } else if (key === "deck") {
      directives.deck = val;
    } else if (key === "guid column") {
      const idx = parseInt(val, 10);
      if (!isNaN(idx) && idx > 0) directives.guidCol = idx - 1;
    } else if (key === "notetype column") {
      const idx = parseInt(val, 10);
      if (!isNaN(idx) && idx > 0) directives.notetypeCol = idx - 1;
    } else if (key === "deck column") {
      const idx = parseInt(val, 10);
      if (!isNaN(idx) && idx > 0) directives.deckCol = idx - 1;
    } else if (key === "tags column") {
      const idx = parseInt(val, 10);
      if (!isNaN(idx) && idx > 0) directives.tagsCol = idx - 1;
    } else if (key === "columns") {
      directives.columns = val;
    }

    contentStartLine = i + 1;
  }

  return {
    directives,
    contentText: lines.slice(contentStartLine).join("\n"),
  };
}

function unwrapTsvCell(cell) {
  if (typeof cell !== "string") return "";
  if (cell.length >= 2 && cell.startsWith('"') && cell.endsWith('"')) {
    return cell.slice(1, -1).replace(/""/g, '"');
  }
  return cell;
}

/**
 * Faz parser de linhas CSV/TSV.
 * Para TSV (`delimiter === "\t"`), evita estado `inQuotes` destrutivo quando há aspas soltas.
 */
function parseCsvLines(text, delimiter = ",") {
  if (delimiter === "\t") {
    return text
      .split(/\r?\n/)
      .filter((line) => line.length > 0)
      .map((line) => line.split("\t").map(unwrapTsvCell));
  }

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
      if (char === '"' && currentField === "") {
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

function countDelimiterOutsideQuotes(line, delim) {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delim) {
      count++;
    }
  }
  return count;
}

/**
 * Detecta o melhor delimitador para o texto (tab, ponto-e-vírgula ou vírgula)
 * analisando as primeiras linhas de conteúdo (fora de aspas).
 */
function detectDelimiter(text) {
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^#[a-z][a-z0-9 _-]*:/i.test(l))
    .slice(0, 5);

  if (sampleLines.length === 0) return ",";

  let tabCount = 0;
  let semiCount = 0;
  let commaCount = 0;

  for (const line of sampleLines) {
    tabCount += (line.match(/\t/g) || []).length;
    semiCount += countDelimiterOutsideQuotes(line, ";");
    commaCount += countDelimiterOutsideQuotes(line, ",");
  }

  if (tabCount > 0 && tabCount >= semiCount && tabCount >= commaCount) return "\t";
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

  if (textByteLength(text) > MAX_IMPORT_BYTES) {
    return { cards: [], errors: ["Arquivo muito grande. Limite: 10 MB por importação."] };
  }

  const { directives, contentText } = parseAnkiDirectives(text);
  const trimmedContent = contentText.trim();
  if (!trimmedContent) {
    return { cards: [], errors: ["Nenhuma linha identificada no arquivo."] };
  }

  const delimiter = directives.separator || detectDelimiter(trimmedContent);
  const rawRows = parseCsvLines(trimmedContent, delimiter);
  if (rawRows.length === 0) {
    return { cards: [], errors: ["Nenhuma linha identificada no arquivo."] };
  }

  const resolvedDefaultMateria = defaultMateria === "Geral" && directives.deck
    ? directives.deck.split("::")[0].trim() || "Geral"
    : defaultMateria;

  // Identifica se a primeira linha (ou #columns:) é cabeçalho
  const headerSource = directives.columns
    ? directives.columns.split(delimiter)
    : rawRows[0];
  const firstRowNorm = headerSource.map(normalizeHeader);
  let frontIdx = -1;
  let backIdx = -1;
  let citIdx = -1;
  let matIdx = -1;
  let subIdx = -1;
  let tagIdx = -1;
  let startIndex = 0;

  firstRowNorm.forEach((col, idx) => {
    if (col === "frente" || col === "front" || col === "pergunta" || col === "questao") frontIdx = idx;
    if (col === "verso" || col === "back" || col === "resposta" || col === "extra") backIdx = idx;
    if (col === "fundamentacao" || col === "citation" || col === "fonte" || col === "lei") citIdx = idx;
    if (col === "materia" || col === "subject" || col === "disciplina" || col === "deck" || col === "baralho") matIdx = idx;
    if (col === "submateria" || col === "subcat" || col === "assunto" || col === "tema") subIdx = idx;
    if (col === "tags" || col === "tag" || col === "etiquetas" || col === "marcadores") tagIdx = idx;
  });

  const hasHeader = frontIdx !== -1 && (backIdx !== -1 || firstRowNorm.includes("cloze"));
  if (hasHeader) {
    startIndex = directives.columns ? 0 : 1;
  } else if (
    directives.deckCol >= 0 ||
    directives.tagsCol >= 0 ||
    directives.notetypeCol >= 0 ||
    directives.guidCol >= 0
  ) {
    // Mapeia colunas explícitas de exportação do Anki moderno sem linha de cabeçalho
    const skip = new Set(
      [directives.guidCol, directives.notetypeCol, directives.deckCol, directives.tagsCol].filter((n) => n >= 0)
    );
    const maxCols = rawRows[0].length;
    const freeCols = [];
    for (let c = 0; c < maxCols; c++) {
      if (!skip.has(c)) freeCols.push(c);
    }
    frontIdx = freeCols[0] ?? 0;
    backIdx = freeCols[1] ?? 1;
    citIdx = freeCols[2] ?? -1;
    subIdx = freeCols[3] ?? -1;
    matIdx = directives.deckCol;
    tagIdx = directives.tagsCol;
    startIndex = 0;
  } else {
    // Ordem padrão posicional: 0 = Frente, 1 = Verso, 2 = Fundamentação, 3 = Matéria, 4 = Submatéria, 5 = Tags
    frontIdx = 0;
    backIdx = 1;
    citIdx = 2;
    matIdx = 3;
    subIdx = 4;
    tagIdx = 5;
    startIndex = 0;
  }

  const cards = [];
  const errors = [];
  const today = todayLocal();
  const nowIso = new Date().toISOString();

  const cleanTextField = (rawVal) => ankiHtmlToMarkdown(unneutralizeCsvFormula(String(rawVal || "").trim()));

  for (let i = startIndex; i < rawRows.length; i++) {
    if (cards.length >= MAX_IMPORT_CARDS) {
      errors.push(`Limite de ${MAX_IMPORT_CARDS} cards por importação atingido; linhas restantes ignoradas.`);
      break;
    }

    const row = rawRows[i];
    if (!row || row.every((c) => !c || !c.trim())) continue;

    const front = truncateField(cleanTextField(row[frontIdx]));
    const rawBack = backIdx >= 0 ? cleanTextField(row[backIdx]) : "";
    const isClozeCard = hasCloze(front);
    const back = truncateField(rawBack || (isClozeCard ? front : ""));

    if (!front || !back) {
      errors.push(`Linha ${i + 1} ignorada: campo Frente ou Verso em branco.`);
      continue;
    }

    const citation = citIdx >= 0 && row[citIdx] ? truncateField(cleanTextField(row[citIdx])) : "";
    let materia = matIdx >= 0 && row[matIdx] && row[matIdx].trim()
      ? truncateField(unneutralizeCsvFormula(row[matIdx].trim()))
      : truncateField(resolvedDefaultMateria);
    let submateria = subIdx >= 0 && row[subIdx] ? truncateField(unneutralizeCsvFormula(row[subIdx].trim())) : "";

    // Se o deck do Anki vier hierárquico (ex: "Direito Constitucional::Remédios") e submateria estiver vazia
    if (!submateria && materia.includes("::")) {
      const parts = materia.split("::").map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        materia = truncateField(parts[0]);
        submateria = truncateField(parts.slice(1).join(" > "));
      }
    }

    const tagsRaw = tagIdx >= 0 && row[tagIdx] ? unneutralizeCsvFormula(row[tagIdx].trim()) : "";
    const tags = tagsRaw
      ? tagsRaw.split(/[,;\s]+/).map((t) => truncateField(t.trim().replace(/^#/, ""), 80)).filter(Boolean).slice(0, 50)
      : [];

    cards.push({
      id: generateUniqueCardId(),
      front,
      back,
      citation,
      materia,
      submateria,
      tags,
      cardType: isClozeCard ? "cloze" : "basic",
      createdAt: today,
      updatedAt: nowIso,
      repetitions: 0,
      interval: 1,
      lapses: 0,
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
