// tests/appCore.test.js
import { describe, it, expect } from "vitest";
import {
  calculateSrsSchedule,
  calculateNextReview,
  isDue,
  isMature,
  isMastered,
  safeHtml,
  mkC,
} from "../src/utils/appCore.js";

describe("Algoritmo SRS (SM-2)", () => {
  it("inicia novo card com repetições 1 e intervalo 2 no primeiro acerto 'good'", () => {
    const card = { repetitions: 0, interval: 1, easeFactor: 2.5 };
    const schedule = calculateSrsSchedule(card, "good");

    expect(schedule.repetitions).toBe(1);
    expect(schedule.interval).toBe(2);
    expect(schedule.easeFactor).toBe(2.5);
  });

  it("progride para intervalo 5 na 2ª repetição consecutiva", () => {
    const card = { repetitions: 1, interval: 2, easeFactor: 2.5 };
    const schedule = calculateSrsSchedule(card, "good");

    expect(schedule.repetitions).toBe(2);
    expect(schedule.interval).toBe(5);
  });

  it("progride geometricamente a partir da 3ª repetição usando easeFactor", () => {
    const card = { repetitions: 2, interval: 5, easeFactor: 2.5 };
    const schedule = calculateSrsSchedule(card, "good");

    expect(schedule.repetitions).toBe(3);
    expect(schedule.interval).toBe(13); // Math.round(5 * 2.5) = 13
  });

  it("reseta repetições e intervalo para 1 em caso de 'fail'", () => {
    const card = { repetitions: 5, interval: 35, easeFactor: 2.5 };
    const schedule = calculateSrsSchedule(card, "fail");

    expect(schedule.repetitions).toBe(0);
    expect(schedule.interval).toBe(1);
    expect(schedule.easeFactor).toBeLessThan(2.5);
  });

  it("não reduz o easeFactor abaixo de 1.3", () => {
    const card = { repetitions: 0, interval: 1, easeFactor: 1.35 };
    const schedule = calculateSrsSchedule(card, "fail");

    expect(schedule.easeFactor).toBeGreaterThanOrEqual(1.3);
  });

  it("aumenta easeFactor em avaliação 'easy'", () => {
    const card = { repetitions: 1, interval: 1, easeFactor: 2.5 };
    const schedule = calculateSrsSchedule(card, "easy");

    expect(schedule.easeFactor).toBeGreaterThan(2.5);
  });
});

describe("calculateNextReview", () => {
  it("atualiza card com novo agendamento e histórico de revisões", () => {
    const card = {
      id: "card-1",
      front: "Questão",
      back: "Resposta",
      repetitions: 0,
      interval: 1,
      easeFactor: 2.5,
      reviewHistory: [],
    };

    const updated = calculateNextReview(card, "good");
    expect(updated.repetitions).toBe(1);
    expect(updated.reviewHistory.length).toBe(1);
    expect(updated.reviewHistory[0].key).toBe("good");
    expect(updated.nextReview).toBeDefined();
  });

  it("mantém no máximo 50 registros no reviewHistory", () => {
    const oldHistory = Array.from({ length: 55 }, () => ({
      date: "2026-01-01",
      key: "good",
    }));

    const card = {
      id: "card-2",
      repetitions: 5,
      interval: 10,
      easeFactor: 2.5,
      reviewHistory: oldHistory,
    };

    const updated = calculateNextReview(card, "easy");
    expect(updated.reviewHistory.length).toBeLessThanOrEqual(50);
  });
});

describe("Status dos Cards (isDue, isMature, isMastered)", () => {
  it("isDue identifica cards vencidos ou sem nextReview", () => {
    expect(isDue({ nextReview: "2020-01-01" })).toBe(true);
    expect(isDue({ nextReview: null })).toBe(true);
    expect(isDue({ nextReview: "2099-01-01" })).toBe(false);
  });

  it("isMature exige intervalo >= 21 dias", () => {
    expect(isMature({ interval: 21 })).toBe(true);
    expect(isMature({ interval: 45 })).toBe(true);
    expect(isMature({ interval: 20 })).toBe(false);
    expect(isMature({ interval: 1 })).toBe(false);
  });

  it("isMastered identifica cards com acertos consecutivos", () => {
    const masteredCard = {
      reviewHistory: [
        { key: "easy" },
        { key: "easy" },
        { key: "easy" },
      ],
    };
    expect(isMastered(masteredCard)).toBe(true);

    const strugglingCard = {
      reviewHistory: [
        { key: "good" },
        { key: "fail" },
      ],
    };
    expect(isMastered(strugglingCard)).toBe(false);
  });
});

describe("safeHtml sanitization", () => {
  it("escapa tags HTML perigosas para evitar XSS", () => {
    const dirty = '<script>alert("xss")</script><b>teste</b>';
    const clean = safeHtml(dirty, false);

    expect(clean).not.toContain("<script>");
    expect(clean).toContain("&lt;script&gt;");
  });

  it("converte markdown negrito e itálico para tags seguras no verso", () => {
    const md = "Texto **importante** e *destacado*.";
    const rendered = safeHtml(md, true);

    expect(rendered).toContain("<strong>importante</strong>");
    expect(rendered).toContain("<em>destacado</em>");
  });

  it("remove asteriscos mantendo texto limpo quando applyBold=false", () => {
    const md = "Texto **importante** na frente.";
    const cleanFront = safeHtml(md, false);

    expect(cleanFront).not.toContain("**");
    expect(cleanFront).toContain("Texto importante na frente.");
  });

  it("renderiza fórmulas matemáticas inline com contêiner mobile KaTeX", () => {
    const input = "Fórmula: $E = mc^2$ no verso.";
    const rendered = safeHtml(input, true);

    expect(rendered).toContain("katex-inline-wrapper");
    expect(rendered).toContain("overflow-x:auto");
    expect(rendered).toContain("katex");
    expect(rendered).not.toContain("$E = mc^2$");
  });

  it("renderiza blocos de fórmula $$...$$ centralizados com scroll horizontal seguro", () => {
    const input = "$$\\int_{0}^{1} x dx = \\frac{1}{2}$$";
    const rendered = safeHtml(input, true);

    expect(rendered).toContain("katex-display-wrapper");
    expect(rendered).toContain("-webkit-overflow-scrolling:touch");
    expect(rendered).toContain("katex");
  });
});

describe("mkC temas de cor", () => {
  it("gera paletas consistentes para light, dark e amoled", () => {
    const light = mkC("light");
    const dark = mkC("dark");
    const amoled = mkC("amoled");

    expect(light.bg).toBeDefined();
    expect(light.goldMid).toBeDefined();
    expect(dark.bg).toBe("#1a1a18");
    expect(amoled.bg).toBe("#000000");
  });
});
