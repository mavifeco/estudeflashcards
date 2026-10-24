// tests/syncMerge.test.js
import { describe, it, expect } from "vitest";
import {
  mergeSingleCard,
  mergeCardLists,
  mergeActivityByDay,
  mergeStreaks,
  mergeAppState,
} from "../src/utils/syncMerge.js";

describe("syncMerge", () => {
  it("preserva cards criados exclusivamente no local ou no remoto", () => {
    const local = [{ id: "c1", front: "A" }];
    const remote = [{ id: "c2", front: "B" }];

    const merged = mergeCardLists(local, remote);
    expect(merged.length).toBe(2);
    expect(merged.find((c) => c.id === "c1")).toBeDefined();
    expect(merged.find((c) => c.id === "c2")).toBeDefined();
  });

  it("vence a revisão mais recente para cards com o mesmo ID", () => {
    const local = {
      id: "c1",
      repetitions: 2,
      interval: 6,
      reviewHistory: [{ date: "2026-10-24T10:00:00Z", key: "good" }],
    };

    const remote = {
      id: "c1",
      repetitions: 3,
      interval: 15,
      reviewHistory: [
        { date: "2026-10-24T10:00:00Z", key: "good" },
        { date: "2026-10-24T14:00:00Z", key: "good" },
      ],
    };

    const merged = mergeSingleCard(local, remote);
    expect(merged.repetitions).toBe(3);
    expect(merged.interval).toBe(15);
    expect(merged.reviewHistory.length).toBe(2);
  });

  it("mescla atividades diárias pelo valor máximo de cada dia", () => {
    const local = { "2026-10-20": 5, "2026-10-21": 10 };
    const remote = { "2026-10-21": 15, "2026-10-22": 8 };

    const merged = mergeActivityByDay(local, remote);
    expect(merged["2026-10-20"]).toBe(5);
    expect(merged["2026-10-21"]).toBe(15);
    expect(merged["2026-10-22"]).toBe(8);
  });

  it("mescla streaks preservando a data mais recente", () => {
    const local = { count: 3, lastDate: "2026-10-23" };
    const remote = { count: 4, lastDate: "2026-10-24" };

    const merged = mergeStreaks(local, remote);
    expect(merged.count).toBe(4);
    expect(merged.lastDate).toBe("2026-10-24");
  });

  it("executa mergeAppState completo preservando integridade global", () => {
    const localState = {
      cards: [{ id: "c1", front: "Pergunta 1", reviewHistory: [{ date: "2026-10-24T12:00:00Z", key: "good" }] }],
      statsActivityByDay: { "2026-10-24": 1 },
      streak: { count: 1, lastDate: "2026-10-24" },
    };

    const remoteState = {
      cards: [{ id: "c2", front: "Pergunta 2", reviewHistory: [] }],
      statsActivityByDay: { "2026-10-24": 5 },
      streak: { count: 2, lastDate: "2026-10-24" },
    };

    const merged = mergeAppState(localState, remoteState);
    expect(merged.cards.length).toBe(2);
    expect(merged.statsActivityByDay["2026-10-24"]).toBe(5);
    expect(merged.streak.count).toBe(2);
    expect(merged._mergedAt).toBeDefined();
  });
});
