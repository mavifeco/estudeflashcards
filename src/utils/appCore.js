// src/utils/appCore.js
// Utilitários puros + constantes de domínio usados por hooks e componentes.

import {
  getInterval,
  getSecondInterval,
  getMaxInterval,
  getMasteredThreshold,
  getMasteredMinInterval,
  getMasteredMinEase,
  getMatureInterval,
  getLeechThreshold,
  initSrsConfig,
} from "./srsConfig.js";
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

export const addDaysLocal = (n, baseDateStr) => {
  const baseMs = parseYmdUtc(baseDateStr);
  if (baseMs !== null) {
    const d = new Date(baseMs);
    d.setUTCDate(d.getUTCDate() + n);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }
  const d = new Date();
  d.setDate(d.getDate() + n);
  return formatLocalDate(d);
};

export const pastDateLocal = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return formatLocalDate(d);
};

const parseYmdUtc = (str) => {
  if (typeof str !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

const diffDaysLocal = (fromStr, toStr) => {
  const a = parseYmdUtc(fromStr);
  const b = parseYmdUtc(toStr);
  if (a === null || b === null) return 0;
  return Math.round((b - a) / 86400000);
};

export const isDue = (c) => !c.nextReview || c.nextReview <= todayLocal();

export const mkId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${Date.now()}-${crypto.randomUUID()}`;
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2, 6)}`;
};

// ==================== CLASSIFICAÇÃO DE CARDS ====================

/**
 * Dominado: exige repetição mínima (>= 3), intervalo mínimo (>= 14 dias)
 * e fator de facilidade saudável (>= 2.0), evitando falso domínio em cards errados recentemente.
 */
export const isMastered = (c) => {
  if (!c) return false;
  const reps = Number(c.repetitions) || 0;
  const interval = Number(c.interval) || 0;
  const ease = typeof c.easeFactor === "number" && !isNaN(c.easeFactor) ? c.easeFactor : 2.5;
  return (
    reps >= getMasteredThreshold() &&
    interval >= getMasteredMinInterval() &&
    ease >= getMasteredMinEase()
  );
};

/**
 * Maduro: intervalo atual >= 21 dias.
 * Alinhado com a definição do Anki (mature = interval >= 21).
 * Preditor forte de retenção de longo prazo.
 */
export const isMature = (c) => (c?.interval || 0) >= getMatureInterval();

/**
 * Sanguessuga (Leech): card com falhas recorrentes (>= 6 lapsos ou >= 6 avaliações "fail").
 */
export const isLeech = (c) => {
  if (!c) return false;
  const threshold = getLeechThreshold();
  if ((Number(c.lapses) || 0) >= threshold) return true;
  const failCount = (c.reviewHistory || []).filter((r) => r.key === "fail").length;
  return failCount >= threshold;
};

// ==================== CLOZE & HTML SAFE OUTPUT COM KATEX ====================

const CLOZE_REGEX = /\{\{c(\d+)::((?:(?!\}\}|::)[\s\S])+?)(?:::((?:(?!\}\})[\s\S])*?))?\}\}/i;
const CLOZE_GLOBAL_REGEX = /\{\{c(\d+)::((?:(?!\}\}|::)[\s\S])+?)(?:::((?:(?!\}\})[\s\S])*?))?\}\}/gi;

export const hasCloze = (text) => typeof text === "string" && CLOZE_REGEX.test(text);

const escapeHtmlStr = (str) =>
  str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");

const formatEscapedText = (rawText, applyBold, markTokens) => {
  const escaped = escapeHtmlStr(rawText);
  let html = !applyBold
    ? escaped.replace(/\*\*([\s\S]+?)\*\*/g, "$1").replace(/\*([^*\n]+?)\*/g, "$1")
    : escaped
        .replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*\n]+?)\*/g, "<em>$1</em>");

  html = html
    .replace(/==((?:(?!==)[\s\S])+?)==/g, '<mark class="fc-mark">$1</mark>')
    .replace(/\n/g, "<br/>");

  if (markTokens && markTokens.length > 0) {
    html = html.replace(/___FC_MARK_TOKEN_(\d+)___/g, (_, idxStr) => {
      const inner = markTokens[Number(idxStr)];
      if (inner === undefined) return "";
      const formattedInner = formatEscapedText(inner, applyBold, null);
      return `<mark class="fc-mark">${formattedInner}</mark>`;
    });
  }

  return html;
};

