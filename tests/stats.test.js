// tests/stats.test.js
import { describe, it, expect, vi } from "vitest";

// Mock leve dos hooks do React para testar useStats, useCards e useStudy em ambiente Node
vi.mock("react", () => ({
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
  useRef: (init) => ({ current: init }),
  useEffect: () => {},
  useState: (init) => {
    let val = typeof init === "function" ? init() : init;
    const setter = (next) => {
      val = typeof next === "function" ? next(val) : next;
    };
    return [val, setter];
  },
}));

import useStats from "../src/hooks/useStats.js";
import useCards from "../src/hooks/useCards.js";
import useStudy from "../src/hooks/useStudy.js";
import { todayLocal } from "../src/utils/appCore.js";

describe("useStats hook", () => {
  const mockCards = [
    {
      id: "1",
      materia: "Direito Constitucional",
      submateria: "Controle",
      nextReview: todayLocal(),
      reviewHistory: [
        { date: todayLocal(), key: "fail" },
        { date: todayLocal(), key: "good" },
      ],
    },
    {
      id: "2",
      materia: "Direito Penal",
      submateria: "Crimes",
      nextReview: todayLocal(),
      reviewHistory: [
        { date: todayLocal(), key: "easy" },
      ],
    },
    {
      id: "3",
      materia: "Direito Penal",
      submateria: "Crimes",
      nextReview: "2099-01-01",
      reviewHistory: [],
    },
  ];

  it("calculates last7Detailed with byKey and counts containing fail, hard, good, easy", () => {
    const result = useStats(mockCards, ["Direito Constitucional", "Direito Penal"], {
      "Direito Constitucional": ["Controle"],
      "Direito Penal": ["Crimes"],
    });

    const { last7Detailed, todayReviewed, dueAll } = result;

    expect(last7Detailed).toBeDefined();
    expect(last7Detailed).toHaveLength(7);

    // Cada item de last7Detailed deve ter counts e byKey definidos com a chave 'fail'
    last7Detailed.forEach((d) => {
      expect(d.counts).toBeDefined();
      expect(d.byKey).toBeDefined();
      expect(d.byKey.fail).toBeDefined();
      expect(typeof d.byKey.fail).toBe("number");
      expect(d.byKey.good).toBeDefined();
      expect(d.byKey.easy).toBeDefined();
      expect(d.byKey.hard).toBeDefined();
    });

    expect(todayReviewed).toBe(3);
    expect(dueAll).toBe(2);
  });

  it("inclui em mStats submatérias presentes nos cards mesmo se ausentes de subcatMap", () => {
    const cardsWithExtraSub = [
      ...mockCards,
      {
        id: "4",
        materia: "Direito Penal",
        submateria: "Teoria da Pena",
        nextReview: todayLocal(),
        repetitions: 3,
        interval: 21,
        easeFactor: 2.5,
        reviewHistory: [{ date: todayLocal(), key: "good" }],
      },
    ];

    const result = useStats(cardsWithExtraSub, ["Direito Constitucional", "Direito Penal"], {
      "Direito Constitucional": ["Controle"],
      "Direito Penal": ["Crimes"],
    });

    const penalStats = result.mStats.find((s) => s.materia === "Direito Penal");
    expect(penalStats).toBeDefined();
    expect(penalStats.subcatStats.some((sub) => sub.sub === "Teoria da Pena" && sub.count === 1)).toBe(true);
    expect(result.mastered).toBe(1);
    expect(result.mature).toBe(1);
    expect(result.newCards + result.learning + result.mastered).toBe(cardsWithExtraSub.length);
  });

  it("expõe contagem de sanguessugas (leeches) e retentionRate na escala 0-100", () => {
    const cardsWithLeech = [
      {
        id: "l1",
        materia: "Direito Penal",
        submateria: "Crimes",
        lapses: 6,
        repetitions: 0,
        interval: 1,
        easeFactor: 1.5,
        nextReview: todayLocal(),
        reviewHistory: [
          { date: todayLocal(), key: "fail" },
          { date: todayLocal(), key: "fail" },
          { date: todayLocal(), key: "good" },
          { date: todayLocal(), key: "good" },
          { date: todayLocal(), key: "easy" },
        ],
      },
    ];

    const result = useStats(cardsWithLeech, ["Direito Penal"], { "Direito Penal": ["Crimes"] });
    expect(result.leeches).toBe(1);
    // 3 positivas (good/good/easy) de 5 revisões = 60%
    expect(result.retentionRate).toBe(60);

    const lowCount = useStats(mockCards, ["Direito Constitucional", "Direito Penal"], {});
    expect(lowCount.retentionRate).toBeNull();
    expect(lowCount.leeches).toBe(0);
  });
});

