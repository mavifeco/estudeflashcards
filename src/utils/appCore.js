// src/utils/appCore.js
// Utilitários puros + constantes de domínio usados por hooks e componentes.

import { getInterval, getMasteredThreshold, getMatureInterval, initSrsConfig } from "./srsConfig.js";

// Re-export initSrsConfig for backward compatibility
export { initSrsConfig };

export const SK = "flashcards-v1";

export const RATINGS = [
  { key: "fail", label: "Errei!", quality: 0, color: "#ff0008" },
  { key: "hard", label: "Difícil", quality: 2, color: "#ba8404" },
  { key: "good", label: "Média", quality: 4, color: "#259404" },
  { key: "easy", label: "Fácil", quality: 5, color: "#0011ff" },
];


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
const formatLocalDate = (d) => {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const todayLocal = () => formatLocalDate(new Date());

export const yesterdayLocal = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return formatLocalDate(d);
};

export const addDaysLocal = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return formatLocalDate(d);
};

export const pastDateLocal = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return formatLocalDate(d);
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
  return h.filter((r) => r.key === "easy").length >= getMasteredThreshold();
};

/**
 * Maduro: intervalo atual >= 21 dias.
 * Alinhado com a definição do Anki (mature = interval >= 21).
 * Preditor forte de retenção de longo prazo.
 */
export const isMature = (c) => (c.interval || 0) >= getMatureInterval();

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
  const days = getInterval(qualityKey);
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

export const getNextDays = (_card, qualityKey) => getInterval(qualityKey);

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


// ==================== THEME / STYLE ====================
export const mkC = (mode) => {
  const m = mode === true ? "dark" : mode === false ? "light" : mode || "light";

  if (m === "amoled") {
    return {
      bg: "#000000", surface: "#0a0a08", card: "#111110", versoBack: "#0d0d0b",
      border: "rgba(180,160,100,0.18)", borderStrong: "rgba(200,170,80,0.40)", divider: "rgba(160,140,80,0.12)",
      gold: "#d4a520", goldMid: "#e0b530", goldLight: "#ecc840",
      text: "#f0ebe0", textMid: "#d5ccb8", textDim: "#b0a288", textFaint: "#9c8e76",
      green: "#4ade80", red: "#f87171", shadowCard: "0 12px 54px rgba(0,0,0,0.92)",
      inputBg: "#0a0a08", heatmapEmpty: "rgba(160,140,80,0.06)",
    };
  }

  if (m === "dark") {
    return {
      bg: "#1a1a18", surface: "#222220", card: "#2a2a27", versoBack: "#262624",
      border: "rgba(180,160,100,0.18)", borderStrong: "rgba(200,170,80,0.40)", divider: "rgba(160,140,80,0.14)",
      gold: "#d4a520", goldMid: "#e0b530", goldLight: "#ecc840",
      text: "#f0ebe0", textMid: "#d5ccb8", textDim: "#b0a288", textFaint: "#9c8e76",
      green: "#4ade80", red: "#f87171", shadowCard: "0 8px 32px rgba(0,0,0,0.60)",
      inputBg: "#1e1e1c", heatmapEmpty: "rgba(160,140,80,0.08)",
    };
  }

  return {
    bg: "#f8f7f4", surface: "#ffffff", card: "#ffffff", versoBack: "#faf9f6",
    border: "rgba(0,0,0,0.12)", borderStrong: "rgba(0,0,0,0.22)", divider: "rgba(0,0,0,0.08)",
    gold: "#9a7209", goldMid: "#b8860b", goldLight: "#d4a520",
    text: "#1a1208", textMid: "#3d352b", textDim: "#54493b", textFaint: "#6e6252",
    green: "#1b753b", red: "#c53030", shadowCard: "0 1px 2px rgba(0,0,0,0.04), 0 8px 24px rgba(0,0,0,0.06)",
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
