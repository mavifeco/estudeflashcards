// tests/appCore.test.js
import { describe, it, expect, afterEach } from "vitest";
import {
  calculateSrsSchedule,
  calculateNextReview,
  getNextDays,
  isDue,
  isMature,
  isMastered,
  isLeech,
  hasCloze,
  buildQueue,
  safeHtml,
  mkC,
  addDaysLocal,
  pastDateLocal,
  STARTER_DECK,
} from "../src/utils/appCore.js";
import useSrsConfig from "../src/utils/srsConfig.js";

afterEach(() => {
  useSrsConfig.getState().reset();
});

describe("Algoritmo SRS (SM-2 evoluído)", () => {
  it("inicia novo card com repetições 1 e intervalo 2 no primeiro acerto 'good'", () => {
    const card = { repetitions: 0, interval: 1, easeFactor: 2.5 };
    const schedule = calculateSrsSchedule(card, "good");

    expect(schedule.repetitions).toBe(1);
    expect(schedule.interval).toBe(2);
    expect(schedule.easeFactor).toBe(2.5);
    expect(schedule.requeueInSession).toBe(false);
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

  it("mantém repetitions=0 e interval=1 ao marcar 'hard' em card inédito", () => {
    const card = { repetitions: 0, interval: 0, easeFactor: 2.5 };
    const schedule = calculateSrsSchedule(card, "hard");

    expect(schedule.repetitions).toBe(0);
    expect(schedule.interval).toBe(1);
    expect(schedule.easeFactor).toBe(2.35);
    expect(schedule.requeueInSession).toBe(false);
  });

  it("recupera gradualmente o easeFactor (+0.05 até 2.5) ao acertar 'good' (anti Ease Hell)", () => {
    const card = { repetitions: 2, interval: 5, easeFactor: 1.3 };
    const schedule = calculateSrsSchedule(card, "good");

    expect(schedule.easeFactor).toBe(1.35);

    const nearCap = calculateSrsSchedule({ repetitions: 2, interval: 5, easeFactor: 2.48 }, "good");
    expect(nearCap.easeFactor).toBe(2.5);
  });

  it("reseta repetições, incrementa lapses e sinaliza requeueInSession em caso de 'fail'", () => {
    const card = { repetitions: 5, interval: 35, easeFactor: 2.5, lapses: 2 };
    const schedule = calculateSrsSchedule(card, "fail");

    expect(schedule.repetitions).toBe(0);
    expect(schedule.interval).toBe(1);
    expect(schedule.lapses).toBe(3);
    expect(schedule.requeueInSession).toBe(true);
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

  it("aplica bônus por dias de atraso (overdue) ao acertar card vencido há muito tempo", () => {
    const card = {
      repetitions: 2,
      interval: 5,
      easeFactor: 2.5,
      nextReview: pastDateLocal(20),
    };
    const onTime = calculateSrsSchedule({ ...card, nextReview: addDaysLocal(0) }, "good");
    const overdue = calculateSrsSchedule(card, "good");

    expect(overdue.interval).toBeGreaterThan(onTime.interval);
  });

  it("comprime o intervalo até options.examDate no modo pré-edital e respeita teto 365d", () => {
    const card = { repetitions: 4, interval: 120, easeFactor: 2.6 };
    const capped365 = calculateSrsSchedule(card, "easy");
    expect(capped365.interval).toBe(365);

    const examIn10Days = addDaysLocal(10);
    const compressed = calculateSrsSchedule(card, "good", { examDate: examIn10Days });
    expect(compressed.interval).toBe(10);
    expect(getNextDays(card, "good", { examDate: examIn10Days })).toBe(10);
  });

  it("rejeita qualityKey inválida sem corromper o reviewHistory", () => {
    const card = {
      id: "c-invalid",
      repetitions: 2,
      interval: 5,
      easeFactor: 2.5,
      lapses: 1,
      nextReview: "2026-06-01",
      reviewHistory: [{ date: "2026-05-01", key: "good" }],
    };

    const schedule = calculateSrsSchedule(card, "invalida");
    expect(schedule.invalid).toBe(true);

    const next = calculateNextReview(card, "invalida");
    expect(next.repetitions).toBe(2);
    expect(next.interval).toBe(5);
    expect(next.lapses).toBe(1);
    expect(next.nextReview).toBe("2026-06-01");
    expect(next.reviewHistory).toHaveLength(1);
  });

  it("respeita configurações dinâmicas do srsConfig store", () => {
    useSrsConfig.getState().setConfig({ intervals: { good: 3 }, maxInterval: 180 });
    const s1 = calculateSrsSchedule({ repetitions: 0, interval: 0, easeFactor: 2.5 }, "good");
    expect(s1.interval).toBe(3);

    const s2 = calculateSrsSchedule({ repetitions: 4, interval: 150, easeFactor: 2.5 }, "good");
    expect(s2.interval).toBe(180);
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
    expect(updated.lapses).toBe(0);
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

describe("Status dos Cards (isDue, isMature, isMastered, isLeech)", () => {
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

  it("isMastered exige repetitions >= 3, interval >= 14 e easeFactor >= 2.0", () => {
    expect(isMastered({ repetitions: 3, interval: 14, easeFactor: 2.0 })).toBe(true);
    expect(isMastered({ repetitions: 3, interval: 13, easeFactor: 2.5 })).toBe(false);
    expect(isMastered({ repetitions: 2, interval: 30, easeFactor: 2.5 })).toBe(false);
    expect(isMastered({ repetitions: 4, interval: 20, easeFactor: 1.8 })).toBe(false);
    // Card com 3x easy no passado mas que falhou hoje (reps 0, interval 1) não é dominado
    expect(
      isMastered({
        repetitions: 0,
        interval: 1,
        easeFactor: 2.3,
        reviewHistory: [{ key: "easy" }, { key: "easy" }, { key: "easy" }, { key: "fail" }],
      })
    ).toBe(false);
  });

  it("isLeech identifica sanguessugas com lapses >= 6 ou >= 6 fails no histórico", () => {
    expect(isLeech({ lapses: 6 })).toBe(true);
    expect(isLeech({ lapses: 5, reviewHistory: [] })).toBe(false);
    expect(
      isLeech({
        lapses: 0,
        reviewHistory: Array.from({ length: 6 }, () => ({ date: "2026-01-01", key: "fail" })),
      })
    ).toBe(true);
  });
});

describe("buildQueue", () => {
  it("separa revisões vencidas (ordenadas por atraso + errRate) de cards inéditos", () => {
    const today = "2026-10-20";
    const newCard = { id: "new-1", repetitions: 0, interval: 0, reviewHistory: [], nextReview: null };
    const easyDueToday = {
      id: "rev-easy",
      repetitions: 4,
      interval: 30,
      nextReview: today,
      reviewHistory: [{ date: "2026-09-20", key: "easy" }],
    };
    const overdueEasy = {
      id: "rev-overdue",
      repetitions: 3,
      interval: 15,
      nextReview: "2026-10-01",
      reviewHistory: [{ date: "2026-09-15", key: "good" }],
    };
    const highErr = {
      id: "rev-err",
      repetitions: 1,
      interval: 2,
      nextReview: today,
      reviewHistory: [{ date: "2026-10-18", key: "fail" }],
    };

    const queue = buildQueue([newCard, easyDueToday, overdueEasy, highErr], { today });
    const ids = queue.map((c) => c.id);

    // Card inédito nunca se mistura no meio das revisões (vai depois das revisões)
    expect(ids[ids.length - 1]).toBe("new-1");
    // Revisão atrasada ou com erro vem antes da revisão fácil vencida hoje
    expect(ids.indexOf("rev-overdue")).toBeLessThan(ids.indexOf("rev-easy"));
    expect(ids.indexOf("rev-err")).toBeLessThan(ids.indexOf("rev-easy"));
  });
});

describe("safeHtml sanitization, KaTeX, destaques e Cloze", () => {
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

  it("não captura valores monetários (R$ / US$ / $) como fórmula KaTeX", () => {
    const prices = safeHtml("Multa de R$ 100 a R$ 500 ou US$100 a US$200.", true);
    expect(prices).toBe("Multa de R$ 100 a R$ 500 ou US$100 a US$200.");
    expect(prices).not.toContain("katex");

    const spacedDollar = safeHtml("Taxa entre $ 100 e $ 500.", true);
    expect(spacedDollar).toBe("Taxa entre $ 100 e $ 500.");
    expect(spacedDollar).not.toContain("katex");
  });

  it("renderiza blocos de fórmula $$...$$ centralizados com scroll horizontal seguro", () => {
    const input = "$$\\int_{0}^{1} x dx = \\frac{1}{2}$$";
    const rendered = safeHtml(input, true);

    expect(rendered).toContain("katex-display-wrapper");
    expect(rendered).toContain("-webkit-overflow-scrolling:touch");
    expect(rendered).toContain("katex");
  });

  it("suporta ==destaque== e <mark>destaque</mark> gerando <mark class=\"fc-mark\"> com proteção XSS", () => {
    const mdMark = safeHtml("Texto ==muito importante== aqui.", true);
    expect(mdMark).toContain('<mark class="fc-mark">muito importante</mark>');

    const htmlMark = safeHtml("Texto <mark><script>xss</script>certo</mark>.", true);
    expect(htmlMark).toContain('<mark class="fc-mark">&lt;script&gt;xss&lt;/script&gt;certo</mark>');
    expect(htmlMark).not.toContain("<script>");
  });

  it("detecta e renderiza Cloze {{c1::resposta}} e {{c1::resposta::dica}} em front/back", () => {
    const texto = "O prazo é de {{c1::120 dias::decadencial}}.";
    expect(hasCloze(texto)).toBe(true);
    expect(hasCloze("Texto comum")).toBe(false);

    const frontHtml = safeHtml(texto, { clozeMode: "front" });
    expect(frontHtml).toContain('<span class="fc-cloze-blank">[decadencial]</span>');
    expect(frontHtml).not.toContain("120 dias");

    const frontNoHint = safeHtml("Prazo de {{c1::120 dias}}.", { clozeMode: "front" });
    expect(frontNoHint).toContain('<span class="fc-cloze-blank">[...]</span>');

    const backHtml = safeHtml(texto, { clozeMode: "back" });
    expect(backHtml).toContain('<strong class="fc-cloze-reveal">120 dias</strong>');
  });
});

describe("STARTER_DECK", () => {
  it("exporta 10 cards curados de Concursos Públicos cobrindo basic, cloze e certo_errado", () => {
    expect(STARTER_DECK).toHaveLength(10);
    const types = new Set(STARTER_DECK.map((c) => c.cardType));
    expect(types.has("basic")).toBe(true);
    expect(types.has("cloze")).toBe(true);
    expect(types.has("certo_errado")).toBe(true);

    const materias = new Set(STARTER_DECK.map((c) => c.materia));
    expect(materias.has("Direito Constitucional")).toBe(true);
    expect(materias.has("Direito Administrativo")).toBe(true);
    expect(materias.has("Direito Penal")).toBe(true);
    expect(materias.has("Língua Portuguesa")).toBe(true);
    expect(materias.has("RLM")).toBe(true);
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