describe("useCards hook (delta sync, updatedAt, changeMateriaBatch)", () => {
  it("envia delta upserts + reviewLogs em handleRate e undoReviewLogIds em revertCard", () => {
    const persist = vi.fn();
    const initial = [
      {
        id: "c1",
        front: "P",
        back: "R",
        materia: "Direito Penal",
        submateria: "Teoria do Crime",
        repetitions: 0,
        interval: 0,
        lapses: 0,
        easeFactor: 2.5,
        nextReview: null,
        reviewHistory: [],
      },
    ];

    const hook = useCards(initial, [], persist);
    const snapshot = JSON.parse(JSON.stringify(initial[0]));

    const updatedCards = hook.handleRate("c1", "fail");
    expect(updatedCards[0].lapses).toBe(1);
    expect(updatedCards[0].updatedAt).toBeDefined();
    expect(persist).toHaveBeenCalledTimes(1);

    const [, rateDelta] = persist.mock.calls[0];
    expect(rateDelta.upserts).toHaveLength(1);
    expect(rateDelta.upserts[0].id).toBe("c1");
    expect(rateDelta.reviewLogs).toHaveLength(1);
    expect(rateDelta.reviewLogs[0].rating).toBe("fail");
    const logId = rateDelta.reviewLogs[0].id;

    const revertedCards = hook.revertCard(snapshot);
    expect(revertedCards[0].lapses).toBe(0);
    expect(revertedCards[0].updatedAt).toBeDefined();
    const [, undoDelta] = persist.mock.calls[1];
    expect(undoDelta.undoReviewLogIds).toEqual([logId]);
  });

  it("preserva submateria quando changeMateriaBatch recebe newSub === undefined e carimba updatedAt", () => {
    const persist = vi.fn();
    const initial = [
      { id: "c1", materia: "Penal", submateria: "Dolo" },
      { id: "c2", materia: "Penal", submateria: "Culpa" },
    ];
    const hook = useCards(initial, [], persist);

    const next = hook.changeMateriaBatch(["c1"], "Direito Penal");
    expect(next[0].materia).toBe("Direito Penal");
    expect(next[0].submateria).toBe("Dolo");
    expect(next[0].updatedAt).toBeDefined();

    const [, delta] = persist.mock.calls[0];
    expect(delta.upserts).toHaveLength(1);
    expect(delta.upserts[0].submateria).toBe("Dolo");
  });

  it("envia deletedIds em deleteCards e status archived/active em archive/restore", () => {
    const persist = vi.fn();
    const initial = [
      { id: "c1", materia: "Constitucional", submateria: "" },
      { id: "c2", materia: "Penal", submateria: "" },
    ];
    const hook = useCards(initial, [], persist);

    hook.archiveCard("c1");
    expect(persist.mock.calls[0][1].upserts[0].status).toBe("archived");
    expect(persist.mock.calls[0][1].upserts[0].archivedAt).toBeDefined();

    hook.restoreCard("c1");
    expect(persist.mock.calls[1][1].upserts[0].status).toBe("active");
    expect(persist.mock.calls[1][1].upserts[0].archivedAt).toBeUndefined();

    hook.deleteCards(["c2"]);
    expect(persist.mock.calls[2][1].deletedIds).toEqual(["c2"]);
  });
});

describe("useStudy hook", () => {
  it("calcula studyPool, studyDue, studyNew, studyLeeches e envia settingsChanged em handleSessionEnd", () => {
    const persist = vi.fn();
    const cards = [
      { id: "1", materia: "Direito Penal", submateria: "Geral", nextReview: null, repetitions: 0, reviewHistory: [] },
      { id: "2", materia: "Direito Penal", submateria: "Especial", lapses: 6, nextReview: todayLocal(), repetitions: 1, reviewHistory: [{ date: todayLocal(), key: "fail" }] },
    ];

    const study = useStudy(cards, persist);
    expect(study.studyPool).toHaveLength(2);
    expect(study.studyDue).toBe(2);
    expect(study.studyNew).toBe(1);
    expect(study.studyLeeches).toBe(1);

    study.handleSessionEnd(["2"]);
    expect(persist).toHaveBeenCalledWith({ lastFails: ["2"] }, { settingsChanged: true });
  });
});
