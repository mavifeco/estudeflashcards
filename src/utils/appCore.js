// appCore.js - file purpose: .js code
// src/utils/appCore.js
// Utilitários puros + constantes de domínio usados por hooks e componentes.

export const SK = "flashcards-v1";

export const RATINGS = [
  { key: "fail", label: "Errei!", quality: 0, color: "#ff0008" },
  { key: "hard", label: "Difícil", quality: 2, color: "#ba8404" },
  { key: "good", label: "Média", quality: 4, color: "#259404" },
  { key: "easy", label: "Fácil", quality: 5, color: "#0011ff" },
];

// Intervalos SRS — preenchidos pelo Worker no login via initSrsConfig()
// Não são mais valores fixos expostos no frontend
let _srsIntervals = { fail: 1, hard: 3, good: 5, easy: 7 };
let _masteredThreshold = 3;
let _matureInterval = 21;

/**
 * Chamado uma vez no login com os valores vindos do servidor.
 * Atualiza os parâmetros internos sem expô-los como constantes.
 */
export const initSrsConfig = (cfg) => {
  if (!cfg) return;
  if (cfg.intervals)         _srsIntervals      = { ..._srsIntervals, ...cfg.intervals };
  if (cfg.masteredThreshold) _masteredThreshold = cfg.masteredThreshold;
  if (cfg.matureInterval)    _matureInterval    = cfg.matureInterval;
};

// Mantém a exportação para compatibilidade com código que importa diretamente
// mas agora reflete os valores do servidor
export const FIXED_INTERVALS = new Proxy({}, {
  get: (_t, key) => _srsIntervals[key],
});

export const FILTER_OPTIONS = [
  { key: "novo", label: "Novos" },
  { key: "pendente", label: "Pendentes hoje" },
  { key: "fail", label: "Errei!" },
  { key: "hard", label: "Difícil" },
  { key: "good", label: "Média" },
  { key: "easy", label: "Fácil" },
];

export const FONT_SIZES = [0.72, 0.82, 0.92, 1.02, 1.14];

export const CARD_FIXED_H = 300;
export const HDR_H = 46;
export const FTR_H = 50;

// ==================== UTILITÁRIOS / STORE ====================
export const store = {
  async get(k) {
    try {
      const v = localStorage.getItem(k);
      return v ? { value: v } : null;
    } catch {
      return null;
    }
  },
  async set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (err) {
      if (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED") {
        throw new Error("QUOTA_EXCEEDED");
      }
    }
  },
};

// ==================== DATE HELPERS (YYYY-MM-DD) ====================
export const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const yesterdayLocal = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const addDaysLocal = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const pastDateLocal = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const isDue = (c) => !c.nextReview || c.nextReview <= todayLocal();

export const mkId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

// ==================== CLASSIFICAÇÃO DE CARDS ====================

/**
 * Dominado: marcou "Fácil" pelo menos 3 vezes no histórico.
 * Critério mais exigente e significativo do que interval >= 7.
 */
export const isMastered = (c) => {
  const h = c.reviewHistory || [];
  return h.filter((r) => r.key === "easy").length >= _masteredThreshold;
};

/**
 * Maduro: intervalo atual >= 21 dias.
 * Alinhado com a definição do Anki (mature = interval >= 21).
 * Preditor forte de retenção de longo prazo.
 */
export const isMature = (c) => (c.interval || 0) >= _matureInterval;

// ==================== HTML SAFE OUTPUT ====================
export const safeHtml = (text, applyBold = true) => {
  if (text === null || text === undefined) return "";
  if (typeof text !== 'string') text = String(text);
  if (!text) return "";
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
  if (!applyBold) return escaped.replace(/\*\*([\s\S]+?)\*\*/g, "$1").replace(/\*([^*\n]+?)\*/g, "$1").replace(/\n/g, "<br/>");
  return escaped
    .replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+?)\*/g, "<em>$1</em>")
    .replace(/\n/g, "<br/>");
};

// ==================== SRS / SCHEDULING ====================
export const calculateNextReview = (card, qualityKey) => {
  const days = FIXED_INTERVALS[qualityKey];
  let reps = Number(card.repetitions) || 0;
  if (qualityKey === "fail") {
    reps = 0;
  } else {
    reps++;
  }
  return {
    repetitions: reps,
    interval: days,
    nextReview: addDaysLocal(days),
    reviewHistory: [
      ...(card.reviewHistory || []),
      { date: todayLocal(), key: qualityKey },
    ].slice(-50),
  };
};

export const getNextDays = (_card, qualityKey) => FIXED_INTERVALS[qualityKey];

export const errRate = (c) => {
  const h = c.reviewHistory || [];
  return h.length ? h.filter((r) => r.key === "fail" || r.key === "hard").length / h.length : 0;
};

export const shuffleArray = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export const buildQueue = (pool) => {
  const withRate = pool.map((c) => ({ c, rate: errRate(c) }));
  withRate.sort((a, b) => b.rate - a.rate);
  const groups = {};
  withRate.forEach(({ c, rate }) => {
    const b = Math.floor(rate * 10);
    if (!groups[b]) groups[b] = [];
    groups[b].push(c);
  });
  return Object.keys(groups)
    .sort((a, b) => Number(b) - Number(a))
    .flatMap((k) => shuffleArray(groups[k]));
};

// ==================== PARSER / INPUT CLEANING ====================
export const cleanInput = (text) => {
  return text
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      if (!t) return true;
      if (/^\d+[.)]\s*$/.test(t)) return false;
      if (/^(questão|gabarito|comentário|banca|ano|cargo|prova|fonte|alternativa correta)[:\s]/i.test(t)) return false;
      if (/\d+\s*(alunos?|pessoas?|candidatos?)\s*(acertaram|erraram)/i.test(t)) return false;
      return true;
    })
    .join("\n")
    .replace(/\n{4,}/g, "\n\n")
    .trim();
};

