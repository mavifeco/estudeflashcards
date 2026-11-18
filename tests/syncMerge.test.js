// tests/syncMerge.test.js
/* global Request */
import { describe, it, expect, beforeEach } from "vitest";
import {
  mergeSingleCard,
  mergeCardLists,
  mergeActivityByDay,
  mergeStreaks,
  mergeRevisoes,
  mergeAppState,
  applyServerDelta,
} from "../src/utils/syncMerge.js";
import {
  loadLocalState,
  enqueueOutboxMutation,
  getOutboxMutations,
  removeOutboxMutations,
  resetLocalDbForTest,
} from "../src/utils/localDb.js";
import { onRequestGet as syncGet, onRequestPost as syncPost } from "../functions/api/sync.js";
import { signJWT } from "../functions/api/auth/jwt-utils.js";

function createSyncMockDb({ appStateJson = null, throwOnCards = false } = {}) {
  const cards = new Map(); // key = `${user_id}::${id}`
  const reviewLogs = new Map();
  const settings = new Map();

  const makeStmt = (sql) => {
    const query = sql.replace(/\s+/g, " ").trim();
    const stmt = {
      params: [],
      bind(...args) {
        this.params = args;
        return this;
      },
      async first() {
        if (query.startsWith("SELECT jti FROM revoked_tokens")) return null;
        if (query.startsWith("SELECT migrated_from_blob FROM user_settings")) {
          const row = settings.get(this.params[0]);
          return row ? { migrated_from_blob: row.migrated_from_blob } : null;
        }
        if (query.startsWith("SELECT data, updated_at FROM app_state")) {
          return appStateJson ? { data: appStateJson, updated_at: "2026-11-01T10:00:00.000Z" } : null;
        }
        if (query.startsWith("SELECT * FROM user_settings")) {
          return settings.get(this.params[0]) || null;
        }
        return null;
      },
      async all() {
        if (throwOnCards && query.includes("FROM cards")) {
          throw new Error("SQLITE_BUSY: simulated internal db failure");
        }
        if (query.startsWith("SELECT id, updated_at, deleted_at FROM cards")) {
          const [userId, ...ids] = this.params;
          const results = [];
          for (const id of ids) {
            const row = cards.get(`${userId}::${id}`);
            if (row) results.push({ id: row.id, updated_at: row.updated_at, deleted_at: row.deleted_at });
          }
          return { results };
        }
        if (query.startsWith("SELECT * FROM cards WHERE user_id = ? AND updated_at > ?")) {
          const [userId, since] = this.params;
          const results = Array.from(cards.values())
            .filter((r) => r.user_id === userId && r.updated_at > since)
            .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
          return { results };
        }
        if (query.startsWith("SELECT * FROM cards WHERE user_id = ?")) {
          const [userId] = this.params;
          const results = Array.from(cards.values()).filter((r) => r.user_id === userId);
          return { results };
        }
        return { results: [] };
      },
      async run() {
        if (query.startsWith("INSERT INTO cards") || query.startsWith("INSERT OR IGNORE INTO cards")) {
          if (query.includes("VALUES (?, ?, '', '', ?, ?, ?)")) {
            // Tombstone delete
            const [userId, id, createdAt, updatedAt, deletedAt] = this.params;
            const key = `${userId}::${id}`;
            const existing = cards.get(key);
            cards.set(key, {
              ...(existing || {
                user_id: userId,
                id,
                front: "",
                back: "",
                citation: "",
                materia: "Geral",
                submateria: "",
                tags_json: "[]",
                card_type: "basic",
                flagged: 0,
                status: "active",
                repetitions: 0,
                interval: 0,
                ease_factor: 2.5,
                lapses: 0,
                next_review: null,
                archived_at: null,
                created_at: createdAt,
                review_history_json: "[]",
              }),
              updated_at: updatedAt,
              deleted_at: deletedAt,
            });
            return { meta: { changes: 1 } };
          }

          const [
            userId, id, front, back, citation, materia, submateria, tagsJson,
            cardType, flagged, status, repetitions, interval, easeFactor, lapses,
            nextReview, archivedAt, createdAt, updatedAt, reviewHistoryJson,
          ] = this.params;
          const key = `${userId}::${id}`;
          if (query.startsWith("INSERT OR IGNORE") && cards.has(key)) {
            return { meta: { changes: 0 } };
          }
          cards.set(key, {
            user_id: userId,
            id,
            front,
            back,
            citation,
            materia,
            submateria,
            tags_json: tagsJson,
            card_type: cardType,
            flagged,
            status,
            repetitions,
            interval,
            ease_factor: easeFactor,
            lapses,
            next_review: nextReview,
            archived_at: archivedAt,
            created_at: createdAt,
            updated_at: updatedAt,
            deleted_at: null,
            review_history_json: reviewHistoryJson,
          });
          return { meta: { changes: 1 } };
        }
        if (query.startsWith("INSERT OR IGNORE INTO review_logs")) {
          const [id, userId, cardId, rating, studyDay, reviewedAt, intB, intA, easeA] = this.params;
          if (!reviewLogs.has(id)) {
            reviewLogs.set(id, {
              id,
              user_id: userId,
              card_id: cardId,
              rating,
              study_day: studyDay,
              reviewed_at: reviewedAt,
              interval_before: intB,
              interval_after: intA,
              ease_after: easeA,
              deleted_at: null,
            });
          }
          return { meta: { changes: 1 } };
        }
        if (query.startsWith("INSERT INTO user_settings") && query.includes("daily_goal,")) {
          const [
            userId, dailyGoal, statsLastGoalEdit, darkTheme, streakCount, streakLastDate,
            lastFailsJson, activityJson, revisoesJson, cadernoJson, statsResetAt, migrated, updatedAt,
          ] = this.params;
          const existing = settings.get(userId);
          settings.set(userId, {
            user_id: userId,
            daily_goal: dailyGoal,
            stats_last_goal_edit: statsLastGoalEdit,
            dark_theme: darkTheme,
            streak_count: streakCount,
            streak_last_date: streakLastDate,
            last_fails_json: lastFailsJson,
            activity_by_day_json: activityJson,
            revisoes_json: revisoesJson,
            caderno_json: cadernoJson,
            stats_reset_at: statsResetAt || existing?.stats_reset_at || null,
            migrated_from_blob: Math.max(existing?.migrated_from_blob || 0, migrated),
            updated_at: updatedAt,
          });
          return { meta: { changes: 1 } };
        }
        if (query.startsWith("INSERT INTO user_settings")) {
          const [userId, updatedAt] = this.params;
          if (!settings.has(userId)) {
            settings.set(userId, {
              user_id: userId,
              daily_goal: 20,
              stats_last_goal_edit: null,
              dark_theme: "light",
              streak_count: 0,
              streak_last_date: null,
              last_fails_json: "[]",
              activity_by_day_json: "{}",
              revisoes_json: "[]",
              caderno_json: "[]",
              stats_reset_at: null,
              migrated_from_blob: 1,
              updated_at: updatedAt,
            });
          } else {
            settings.get(userId).migrated_from_blob = 1;
          }
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
    };
    return stmt;
  };

  return {
    _cards: cards,
    _reviewLogs: reviewLogs,
    _settings: settings,
    prepare(sql) {
      return makeStmt(sql);
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) {
        out.push(await s.run());
      }
      return out;
    },
  };
}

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

  it("não ressuscita cards deletados presentes em deletedCardIds", () => {
    const localState = {
      cards: [{ id: "c1", front: "Ativo" }, { id: "c2", front: "Deletado no remoto" }],
      deletedCardIds: [],
    };
    const remoteState = {
      cards: [{ id: "c1", front: "Ativo" }],
      deletedCardIds: ["c2"],
    };

    const merged = mergeAppState(localState, remoteState);
    expect(merged.cards.map((c) => c.id)).toEqual(["c1"]);
  });

  it("evita duplicação entre cards ativos e arquivados pelo timestamp mais recente", () => {
    const localState = {
      cards: [{ id: "c1", front: "P", updatedAt: "2026-11-01T10:00:00.000Z" }],
      archived: [],
    };
    const remoteState = {
      cards: [],
      archived: [{ id: "c1", front: "P", archivedAt: "2026-11-02T10:00:00.000Z", updatedAt: "2026-11-02T10:00:00.000Z" }],
    };

    const merged = mergeAppState(localState, remoteState);
    expect(merged.cards.length).toBe(0);
    expect(merged.archived.length).toBe(1);
    expect(merged.archived[0].id).toBe("c1");
  });

  it("respeita desmarque de flagged, remoção de tags e preserva updatedAt original", () => {
    const local = {
      id: "c1",
      flagged: false,
      tags: ["nova"],
      updatedAt: "2026-11-10T12:00:00.000Z",
    };
    const remote = {
      id: "c1",
      flagged: true,
      tags: ["antiga", "nova"],
      updatedAt: "2026-11-09T12:00:00.000Z",
    };

    const merged = mergeSingleCard(local, remote);
    expect(merged.flagged).toBe(false);
    expect(merged.tags).toEqual(["nova"]);
    expect(merged.updatedAt).toBe("2026-11-10T12:00:00.000Z");
  });

  it("deduplica objetos de revisões por id e aceita dailyGoal menor que 20", () => {
    const revisoes = mergeRevisoes(
      [{ id: "r1", texto: "Constitucional", data: "2026-11-10", updatedAt: "2026-11-10T10:00:00Z" }],
      [{ id: "r1", texto: "Constitucional antigo", data: "2026-11-10", updatedAt: "2026-11-09T10:00:00Z" }]
    );
    expect(revisoes.length).toBe(1);
    expect(revisoes[0].texto).toBe("Constitucional");

    const merged = mergeAppState(
      { dailyGoal: 10, _updatedAt: "2026-11-10T12:00:00.000Z" },
      { dailyGoal: 20, _updatedAt: "2026-11-01T12:00:00.000Z" }
    );
    expect(merged.dailyGoal).toBe(10);
  });

  it("respeita statsResetAt sem ressuscitar histórico, heatmap e streak antigos", () => {
    const localState = {
      cards: [{ id: "c1", reviewHistory: [], updatedAt: "2026-11-10T15:00:00.000Z" }],
      streak: { count: 0, lastDate: null },
      statsActivityByDay: {},
      statsResetAt: "2026-11-10T15:00:00.000Z",
    };
    const remoteState = {
      cards: [{ id: "c1", reviewHistory: [{ date: "2026-11-05", key: "good" }], updatedAt: "2026-11-05T10:00:00.000Z" }],
      streak: { count: 12, lastDate: "2026-11-09" },
      statsActivityByDay: { "2026-11-09": 30 },
    };

    const merged = mergeAppState(localState, remoteState);
    expect(merged.cards[0].reviewHistory).toEqual([]);
    expect(merged.streak).toEqual({ count: 0, lastDate: null });
    expect(merged.statsActivityByDay).toEqual({});
  });

  it("preserva múltiplas revisões no mesmo dia YYYY-MM-DD dentro de um mesmo card", () => {
    const merged = mergeSingleCard(
      {
        id: "c1",
        reviewHistory: [
          { date: "2026-11-10", key: "good" },
          { date: "2026-11-10", key: "good" },
        ],
      },
      {
        id: "c1",
        reviewHistory: [{ date: "2026-11-10", key: "good" }],
      }
    );
    expect(merged.reviewHistory.length).toBe(2);
  });

  it("applyServerDelta aplica upserts, deletedCardIds e settings corretamente", () => {
    const local = {
      cards: [
        { id: "c1", front: "Antigo", updatedAt: "2026-11-01T10:00:00.000Z" },
        { id: "c2", front: "Para deletar", updatedAt: "2026-11-01T10:00:00.000Z" },
      ],
      archived: [],
      dailyGoal: 20,
      _updatedAt: "2026-11-01T10:00:00.000Z",
    };

    const next = applyServerDelta(local, {
      version: 2,
      fullSync: false,
      upsertedCards: [
        { id: "c1", front: "Atualizado", status: "active", updatedAt: "2026-11-05T10:00:00.000Z" },
        { id: "c3", front: "Arquivado", status: "archived", archivedAt: "2026-11-05T10:00:00.000Z", updatedAt: "2026-11-05T10:00:00.000Z" },
      ],
      deletedCardIds: ["c2"],
      settings: { dailyGoal: 35 },
      updatedAt: "2026-11-05T10:00:00.000Z",
    });

    expect(next.cards.map((c) => c.id)).toEqual(["c1"]);
    expect(next.cards[0].front).toBe("Atualizado");
    expect(next.archived.map((c) => c.id)).toEqual(["c3"]);
    expect(next.dailyGoal).toBe(35);
    expect(next._updatedAt).toBe("2026-11-05T10:00:00.000Z");
  });
});

