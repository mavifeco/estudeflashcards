// src/utils/appCore.js
// Utilitários puros + constantes de domínio usados por hooks e componentes.

import { getMasteredThreshold, getMatureInterval, initSrsConfig } from "./srsConfig.js";
import katex from "katex";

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

// ==================== HTML SAFE OUTPUT COM SUPORTE A KATEX ====================
export const safeHtml = (text, applyBold = true) => {
  if (text === null || text === undefined) return "";
  if (typeof text !== "string") text = String(text);
  if (!text) return "";

  const mathTokens = [];
  let processed = text;

  // Extrai fórmulas matemáticas antes do escape HTML para preservar sintaxe TeX
  if (text.includes("$")) {
    // 1. Bloco de fórmula: $$...$$
    processed = processed.replace(/\$\$([\s\S]+?)\$\$/g, (_, math) => {
      const idx = mathTokens.length;
      mathTokens.push({ math: math.trim(), display: true });
      return `___KATEX_TOKEN_${idx}___`;
    });

    // 2. Inline math: $...$ (sem espaços nas pontas para evitar falsos positivos como preços)
    processed = processed.replace(/(?<!\\)\$([^$\n]+?)\$(?!\$)/g, (_, math) => {
      const trimmed = math.trim();
      if (!trimmed) return `$${math}$`;
      const idx = mathTokens.length;
      mathTokens.push({ math: trimmed, display: false });
      return `___KATEX_TOKEN_${idx}___`;
    });
  }

  const escaped = processed
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");

  let html = !applyBold
    ? escaped.replace(/\*\*([\s\S]+?)\*\*/g, "$1").replace(/\*([^*\n]+?)\*/g, "$1").replace(/\n/g, "<br/>")
    : escaped
        .replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*\n]+?)\*/g, "<em>$1</em>")
        .replace(/\n/g, "<br/>");

  // Reinsere as fórmulas renderizadas via KaTeX com contêiner mobile horizontal seguro
  if (mathTokens.length > 0) {
    html = html.replace(/___KATEX_TOKEN_(\d+)___/g, (_, idxStr) => {
      const token = mathTokens[Number(idxStr)];
      if (!token) return "";
      try {
        const rendered = katex.renderToString(token.math, {
          displayMode: token.display,
          throwOnError: false,
        });

        if (token.display) {
          return `<div class="katex-display-wrapper" style="overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%;margin:8px 0;text-align:center;">${rendered}</div>`;
        }
        return `<span class="katex-inline-wrapper" style="overflow-x:auto;-webkit-overflow-scrolling:touch;display:inline-block;vertical-align:middle;max-width:100%;">${rendered}</span>`;
      } catch {
        return token.display ? `$$${token.math}$$` : `$${token.math}$`;
      }
    });
  }

  return html;
};

// ==================== SRS / SCHEDULING (SM-2 PROGRESSIVO) ====================

/**
 * Calcula o agendamento de repetição espaçada (SM-2 simplificado e progressivo).
 * Cada acerto consecutivo expande o intervalo com base no histórico de repetições
 * e no fator de facilidade (easeFactor), evitando a sobrecarga de revisões.
 */
export const calculateSrsSchedule = (card, qualityKey) => {
  const currentReps = Number(card?.repetitions) || 0;
  const currentInterval = Number(card?.interval) || 0;
  const currentEase = typeof card?.easeFactor === "number" && !isNaN(card.easeFactor) && card.easeFactor >= 1.3
    ? card.easeFactor
    : 2.5;

  let newReps = currentReps;
  let newInterval = 1;
  let newEase = currentEase;

  if (qualityKey === "fail") {
    // Erro zera a sequência de repetições consecutivas e reduz a facilidade
    newReps = 0;
    newInterval = 1;
    newEase = Math.max(1.3, Number((currentEase - 0.2).toFixed(2)));
  } else if (qualityKey === "hard") {
    // Difícil: avanço conservador e penalização leve no easeFactor
    newEase = Math.max(1.3, Number((currentEase - 0.15).toFixed(2)));
    if (currentReps === 0) {
      newInterval = 1;
      newReps = 1;
    } else if (currentReps === 1) {
      newInterval = 2;
      newReps = 2;
    } else {
      newInterval = Math.max(currentInterval + 1, Math.round(currentInterval * 1.2));
      newReps = currentReps + 1;
    }
  } else if (qualityKey === "good") {
    // Bom: progressão padrão do SM-2
    if (currentReps === 0) {
      newInterval = 2;
      newReps = 1;
    } else if (currentReps === 1) {
      newInterval = 5;
      newReps = 2;
    } else {
      newInterval = Math.max(currentInterval + 2, Math.round(currentInterval * newEase));
      newReps = currentReps + 1;
    }
  } else if (qualityKey === "easy") {
    // Fácil: bônus de intervalo e acréscimo no easeFactor
    newEase = Math.min(3.0, Number((currentEase + 0.15).toFixed(2)));
    if (currentReps === 0) {
      newInterval = 4;
      newReps = 1;
    } else if (currentReps === 1) {
      newInterval = 8;
      newReps = 2;
    } else {
      newInterval = Math.max(currentInterval + 3, Math.round(currentInterval * newEase * 1.3));
      newReps = currentReps + 1;
    }
  }

  // Teto máximo de intervalo (365 dias)
  newInterval = Math.min(365, newInterval);

  return {
    repetitions: newReps,
    interval: newInterval,
    easeFactor: newEase,
    days: newInterval,
  };
};

