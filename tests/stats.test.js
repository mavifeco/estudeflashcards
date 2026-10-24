// tests/stats.test.js
import { describe, it, expect, vi } from "vitest";

// Como useStats usa apenas useMemo, mockamos useMemo para retornar o valor da função diretamente no ambiente Node
vi.mock("react", () => ({
  useMemo: (fn) => fn(),
}));

import useStats from "../src/hooks/useStats.js";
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
});