describe("localDb (fallback memória e migração de localStorage)", () => {
  beforeEach(() => {
    resetLocalDbForTest();
  });

  it("migra localStorage['flashcards-v1'] automaticamente e gerencia outbox", async () => {
    const store = new Map();
    store.set("flashcards-v1", JSON.stringify({
      cards: [{ id: "c1", front: "Frente", back: "Verso" }],
      archived: [{ id: "c2", front: "Arq", back: "V", archivedAt: "2026-11-01T00:00:00Z" }],
      dailyGoal: 15,
    }));

    globalThis.localStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };

    const state = await loadLocalState();
    expect(state.cards.length).toBe(1);
    expect(state.archived.length).toBe(1);
    expect(state.dailyGoal).toBe(15);
    expect(store.has("flashcards-v1")).toBe(false);

    const added = await enqueueOutboxMutation({ type: "delta", payload: { upserts: [{ id: "c1" }] } });
    const list = await getOutboxMutations();
    expect(list.length).toBe(1);
    expect(list[0].seq).toBe(added.seq);

    await removeOutboxMutations([added.seq]);
    expect(await getOutboxMutations()).toEqual([]);

    delete globalThis.localStorage;
  });
});

describe("functions/api/sync.js", () => {
  const SECRET = "sync-test-secret";

  async function makeAuthHeader(userId = "user-1") {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJWT({ sub: userId, jti: "jti-sync", iat: now, exp: now + 3600 }, SECRET);
    return `auth_token=${token}`;
  }

  it("migra blob legado app_state na primeira requisição GET e suporta POST delta com tombstones", async () => {
    const legacyState = JSON.stringify({
      cards: [{ id: "c-old", front: "Pergunta antiga", back: "Resp", createdAt: "2026-10-01T00:00:00Z" }],
      archived: [],
      dailyGoal: 25,
    });
    const db = createSyncMockDb({ appStateJson: legacyState });
    const cookie = await makeAuthHeader("user-1");

    // 1. GET full sync migra blob para tabela cards
    const getRes = await syncGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/sync", { headers: { Cookie: cookie } }),
    });
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.version).toBe(2);
    expect(getJson.fullSync).toBe(true);
    expect(getJson.cards.length).toBe(1);
    expect(getJson.dailyGoal).toBe(25);

    const cursorBeforeDelete = getJson._updatedAt;

    // 2. POST delta cria card c-new, deleta c-old e registra review_log
    const postRes = await syncPost({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/sync", {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "delta",
          upserts: [{ id: "c-new", front: "Novo", back: "Resp", updatedAt: "2026-11-17T10:00:00Z" }],
          deletedIds: ["c-old"],
          reviewLogs: [{ id: "log-1", cardId: "c-new", rating: "good", studyDay: "2026-11-17", reviewedAt: "2026-11-17T10:00:00Z" }],
        }),
      }),
    });
    expect(postRes.status).toBe(200);
    const postJson = await postRes.json();
    expect(postJson.success).toBe(true);

    // 3. GET incremental ?since= devolve tombstone de c-old e não ressuscita
    const incRes = await syncGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request(`https://example.com/api/sync?since=${encodeURIComponent(cursorBeforeDelete)}`, {
        headers: { Cookie: cookie },
      }),
    });
    expect(incRes.status).toBe(200);
    const incJson = await incRes.json();
    expect(incJson.fullSync).toBe(false);
    expect(incJson.deletedCardIds).toContain("c-old");
    expect(incJson.upsertedCards.map((c) => c.id)).toContain("c-new");

    // 4. Tentativa posterior de upsert antigo de c-old NÃO ressuscita o card deletado
    await syncPost({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/sync", {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "delta",
          upserts: [{ id: "c-old", front: "Ressurgido?", back: "Não", updatedAt: "2026-10-01T00:00:00Z" }],
        }),
      }),
    });
    expect(db._cards.get("user-1::c-old")?.deleted_at).toBeTruthy();
  });

  it("não vaza detalhes internos de erro no HTTP 500", async () => {
    const db = createSyncMockDb({ throwOnCards: true });
    const cookie = await makeAuthHeader("user-1");

    const res = await syncGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/sync", { headers: { Cookie: cookie } }),
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).not.toContain("SQLITE_BUSY");
  });
});