export const calculateNextReview = (card, qualityKey) => {
  const schedule = calculateSrsSchedule(card, qualityKey);
  return {
    repetitions: schedule.repetitions,
    interval: schedule.interval,
    easeFactor: schedule.easeFactor,
    nextReview: addDaysLocal(schedule.days),
    reviewHistory: [
      ...(card?.reviewHistory || []),
      { date: todayLocal(), key: qualityKey },
    ].slice(-50),
  };
};

export const getNextDays = (card, qualityKey) => calculateSrsSchedule(card, qualityKey).days;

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
      green: "#4ade80", red: "#f87171",
      shadowSm: "0 0 0 1px rgba(200,180,120,0.15), 0 1px 3px rgba(0,0,0,0.80)",
      shadowCard: "0 0 0 1px rgba(200,180,120,0.22), 0 12px 48px rgba(0,0,0,0.95)",
      shadowRaised: "0 0 0 1px rgba(200,180,120,0.30), 0 20px 60px rgba(0,0,0,0.98)",
      shadowHover: "0 0 0 1px rgba(212,165,32,0.60), 0 12px 36px rgba(212,165,32,0.18)",
      inputBg: "#0a0a08", heatmapEmpty: "rgba(160,140,80,0.06)",
    };
  }

  if (m === "dark") {
    return {
      bg: "#1a1a18", surface: "#222220", card: "#2a2a27", versoBack: "#262624",
      border: "rgba(180,160,100,0.18)", borderStrong: "rgba(200,170,80,0.40)", divider: "rgba(160,140,80,0.14)",
      gold: "#d4a520", goldMid: "#e0b530", goldLight: "#ecc840",
      text: "#f0ebe0", textMid: "#d5ccb8", textDim: "#b0a288", textFaint: "#9c8e76",
      green: "#4ade80", red: "#f87171",
      shadowSm: "0 0 0 1px rgba(255,255,255,0.06), 0 1px 2px rgba(0,0,0,0.40)",
      shadowCard: "0 0 0 1px rgba(255,255,255,0.08), 0 8px 32px rgba(0,0,0,0.55)",
      shadowRaised: "0 0 0 1px rgba(255,255,255,0.12), 0 16px 40px rgba(0,0,0,0.70)",
      shadowHover: "0 0 0 1px rgba(212,165,32,0.45), 0 8px 28px rgba(0,0,0,0.65)",
      inputBg: "#1e1e1c", heatmapEmpty: "rgba(160,140,80,0.08)",
    };
  }

  return {
    bg: "#f8f7f4", surface: "#ffffff", card: "#ffffff", versoBack: "#faf9f6",
    border: "rgba(0,0,0,0.10)", borderStrong: "rgba(0,0,0,0.22)", divider: "rgba(0,0,0,0.06)",
    gold: "#9a7209", goldMid: "#b8860b", goldLight: "#d4a520",
    text: "#1a1208", textMid: "#3d352b", textDim: "#54493b", textFaint: "#6e6252",
    green: "#1b753b", red: "#c53030",
    shadowSm: "0 0 0 1px rgba(0,0,0,0.05), 0 1px 2px rgba(0,0,0,0.04)",
    shadowCard: "0 0 0 1px rgba(0,0,0,0.07), 0 1px 3px rgba(0,0,0,0.04), 0 8px 24px -4px rgba(0,0,0,0.07)",
    shadowRaised: "0 0 0 1px rgba(0,0,0,0.08), 0 4px 12px -2px rgba(0,0,0,0.06), 0 16px 36px -6px rgba(0,0,0,0.10)",
    shadowHover: "0 0 0 1px rgba(184,134,11,0.35), 0 4px 14px rgba(184,134,11,0.12), 0 14px 28px -4px rgba(0,0,0,0.09)",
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