export const parseCards = (text, materia, submateria = "") => {
  if (!text?.trim()) return [];
  const headerRe = /^[*_\s]*(card\s*\d*[:.-]?|frente[:.-]?|verso[:.-]?|\d+[:.)-]\s*)[*_\s]*/i;
  const blocks = text
    .split(/\n[\s]*---[\s]*\n|\n[\s]*---[\s]*$|^[\s]*---[\s]*\n/)
    .map((b) => b.trim())
    .filter((b) => b.length > 15);
  const cards = [];
  for (const block of blocks) {
    const frenteMatch = block.match(/^FRENTE:\s*([\s\S]+?)(?=\n\s*\nVERSO:|$)/im);
    const versoMatch = block.match(/VERSO:\s*([\s\S]+)$/im);
    if (frenteMatch && versoMatch) {
      const front = frenteMatch[1].trim();
      const back = versoMatch[1].trim();
      if (front.length > 10 && back.length > 5) {
        cards.push({ front, back, materia, submateria, id: mkId(), createdAt: new Date().toISOString() });
        continue;
      }
    }
    const lines = block.split("\n").filter((l) => !headerRe.test(l.trim()) && l.trim().length > 0);
    if (lines.length < 2) continue;
    const byP = block
      .replace(/^.*?(frente[:.-]?|pergunta[:.-]?)\s*/im, "")
      .split(/\n\s*\n/)
      .map((p) => p.replace(headerRe, "").trim())
      .filter((p) => p.length > 5);
    if (byP.length >= 2) {
      const front = byP[0];
      const back = byP.slice(1).join("\n\n");
      if (front.length > 10 && back.length > 5) {
        cards.push({ front, back, materia, submateria, id: mkId(), createdAt: new Date().toISOString() });
        continue;
      }
    }
    const vi = lines.findIndex(
      (l, i) => i > 0 && (/^(verso|resposta|gabarito)[:.-]?\s*/i.test(l) || l.trim() === "")
    );
    if (vi > 0) {
      const front = lines.slice(0, vi).join("\n").replace(headerRe, "").trim();
      const back = lines.slice(vi).join("\n").replace(/^(verso|resposta)[:.-]?\s*/im, "").trim();
      if (front.length > 10 && back.length > 5) {
        cards.push({ front, back, materia, submateria, id: mkId(), createdAt: new Date().toISOString() });
        continue;
      }
    }
    const front = lines[0].replace(headerRe, "").trim();
    const back = lines.slice(1).join("\n").trim();
    if (front.length > 10 && back.length > 5)
      cards.push({ front, back, materia, submateria, id: mkId(), createdAt: new Date().toISOString() });
  }
  return cards;
};

// ==================== THEME / STYLE ====================
export const mkC = (mode) => {
  const m = mode === true ? "dark" : mode === false ? "light" : mode || "light";

  if (m === "amoled") {
    return {
      bg: "#000000", surface: "#0a0a08", card: "#111110", versoBack: "#0d0d0b",
      border: "rgba(180,160,100,0.18)", borderStrong: "rgba(200,170,80,0.40)", divider: "rgba(160,140,80,0.12)",
      gold: "#d4a520", goldMid: "#e0b530", goldLight: "#ecc840",
      text: "#f0ebe0", textMid: "#d5ccb8", textDim: "#a89878", textFaint: "#8a7a62",
      green: "#4ade80", red: "#f87171", shadowCard: "0 12px 54px rgba(0,0,0,0.92)",
      inputBg: "#0a0a08", heatmapEmpty: "rgba(160,140,80,0.06)",
    };
  }

  if (m === "dark") {
    return {
      bg: "#1a1a18", surface: "#222220", card: "#2a2a27", versoBack: "#262624",
      border: "rgba(180,160,100,0.18)", borderStrong: "rgba(200,170,80,0.40)", divider: "rgba(160,140,80,0.14)",
      gold: "#d4a520", goldMid: "#e0b530", goldLight: "#ecc840",
      text: "#f0ebe0", textMid: "#d5ccb8", textDim: "#a89878", textFaint: "#8a7a62",
      green: "#4ade80", red: "#f87171", shadowCard: "0 12px 48px rgba(0,0,0,0.70)",
      inputBg: "#1e1e1c", heatmapEmpty: "rgba(160,140,80,0.08)",
    };
  }

  return {
    bg: "#f8f7f4", surface: "#ffffff", card: "#ffffff", versoBack: "#faf9f6",
    border: "rgba(0,0,0,0.13)", borderStrong: "rgba(0,0,0,0.22)", divider: "rgba(0,0,0,0.08)",
    gold: "#9a7209", goldMid: "#b8860b", goldLight: "#d4a520",
    text: "#1a1a1a", textMid: "#3a3a3a", textDim: "#555555", textFaint: "#777777",
    green: "#16a34a", red: "#dc2626", shadowCard: "0 4px 16px rgba(0,0,0,0.10), 0 2px 8px rgba(0,0,0,0.08)",
    inputBg: "#ffffff", heatmapEmpty: "rgba(0,0,0,0.04)",
  };
};

// Fonte dinâmica do FocusMode (card 440px): aproxima por tamanho de texto.
export const focusFontSize = (htmlStr) => {
  const plain = htmlStr ? htmlStr.replace(/<[^>]+>/g, "") : "";
  const len = plain.length;
  if (len < 80) return "1.2rem";
  if (len < 160) return "1.05rem";
  if (len < 280) return "0.92rem";
  if (len < 420) return "0.80rem";
  return "0.70rem";
};