export const safeHtml = (text, optionsOrApplyBold = true) => {
  if (text === null || text === undefined) return "";
  if (typeof text !== "string") text = String(text);
  if (!text) return "";

  const opts = typeof optionsOrApplyBold === "boolean"
    ? { applyBold: optionsOrApplyBold, clozeMode: null, activeCloze: 1 }
    : {
        applyBold: optionsOrApplyBold?.applyBold ?? true,
        clozeMode: optionsOrApplyBold?.clozeMode ?? null,
        activeCloze: optionsOrApplyBold?.activeCloze ?? 1,
      };

  const mathTokens = [];
  const markTokens = [];
  const clozeTokens = [];
  let processed = text;

  // 1. Extrai fórmulas matemáticas antes do escape HTML para preservar sintaxe TeX
  if (processed.includes("$")) {
    // 1a. Bloco de fórmula: $$...$$
    processed = processed.replace(/\$\$([\s\S]+?)\$\$/g, (_, math) => {
      const idx = mathTokens.length;
      mathTokens.push({ math: math.trim(), display: true });
      return `___KATEX_TOKEN_${idx}___`;
    });

    // 1b. Inline math: $...$ (impede captura de preços como "R$ 100 a R$ 500" ou "$ 100 a $ 500")
    processed = processed.replace(/(?<![\\a-zA-ZÀ-ÿ])\$(?!\$|\s)([^$\n]*?(?<![\\\s]))\$(?!\$|\d)/g, (_, math) => {
      const trimmed = math.trim();
      if (!trimmed) return `$${math}$`;
      const idx = mathTokens.length;
      mathTokens.push({ math: trimmed, display: false });
      return `___KATEX_TOKEN_${idx}___`;
    });
  }

  // 2. Extrai pares seguros de <mark>...</mark> para converter em <mark class="fc-mark"> após escape
  if (processed.toLowerCase().includes("<mark")) {
    processed = processed.replace(/<mark(?:\s+class=["']fc-mark["'])?>([\s\S]*?)<\/mark>/gi, (_, inner) => {
      const idx = markTokens.length;
      markTokens.push(inner);
      return `___FC_MARK_TOKEN_${idx}___`;
    });
  }

  // 3. Extrai Cloze {{c1::resposta}} / {{c1::resposta::dica}} quando clozeMode ativo
  if (opts.clozeMode === "front" || opts.clozeMode === "back") {
    processed = processed.replace(CLOZE_GLOBAL_REGEX, (_, numStr, answer, hint) => {
      const idx = clozeTokens.length;
      clozeTokens.push({
        num: Number(numStr),
        answer,
        hint: hint !== undefined ? hint.trim() : "",
      });
      return `___FC_CLOZE_TOKEN_${idx}___`;
    });
  }

  let html = formatEscapedText(processed, opts.applyBold, markTokens);

  // 4. Reinsere tokens Cloze com escape/formatação segura
  if (clozeTokens.length > 0) {
    const isAll = opts.activeCloze === "all" || opts.activeCloze === null;
    const desiredNum = isAll ? null : (Number(opts.activeCloze) || 1);
    const hasDesired = !isAll && clozeTokens.some((t) => t.num === desiredNum);
    const targetNum = isAll ? null : (hasDesired ? desiredNum : clozeTokens[0].num);

    html = html.replace(/___FC_CLOZE_TOKEN_(\d+)___/g, (_, idxStr) => {
      const token = clozeTokens[Number(idxStr)];
      if (!token) return "";
      const isTarget = isAll || token.num === targetNum;
      const formattedAnswer = formatEscapedText(token.answer, opts.applyBold, markTokens);

      if (opts.clozeMode === "front") {
        if (!isTarget) return formattedAnswer;
        const blankText = token.hint ? escapeHtmlStr(token.hint) : "...";
        return `<span class="fc-cloze-blank">[${blankText}]</span>`;
      }

      // clozeMode === "back"
      if (!isTarget) return formattedAnswer;
      return `<strong class="fc-cloze-reveal">${formattedAnswer}</strong>`;
    });
  }

  // 5. Reinsere fórmulas renderizadas via KaTeX com contêiner mobile horizontal seguro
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

// ==================== SRS / SCHEDULING (SM-2 EVOLUÍDO) ====================

const VALID_RATING_KEYS = new Set(["fail", "hard", "good", "easy"]);

/**
 * Calcula o agendamento de repetição espaçada (SM-2 progressivo com recuperação de ease,
 * bônus por atraso real, rastreamento de lapsos e teto opcional por data de prova).
 */
export const calculateSrsSchedule = (card, qualityKey, options = {}) => {
  const currentReps = Math.max(0, Number(card?.repetitions) || 0);
  const currentInterval = Math.max(0, Number(card?.interval) || 0);
  const currentLapses = Math.max(0, Number(card?.lapses) || 0);
  const currentEase = typeof card?.easeFactor === "number" && !isNaN(card.easeFactor) && card.easeFactor >= 1.3
    ? card.easeFactor
    : 2.5;

  if (!VALID_RATING_KEYS.has(qualityKey)) {
    return {
      repetitions: currentReps,
      interval: currentInterval,
      easeFactor: currentEase,
      lapses: currentLapses,
      days: Math.max(1, currentInterval),
      requeueInSession: false,
      invalid: true,
    };
  }

  const todayStr = options.today || todayLocal();
  const overdueDays = typeof options.overdueDays === "number"
    ? Math.max(0, options.overdueDays)
    : (currentReps >= 1 && card?.nextReview ? Math.max(0, diffDaysLocal(card.nextReview, todayStr)) : 0);

  let newReps = currentReps;
  let newInterval = 1;
  let newEase = currentEase;
  let newLapses = currentLapses;
  let requeueInSession = false;

  if (qualityKey === "fail") {
    // Erro zera sequência, incrementa lapsos, sinaliza reforço na sessão e reduz facilidade
    newReps = 0;
    newInterval = Math.max(1, Number(getInterval("fail")) || 1);
    newEase = Math.max(1.3, Number((currentEase - 0.2).toFixed(2)));
    newLapses = currentLapses + 1;
    requeueInSession = true;
  } else if (qualityKey === "hard") {
    // Difícil: card inédito permanece em reps=0; penalização leve no easeFactor
    newEase = Math.max(1.3, Number((currentEase - 0.15).toFixed(2)));
    if (currentReps === 0) {
      newReps = 0;
      newInterval = Math.max(1, Number(getInterval("hard")) || 1);
    } else if (currentReps === 1) {
      const baseHard = Math.max(1, Number(getSecondInterval("hard")) || 2);
      newReps = 2;
      newInterval = overdueDays > 0
        ? Math.max(baseHard, Math.round((currentInterval + Math.floor(overdueDays * 0.25)) * 1.2))
        : baseHard;
    } else {
      const effectiveInterval = currentInterval + Math.floor(overdueDays * 0.25);
      newInterval = Math.max(currentInterval + 1, Math.round(effectiveInterval * 1.2));
      newReps = currentReps + 1;
    }
  } else if (qualityKey === "good") {
    // Bom: recupera easeFactor gradualmente quando < 2.5 (previne Ease Hell)
    newEase = currentEase < 2.5
      ? Math.min(2.5, Number((currentEase + 0.05).toFixed(2)))
      : currentEase;

    if (currentReps === 0) {
      newInterval = Math.max(1, Number(getInterval("good")) || 2);
      newReps = 1;
    } else if (currentReps === 1) {
      const baseGood = Math.max(1, Number(getSecondInterval("good")) || 5);
      newReps = 2;
      newInterval = overdueDays > 0
        ? Math.max(baseGood, Math.round((currentInterval + Math.floor(overdueDays * 0.5)) * newEase))
        : baseGood;
    } else {
      const effectiveInterval = currentInterval + Math.floor(overdueDays * 0.5);
      newInterval = Math.max(currentInterval + 2, Math.round(effectiveInterval * newEase));
      newReps = currentReps + 1;
    }
  } else if (qualityKey === "easy") {
    // Fácil: bônus completo pelo atraso + acréscimo no easeFactor até 3.0
    newEase = Math.min(3.0, Number((currentEase + 0.15).toFixed(2)));
    if (currentReps === 0) {
      newInterval = Math.max(1, Number(getInterval("easy")) || 4);
      newReps = 1;
    } else if (currentReps === 1) {
      const baseEasy = Math.max(1, Number(getSecondInterval("easy")) || 8);
      newReps = 2;
      newInterval = overdueDays > 0
        ? Math.max(baseEasy, Math.round((currentInterval + overdueDays) * newEase * 1.3))
        : baseEasy;
    } else {
      const effectiveInterval = currentInterval + overdueDays;
      newInterval = Math.max(currentInterval + 3, Math.round(effectiveInterval * newEase * 1.3));
      newReps = currentReps + 1;
    }
  }

  // Teto máximo configurável (padrão 365 dias) e compressão pré-edital por examDate
  const maxInt = Math.max(1, Number(options.maxInterval) || getMaxInterval() || 365);
  newInterval = Math.min(maxInt, newInterval);

  if (options.examDate) {
    const daysUntilExam = diffDaysLocal(todayStr, options.examDate);
    if (daysUntilExam >= 1) {
      newInterval = Math.min(newInterval, daysUntilExam);
    }
  }

  return {
    repetitions: newReps,
    interval: newInterval,
    easeFactor: newEase,
    lapses: newLapses,
    days: newInterval,
    requeueInSession,
  };
};

export const calculateNextReview = (card, qualityKey, options = {}) => {
  const schedule = calculateSrsSchedule(card, qualityKey, options);
  if (schedule.invalid) {
    return {
      repetitions: schedule.repetitions,
      interval: schedule.interval,
      easeFactor: schedule.easeFactor,
      lapses: schedule.lapses,
      nextReview: card?.nextReview ?? null,
      reviewHistory: [...(card?.reviewHistory || [])].slice(-50),
    };
  }
  const todayStr = options.today || todayLocal();
  return {
    repetitions: schedule.repetitions,
    interval: schedule.interval,
    easeFactor: schedule.easeFactor,
    lapses: schedule.lapses,
    nextReview: addDaysLocal(schedule.days, todayStr),
    reviewHistory: [
      ...(card?.reviewHistory || []),
      { date: todayStr, key: qualityKey },
    ].slice(-50),
  };
};

export const getNextDays = (card, qualityKey, options = {}) => calculateSrsSchedule(card, qualityKey, options).days;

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

const isUnseenCard = (c) => !(c?.reviewHistory?.length > 0) && (Number(c?.repetitions) || 0) === 0;

export const buildQueue = (pool, options = {}) => {
  if (!Array.isArray(pool) || pool.length === 0) return [];
  const todayStr = options.today || todayLocal();

  const reviewCards = [];
  const newCards = [];

  for (const c of pool) {
    if (isUnseenCard(c)) {
      newCards.push(c);
    } else {
      reviewCards.push(c);
    }
  }

  // Agrupa revisões por prioridade combinada (taxa de erro + dias de atraso)
  const groups = {};
  for (const c of reviewCards) {
    const rate = errRate(c);
    const overdueDays = c.nextReview ? Math.max(0, diffDaysLocal(c.nextReview, todayStr)) : 0;
    const priorityScore = rate * 10 + Math.min(overdueDays, 60) * 0.5;
    const bucket = Math.floor(priorityScore * 2);
    if (!groups[bucket]) groups[bucket] = [];
    groups[bucket].push(c);
  }

  const orderedReviews = Object.keys(groups)
    .sort((a, b) => Number(b) - Number(a))
    .flatMap((k) => shuffleArray(groups[k]));

  const shuffledNew = options.shuffleNew === false ? newCards.slice() : shuffleArray(newCards);
  const limitedNew = typeof options.maxNewCards === "number" && options.maxNewCards >= 0
    ? shuffledNew.slice(0, options.maxNewCards)
    : shuffledNew;

  if (options.newCardsOrder === "before") {
    return [...limitedNew, ...orderedReviews];
  }
  return [...orderedReviews, ...limitedNew];
};

// ==================== BARALHO INICIAL CURADO (CONCURSOS PÚBLICOS) ====================

export const STARTER_DECK = [
  {
    id: "starter-const-1",
    front: "Quais são as **4 cláusulas pétreas** expressas na Constituição Federal de 1988 (Art. 60, § 4º)?",
    back: "Não será objeto de deliberação a proposta de emenda tendente a abolir:\n1. A **forma federativa** de Estado;\n2. O **voto direto, secreto, universal e periódico**;\n3. A **separação dos Poderes**;\n4. Os **direitos e garantias individuais**.",
    citation: "Art. 60, § 4º, incisos I a IV, da CF/88",
    materia: "Direito Constitucional",
    submateria: "Poder Constituinte",
    tags: ["cf88", "clausulas-petreas", "essencial"],
    cardType: "basic",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
  {
    id: "starter-const-2",
    front: "O direito de requerer **mandado de segurança** extinguir-se-á decorridos {{c1::120 dias::prazo decadencial}}, contados da ciência, pelo interessado, do ato impugnado.",
    back: "**120 dias** — Trata-se de prazo ==decadencial== (não se suspende nem se interrompe). Escoado o prazo, ainda cabem as vias ordinárias.",
    citation: "Art. 23 da Lei nº 12.016/2009",
    materia: "Direito Constitucional",
    submateria: "Remédios Constitucionais",
    tags: ["lei-seca", "prazos", "mandado-de-seguranca"],
    cardType: "cloze",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
  {
    id: "starter-const-3",
    front: "Julgue (Certo ou Errado): A casa é asilo inviolável do indivíduo, podendo a polícia nela ingressar, durante a noite, sem consentimento do morador, mediante prévia determinação judicial.",
    back: "**ERRADO.** Durante a **noite**, o ingresso sem consentimento só é permitido em **flagrante delito ou desastre, ou para prestar socorro**. Por **determinação judicial**, a entrada só pode ocorrer **durante o dia**.",
    citation: "Art. 5º, inciso XI, da CF/88",
    materia: "Direito Constitucional",
    submateria: "Direitos Fundamentais",
    tags: ["cebraspe", "inviolabilidade-domicilio", "pegadinha"],
    cardType: "certo_errado",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
  {
    id: "starter-adm-4",
    front: "Nos atributos do ato administrativo (**PATI**), quais estão presentes em **todos** os atos e quais **não** estão?",
    back: "- **Presentes em todos:** **P**resunção de legitimidade/veracidade e **T**ipicidade.\n- **Não presentes em todos:** **A**utoexecutoriedade (exige previsão legal ou urgência) e **I**mperatividade (ausente nos atos enunciativos e negociais).",
    citation: "Doutrina de Direito Administrativo (Atributos do Ato)",
    materia: "Direito Administrativo",
    submateria: "Atos Administrativos",
    tags: ["atos-administrativos", "pati", "mnemonico"],
    cardType: "basic",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
  {
    id: "starter-adm-5",
    front: "As pessoas jurídicas de direito público e as de direito privado prestadoras de serviços públicos responderão objetivamente pelos danos que seus agentes causarem a terceiros, assegurado o direito de regresso contra o responsável nos casos de {{c1::dolo ou culpa::responsabilidade subjetiva}}.",
    back: "**Dolo ou culpa.** A responsabilidade do Estado é **objetiva** (teoria do risco administrativo), mas a ação regressiva contra o agente público é **subjetiva**.",
    citation: "Art. 37, § 6º, da CF/88",
    materia: "Direito Administrativo",
    submateria: "Responsabilidade Civil do Estado",
    tags: ["cf88", "responsabilidade-civil", "lei-seca"],
    cardType: "cloze",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
  {
    id: "starter-adm-6",
    front: "Julgue (Certo ou Errado): Na Lei nº 14.133/2021, a modalidade pregão aplica-se à aquisição de bens e serviços comuns, sendo vedada para contratação de serviços técnicos especializados de natureza predominantemente intelectual.",
    back: "**CERTO.** O pregão é obrigatório para bens e serviços comuns (critério menor preço ou maior desconto) e **expressamente vedado** para serviços técnicos especializados de natureza predominantemente intelectual e obras/serviços especiais de engenharia.",
    citation: "Art. 6º, XLI, e art. 29, parágrafo único, da Lei nº 14.133/2021",
    materia: "Direito Administrativo",
    submateria: "Licitações (Lei 14.133/2021)",
    tags: ["cebraspe", "nova-lei-licitacoes", "pregao"],
    cardType: "certo_errado",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
  {
    id: "starter-penal-7",
    front: "Na desistência voluntária e no arrependimento eficaz (Ponte de Ouro), o agente que voluntariamente desiste de prosseguir na execução ou impede que o resultado se produza só responde pelos {{c1::atos já praticados::regra da ponte de ouro}}.",
    back: "**Atos já praticados.** Não há tentativa punível: exclui-se a tipicidade do crime originalmente visado, respondendo apenas pelo que já consumou.",
    citation: "Art. 15 do Código Penal",
    materia: "Direito Penal",
    submateria: "Teoria do Crime",
    tags: ["codigo-penal", "lei-seca", "iter-criminis"],
    cardType: "cloze",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
  {
    id: "starter-penal-8",
    front: "Julgue (Certo ou Errado): Segundo súmula do STJ, aplica-se o princípio da insignificância aos crimes contra a administração pública quando o prejuízo ao erário for inferior a um salário mínimo.",
    back: "**ERRADO.** A Súmula 599 do STJ dispõe expressamente que o **princípio da insignificância é inaplicável aos crimes contra a administração pública**.",
    citation: "Súmula 599 do STJ",
    materia: "Direito Penal",
    submateria: "Crimes contra a Administração Pública",
    tags: ["stj", "sumulas", "cebraspe"],
    cardType: "certo_errado",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
  {
    id: "starter-port-9",
    front: "Em quais **3 situações** o uso do acento indicativo de **crase é facultativo** segundo a norma-padrão?",
    back: "1. Antes de **pronome possessivo feminino singular** (*Refiro-me a/à sua equipe*);\n2. Antes de **nome próprio feminino** (*Entreguei o ofício a/à Maria*);\n3. Depois da preposição **até** (*Caminhou até a/à repartição*).",
    citation: "Gramática Normativa — Emprego da Crase",
    materia: "Língua Portuguesa",
    submateria: "Crase",
    tags: ["portugues", "crase", "fcc-fgv"],
    cardType: "basic",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
  {
    id: "starter-rlm-10",
    front: "Quais são as duas **equivalências lógicas** clássicas da proposição condicional $P \\rightarrow Q$?",
    back: "1. **Contrapositiva:** $\\neg Q \\rightarrow \\neg P$ (*Se não Q, então não P*);\n2. **Disjunção equivalente (NE-MA):** $\\neg P \\lor Q$ (*Não P ou Q*).\n\n⚠ **Cuidado:** A **negação** de $P \\rightarrow Q$ é $P \\land \\neg Q$ (não é equivalente!).",
    citation: "Lógica Proposicional — Equivalências e Negação",
    materia: "RLM",
    submateria: "Lógica Proposicional",
    tags: ["rlm", "equivalencia", "condicional"],
    cardType: "basic",
    repetitions: 0,
    interval: 0,
    lapses: 0,
    easeFactor: 2.5,
    nextReview: null,
    reviewHistory: [],
    flagged: false,
  },
];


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
