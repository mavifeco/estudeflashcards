// functions/api/sync.js
// GET  → retorna estado relacional completo ou incremental (?since=<iso>) do D1.
// POST → aplica mutações delta (LWW, soft-delete, review_logs, user_settings) ou snapshot completo.
// Na 1ª requisição do usuário, migra automaticamente o blob legado de `app_state` para as tabelas relacionais.

import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { trackEventOnce } from "./analytics.js";
import { maybeRunOpportunisticHousekeeping } from "../_lib/housekeeping-runner.js";

const BATCH_CHUNK_SIZE = 40;
const MAX_SYNC_PAYLOAD_CHARS = 5 * 1024 * 1024;

let schemaReadyDb = null;
let schemaReadyPromise = null;

function parseJsonSafe(raw, fallback) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

async function executeBatchInChunks(db, statements, chunkSize = BATCH_CHUNK_SIZE) {
  if (!statements.length) return;
  for (let i = 0; i < statements.length; i += chunkSize) {
    const chunk = statements.slice(i, i + chunkSize);
    await db.batch(chunk);
  }
}

export async function ensureSyncSchema(db) {
  if (schemaReadyDb === db && schemaReadyPromise) {
    return schemaReadyPromise;
  }

  schemaReadyDb = db;
  schemaReadyPromise = (async () => {
    await db.batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS cards (
          user_id TEXT NOT NULL,
          id TEXT NOT NULL,
          front TEXT NOT NULL,
          back TEXT NOT NULL,
          citation TEXT NOT NULL DEFAULT '',
          materia TEXT NOT NULL DEFAULT 'Geral',
          submateria TEXT NOT NULL DEFAULT '',
          tags_json TEXT NOT NULL DEFAULT '[]',
          card_type TEXT NOT NULL DEFAULT 'basic',
          flagged INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          repetitions INTEGER NOT NULL DEFAULT 0,
          interval INTEGER NOT NULL DEFAULT 0,
          ease_factor REAL NOT NULL DEFAULT 2.5,
          lapses INTEGER NOT NULL DEFAULT 0,
          next_review TEXT,
          archived_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          review_history_json TEXT NOT NULL DEFAULT '[]',
          PRIMARY KEY (user_id, id)
        )`
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_cards_user_updated ON cards(user_id, updated_at)"),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_cards_user_status ON cards(user_id, status)"),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS review_logs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          card_id TEXT NOT NULL,
          rating TEXT NOT NULL,
          study_day TEXT NOT NULL,
          reviewed_at TEXT NOT NULL,
          interval_before INTEGER,
          interval_after INTEGER,
          ease_after REAL,
          deleted_at TEXT
        )`
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_review_logs_user_reviewed ON review_logs(user_id, reviewed_at)"),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_review_logs_user_day ON review_logs(user_id, study_day)"),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_review_logs_card ON review_logs(user_id, card_id)"),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS user_settings (
          user_id TEXT PRIMARY KEY,
          daily_goal INTEGER NOT NULL DEFAULT 20,
          stats_last_goal_edit TEXT,
          dark_theme TEXT NOT NULL DEFAULT 'light',
          streak_count INTEGER NOT NULL DEFAULT 0,
          streak_last_date TEXT,
          last_fails_json TEXT NOT NULL DEFAULT '[]',
          activity_by_day_json TEXT NOT NULL DEFAULT '{}',
          revisoes_json TEXT NOT NULL DEFAULT '[]',
          caderno_json TEXT NOT NULL DEFAULT '[]',
          stats_reset_at TEXT,
          migrated_from_blob INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        )`
      ),
    ]);
  })().catch((err) => {
    schemaReadyDb = null;
    schemaReadyPromise = null;
    throw err;
  });

  return schemaReadyPromise;
}

function normalizeCardType(card) {
  if (card?.cardType === "cloze" || card?.cardType === "certo_errado" || card?.cardType === "basic") {
    return card.cardType;
  }
  if (card?.tipo === "certo_errado") return "certo_errado";
  if (typeof card?.front === "string" && /\{\{c\d+::/.test(card.front)) return "cloze";
  return "basic";
}

function buildCardUpsertStatement(db, userId, card, statusOverride, updatedAtIso) {
  const status = statusOverride || (card?.status === "archived" || card?.archivedAt ? "archived" : "active");
  const archivedAt = status === "archived" ? (card?.archivedAt || updatedAtIso) : null;
  const createdAt = card?.createdAt || card?.updatedAt || updatedAtIso;
  const tagsJson = JSON.stringify(Array.isArray(card?.tags) ? card.tags : []);
  const historyJson = JSON.stringify(Array.isArray(card?.reviewHistory) ? card.reviewHistory : []);
  const easeFactor = Number.isFinite(Number(card?.easeFactor)) ? Number(card.easeFactor) : 2.5;
  const repetitions = Number.isFinite(Number(card?.repetitions)) ? Number(card.repetitions) : 0;
  const interval = Number.isFinite(Number(card?.interval)) ? Number(card.interval) : 0;
  const lapses = Number.isFinite(Number(card?.lapses)) ? Number(card.lapses) : 0;

  return db.prepare(
    `INSERT INTO cards (
      user_id, id, front, back, citation, materia, submateria, tags_json,
      card_type, flagged, status, repetitions, interval, ease_factor, lapses,
      next_review, archived_at, created_at, updated_at, deleted_at, review_history_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
    ON CONFLICT(user_id, id) DO UPDATE SET
      front = excluded.front,
      back = excluded.back,
      citation = excluded.citation,
      materia = excluded.materia,
      submateria = excluded.submateria,
      tags_json = excluded.tags_json,
      card_type = excluded.card_type,
      flagged = excluded.flagged,
      status = excluded.status,
      repetitions = excluded.repetitions,
      interval = excluded.interval,
      ease_factor = excluded.ease_factor,
      lapses = excluded.lapses,
      next_review = excluded.next_review,
      archived_at = excluded.archived_at,
      updated_at = excluded.updated_at,
      deleted_at = NULL,
      review_history_json = excluded.review_history_json`
  ).bind(
    userId,
    String(card.id),
    String(card.front ?? ""),
    String(card.back ?? ""),
    String(card.citation ?? ""),
    String(card.materia || "Geral"),
    String(card.submateria ?? ""),
    tagsJson,
    normalizeCardType(card),
    card.flagged ? 1 : 0,
    status,
    repetitions,
    interval,
    easeFactor,
    lapses,
    card.nextReview || null,
    archivedAt,
    createdAt,
    updatedAtIso,
    historyJson
  );
}

function buildInsertIgnoreCardStatement(db, userId, card, statusOverride, fallbackIso) {
  const status = statusOverride || (card?.status === "archived" || card?.archivedAt ? "archived" : "active");
  const updatedAt = card?.updatedAt || card?.archivedAt || card?.createdAt || fallbackIso;
  const createdAt = card?.createdAt || updatedAt;
  const archivedAt = status === "archived" ? (card?.archivedAt || updatedAt) : null;

  return db.prepare(
    `INSERT OR IGNORE INTO cards (
      user_id, id, front, back, citation, materia, submateria, tags_json,
      card_type, flagged, status, repetitions, interval, ease_factor, lapses,
      next_review, archived_at, created_at, updated_at, deleted_at, review_history_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
  ).bind(
    userId,
    String(card.id),
    String(card.front ?? ""),
    String(card.back ?? ""),
    String(card.citation ?? ""),
    String(card.materia || "Geral"),
    String(card.submateria ?? ""),
    JSON.stringify(Array.isArray(card?.tags) ? card.tags : []),
    normalizeCardType(card),
    card.flagged ? 1 : 0,
    status,
    Number.isFinite(Number(card?.repetitions)) ? Number(card.repetitions) : 0,
    Number.isFinite(Number(card?.interval)) ? Number(card.interval) : 0,
    Number.isFinite(Number(card?.easeFactor)) ? Number(card.easeFactor) : 2.5,
    Number.isFinite(Number(card?.lapses)) ? Number(card.lapses) : 0,
    card.nextReview || null,
    archivedAt,
    createdAt,
    updatedAt,
    JSON.stringify(Array.isArray(card?.reviewHistory) ? card.reviewHistory : [])
  );
}

function normalizeDarkTheme(val) {
  if (val === true) return "dark";
  if (val === false) return "light";
  if (val === "dark" || val === "amoled" || val === "light") return val;
  return "light";
}

function buildSettingsUpsertStatement(db, userId, settings, updatedAtIso, migratedFlag = 1) {
  const dailyGoal = Number.isFinite(Number(settings?.dailyGoal))
    ? Math.max(1, Math.min(300, Math.floor(Number(settings.dailyGoal))))
    : 20;
  const streakCount = Number.isFinite(Number(settings?.streak?.count))
    ? Math.max(0, Math.floor(Number(settings.streak.count)))
    : 0;
  const streakLastDate = settings?.streak?.lastDate || null;
  const darkTheme = normalizeDarkTheme(settings?.dark);
  const lastFailsJson = JSON.stringify(Array.isArray(settings?.lastFails) ? settings.lastFails : []);
  const activityByDayJson = JSON.stringify(
    settings?.statsActivityByDay && typeof settings.statsActivityByDay === "object"
      ? settings.statsActivityByDay
      : {}
  );
  const revisoesJson = JSON.stringify(Array.isArray(settings?.revisoes) ? settings.revisoes : []);
  const cadernoJson = JSON.stringify(Array.isArray(settings?.caderno) ? settings.caderno : []);

  return db.prepare(
    `INSERT INTO user_settings (
      user_id, daily_goal, stats_last_goal_edit, dark_theme, streak_count, streak_last_date,
      last_fails_json, activity_by_day_json, revisoes_json, caderno_json,
      stats_reset_at, migrated_from_blob, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      daily_goal = excluded.daily_goal,
      stats_last_goal_edit = excluded.stats_last_goal_edit,
      dark_theme = excluded.dark_theme,
      streak_count = excluded.streak_count,
      streak_last_date = excluded.streak_last_date,
      last_fails_json = excluded.last_fails_json,
      activity_by_day_json = excluded.activity_by_day_json,
      revisoes_json = excluded.revisoes_json,
      caderno_json = excluded.caderno_json,
      stats_reset_at = COALESCE(excluded.stats_reset_at, user_settings.stats_reset_at),
      migrated_from_blob = MAX(user_settings.migrated_from_blob, excluded.migrated_from_blob),
      updated_at = excluded.updated_at`
  ).bind(
    userId,
    dailyGoal,
    settings?.statsLastGoalEdit || null,
    darkTheme,
    streakCount,
    streakLastDate,
    lastFailsJson,
    activityByDayJson,
    revisoesJson,
    cadernoJson,
    settings?.statsResetAt || null,
    migratedFlag,
    updatedAtIso
  );
}

export async function ensureUserMigrated(db, userId) {
  const settingsRow = await db.prepare(
    "SELECT migrated_from_blob FROM user_settings WHERE user_id = ? LIMIT 1"
  ).bind(userId).first();

  if (settingsRow?.migrated_from_blob === 1) {
    return false;
  }

  let blobRow = null;
  try {
    blobRow = await db.prepare(
      "SELECT data, updated_at FROM app_state WHERE id = ? LIMIT 1"
    ).bind(`state-${userId}`).first();
  } catch {
    blobRow = null;
  }

  const nowIso = new Date().toISOString();
  if (!blobRow?.data) {
    await db.prepare(
      `INSERT INTO user_settings (user_id, migrated_from_blob, updated_at)
       VALUES (?, 1, ?)
       ON CONFLICT(user_id) DO UPDATE SET migrated_from_blob = 1`
    ).bind(userId, nowIso).run();
    return false;
  }

  const parsed = parseJsonSafe(blobRow.data, null);
  if (!parsed || typeof parsed !== "object") {
    await db.prepare(
      `INSERT INTO user_settings (user_id, migrated_from_blob, updated_at)
       VALUES (?, 1, ?)
       ON CONFLICT(user_id) DO UPDATE SET migrated_from_blob = 1`
    ).bind(userId, nowIso).run();
    return false;
  }

  const fallbackIso = parsed._updatedAt || blobRow.updated_at || nowIso;
  const statements = [];
  const seenIds = new Set();

  for (const card of Array.isArray(parsed.cards) ? parsed.cards : []) {
    if (!card?.id || seenIds.has(String(card.id))) continue;
    seenIds.add(String(card.id));
    statements.push(buildInsertIgnoreCardStatement(db, userId, card, "active", fallbackIso));
  }

  for (const card of Array.isArray(parsed.archived) ? parsed.archived : []) {
    if (!card?.id || seenIds.has(String(card.id))) continue;
    seenIds.add(String(card.id));
    statements.push(buildInsertIgnoreCardStatement(db, userId, card, "archived", fallbackIso));
  }

  statements.push(buildSettingsUpsertStatement(db, userId, parsed, fallbackIso, 1));
  await executeBatchInChunks(db, statements, BATCH_CHUNK_SIZE);

  return true;
}

function rowToCard(row) {
  const card = {
    id: row.id,
    front: row.front,
    back: row.back,
    citation: row.citation || "",
    materia: row.materia || "Geral",
    submateria: row.submateria || "",
    tags: parseJsonSafe(row.tags_json, []),
    cardType: row.card_type || "basic",
    flagged: Boolean(row.flagged),
    status: row.status || "active",
    repetitions: Number(row.repetitions) || 0,
    interval: Number(row.interval) || 0,
    easeFactor: Number.isFinite(Number(row.ease_factor)) ? Number(row.ease_factor) : 2.5,
    lapses: Number(row.lapses) || 0,
    nextReview: row.next_review || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reviewHistory: parseJsonSafe(row.review_history_json, []),
  };
  if (row.archived_at) {
    card.archivedAt = row.archived_at;
  }
  return card;
}

function rowToSettings(row) {
  if (!row) {
    return {
      dailyGoal: 20,
      statsLastGoalEdit: null,
      dark: "light",
      streak: { count: 0, lastDate: null },
      lastFails: [],
      statsActivityByDay: null,
      revisoes: [],
      caderno: [],
      statsResetAt: null,
    };
  }

  const parsedActivity = parseJsonSafe(row.activity_by_day_json, null);
  const statsActivityByDay = parsedActivity && typeof parsedActivity === "object" && Object.keys(parsedActivity).length > 0
    ? parsedActivity
    : row.stats_reset_at
      ? {}
      : null;

  return {
    dailyGoal: Number.isFinite(Number(row.daily_goal)) ? Number(row.daily_goal) : 20,
    statsLastGoalEdit: row.stats_last_goal_edit || null,
    dark: normalizeDarkTheme(row.dark_theme),
    streak: {
      count: Number(row.streak_count) || 0,
      lastDate: row.streak_last_date || null,
    },
    lastFails: parseJsonSafe(row.last_fails_json, []),
    statsActivityByDay,
    revisoes: parseJsonSafe(row.revisoes_json, []),
    caderno: parseJsonSafe(row.caderno_json, []),
    statsResetAt: row.stats_reset_at || null,
  };
}

async function fetchExistingCardsByIds(db, userId, ids) {
  const existingMap = new Map();
  for (let i = 0; i < ids.length; i += BATCH_CHUNK_SIZE) {
    const chunk = ids.slice(i, i + BATCH_CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(",");
    const res = await db.prepare(
      `SELECT id, updated_at, deleted_at FROM cards WHERE user_id = ? AND id IN (${placeholders})`
    ).bind(userId, ...chunk).all();
    for (const row of res?.results || []) {
      existingMap.set(row.id, row);
    }
  }
  return existingMap;
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    trackEventOnce(context, {
      userId,
      eventName: "first_session",
      onceKey: `first_session:${userId}`,
      metadata: { source: "sync_get" },
    });
    maybeRunOpportunisticHousekeeping(context);

    const db = context.env.DB;
    await ensureSyncSchema(db);
    await ensureUserMigrated(db, userId);

    const url = new URL(context.request.url);
    const since = url.searchParams.get("since");
    const nowIso = new Date().toISOString();

    const settingsRow = await db.prepare(
      "SELECT * FROM user_settings WHERE user_id = ? LIMIT 1"
    ).bind(userId).first();
    const settings = rowToSettings(settingsRow);

    if (since) {
      const cardRows = await db.prepare(
        "SELECT * FROM cards WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC"
      ).bind(userId, since).all();

      const upsertedCards = [];
      const deletedCardIds = [];
      for (const row of cardRows?.results || []) {
        if (row.deleted_at) {
          deletedCardIds.push(row.id);
        } else {
          upsertedCards.push(rowToCard(row));
        }
      }

      const settingsChangedSince = settingsRow?.updated_at && settingsRow.updated_at > since;

      return trackedJson(context, trace, {
        version: 2,
        fullSync: false,
        upsertedCards,
        deletedCardIds,
        settings: settingsChangedSince ? settings : null,
        updatedAt: nowIso,
      }, 200);
    }

    const allCardRows = await db.prepare(
      "SELECT * FROM cards WHERE user_id = ? ORDER BY created_at ASC, id ASC"
    ).bind(userId).all();

    const cards = [];
    const archived = [];
    const deletedCardIds = [];

    for (const row of allCardRows?.results || []) {
      if (row.deleted_at) {
        deletedCardIds.push(row.id);
      } else if (row.status === "archived") {
        archived.push(rowToCard(row));
      } else {
        cards.push(rowToCard(row));
      }
    }

    return trackedJson(context, trace, {
      version: 2,
      fullSync: true,
      cards,
      archived,
      deletedCardIds,
      ...settings,
      _updatedAt: nowIso,
    }, 200);
  } catch (err) {
    console.error("[sync GET] Erro interno:", err);
    return trackedJson(context, trace, { error: "Erro interno ao sincronizar dados." }, 500, { error: err });
  }
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const raw = await context.request.text();
    if (raw.length > MAX_SYNC_PAYLOAD_CHARS) {
      return trackedJson(context, trace, { error: "Payload muito grande (máximo 5 MB)." }, 413);
    }

    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return trackedJson(context, trace, { error: "JSON inválido." }, 400);
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return trackedJson(context, trace, { error: "Dados inválidos." }, 400);
    }

    const db = context.env.DB;
    await ensureSyncSchema(db);
    await ensureUserMigrated(db, userId);
    maybeRunOpportunisticHousekeeping(context);

    const nowIso = new Date().toISOString();
    const statements = [];

    if (data.mode === "delta") {
      const deletedIds = Array.from(
        new Set((Array.isArray(data.deletedIds) ? data.deletedIds : []).filter(Boolean).map(String))
      );
      const deletedSet = new Set(deletedIds);

      const upsertMap = new Map();
      for (const c of Array.isArray(data.upserts) ? data.upserts : []) {
        if (!c?.id) continue;
        const idStr = String(c.id);
        if (deletedSet.has(idStr)) continue;
        upsertMap.set(idStr, c);
      }

      const upsertIds = Array.from(upsertMap.keys());
      const existingMap = upsertIds.length > 0
        ? await fetchExistingCardsByIds(db, userId, upsertIds)
        : new Map();

      for (const [cardId, card] of upsertMap.entries()) {
        const existing = existingMap.get(cardId);
        const incomingTime = card.updatedAt || "";

        if (existing) {
          if (existing.deleted_at && (!incomingTime || existing.deleted_at >= incomingTime)) {
            continue;
          }
          if (existing.updated_at && incomingTime && existing.updated_at > incomingTime) {
            continue;
          }
        }

        statements.push(buildCardUpsertStatement(db, userId, card, null, nowIso));
      }

      for (const delId of deletedIds) {
        statements.push(
          db.prepare(
            `INSERT INTO cards (user_id, id, front, back, created_at, updated_at, deleted_at)
             VALUES (?, ?, '', '', ?, ?, ?)
             ON CONFLICT(user_id, id) DO UPDATE SET
               deleted_at = excluded.deleted_at,
               updated_at = excluded.updated_at`
          ).bind(userId, delId, nowIso, nowIso, nowIso)
        );
      }

      for (const log of Array.isArray(data.reviewLogs) ? data.reviewLogs : []) {
        if (!log?.id || !log?.cardId) continue;
        statements.push(
          db.prepare(
            `INSERT OR IGNORE INTO review_logs (
              id, user_id, card_id, rating, study_day, reviewed_at,
              interval_before, interval_after, ease_after, deleted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
          ).bind(
            String(log.id),
            userId,
            String(log.cardId),
            String(log.rating || ""),
            String(log.studyDay || nowIso.slice(0, 10)),
            String(log.reviewedAt || nowIso),
            Number.isFinite(Number(log.intervalBefore)) ? Number(log.intervalBefore) : null,
            Number.isFinite(Number(log.intervalAfter)) ? Number(log.intervalAfter) : null,
            Number.isFinite(Number(log.easeAfter)) ? Number(log.easeAfter) : null
          )
        );
      }

      for (const undoId of Array.isArray(data.undoReviewLogIds) ? data.undoReviewLogIds : []) {
        if (!undoId) continue;
        statements.push(
          db.prepare(
            "UPDATE review_logs SET deleted_at = ? WHERE user_id = ? AND id = ?"
          ).bind(nowIso, userId, String(undoId))
        );
      }

      if (data.settings && typeof data.settings === "object") {
        const currentRow = await db.prepare(
          "SELECT * FROM user_settings WHERE user_id = ? LIMIT 1"
        ).bind(userId).first();
        const current = rowToSettings(currentRow);

        const mergedSettings = {
          dailyGoal: data.settings.dailyGoal !== undefined ? data.settings.dailyGoal : current.dailyGoal,
          statsLastGoalEdit: data.settings.statsLastGoalEdit !== undefined ? data.settings.statsLastGoalEdit : current.statsLastGoalEdit,
          dark: data.settings.dark !== undefined ? data.settings.dark : current.dark,
          streak: data.settings.streak !== undefined ? data.settings.streak : current.streak,
          lastFails: data.settings.lastFails !== undefined ? data.settings.lastFails : current.lastFails,
          statsActivityByDay: data.settings.statsActivityByDay !== undefined ? data.settings.statsActivityByDay : current.statsActivityByDay,
          revisoes: data.settings.revisoes !== undefined ? data.settings.revisoes : current.revisoes,
          caderno: data.settings.caderno !== undefined ? data.settings.caderno : current.caderno,
          statsResetAt: data.settings.statsResetAt || current.statsResetAt,
        };

        if (
          data.settings.statsResetAt &&
          (!currentRow?.stats_reset_at || data.settings.statsResetAt > currentRow.stats_reset_at)
        ) {
          statements.push(
            db.prepare(
              "UPDATE review_logs SET deleted_at = ? WHERE user_id = ? AND reviewed_at <= ? AND deleted_at IS NULL"
            ).bind(nowIso, userId, data.settings.statsResetAt)
          );
        }

        statements.push(buildSettingsUpsertStatement(db, userId, mergedSettings, nowIso, 1));
      }
    } else {
      // Modo snapshot completo (ex.: restauração de backup ou cliente legado)
      const incomingCards = Array.isArray(data.cards) ? data.cards : [];
      const incomingArchived = Array.isArray(data.archived) ? data.archived : [];
      const incomingIds = [
        ...incomingCards.map((c) => c?.id).filter(Boolean).map(String),
        ...incomingArchived.map((c) => c?.id).filter(Boolean).map(String),
      ];

      const existingMap = incomingIds.length > 0
        ? await fetchExistingCardsByIds(db, userId, Array.from(new Set(incomingIds)))
        : new Map();

      const seenSnapshotIds = new Set();

      for (const card of incomingCards) {
        if (!card?.id) continue;
        const idStr = String(card.id);
        if (seenSnapshotIds.has(idStr)) continue;
        seenSnapshotIds.add(idStr);

        const existing = existingMap.get(idStr);
        const incomingTime = card.updatedAt || "";
        if (existing && !data.replaceAll) {
          if (existing.deleted_at && (!incomingTime || existing.deleted_at >= incomingTime)) continue;
          if (existing.updated_at && incomingTime && existing.updated_at > incomingTime) continue;
        }
        statements.push(buildCardUpsertStatement(db, userId, card, "active", nowIso));
      }

      for (const card of incomingArchived) {
        if (!card?.id) continue;
        const idStr = String(card.id);
        if (seenSnapshotIds.has(idStr)) continue;
        seenSnapshotIds.add(idStr);

        const existing = existingMap.get(idStr);
        const incomingTime = card.updatedAt || card.archivedAt || "";
        if (existing && !data.replaceAll) {
          if (existing.deleted_at && (!incomingTime || existing.deleted_at >= incomingTime)) continue;
          if (existing.updated_at && incomingTime && existing.updated_at > incomingTime) continue;
        }
        statements.push(buildCardUpsertStatement(db, userId, card, "archived", nowIso));
      }

      statements.push(buildSettingsUpsertStatement(db, userId, data, nowIso, 1));
    }

    await executeBatchInChunks(db, statements, BATCH_CHUNK_SIZE);

    return trackedJson(context, trace, { success: true, updatedAt: nowIso }, 200);
  } catch (err) {
    console.error("[sync POST] Erro interno:", err);
    return trackedJson(context, trace, { error: "Erro interno ao sincronizar dados." }, 500, { error: err });
  }
}
