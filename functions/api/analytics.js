// functions/api/analytics.js
// Persiste eventos analíticos em `analytics_events` (id, user_id, event_name, event_ts, once_key, metadata).
// Respeita consentimento via cookie `analytics_consent=granted` e evita DDL em cold start quando migrations já existem.

let analyticsSchemaReadyPromise = null;

function getCookieValue(request, name) {
  const cookie = request?.headers?.get("cookie") || "";
  if (!cookie) return null;
  const needle = `${name}=`;
  const part = cookie
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(needle));
  if (!part) return null;
  return decodeURIComponent(part.slice(needle.length));
}

function hasAnalyticsConsent(request) {
  return getCookieValue(request, "analytics_consent") === "granted";
}

function safeJson(value) {
  try {
    return JSON.stringify(value ?? {});
  } catch {
    return "{}";
  }
}

function schedule(context, promise) {
  const p = promise.catch(() => {});
  if (typeof context.waitUntil === "function") {
    context.waitUntil(p);
  }
}

async function ensureAnalyticsSchema(context) {
  if (!analyticsSchemaReadyPromise) {
    analyticsSchemaReadyPromise = (async () => {
      await context.env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS analytics_events (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          event_name TEXT NOT NULL,
          event_ts TEXT NOT NULL,
          once_key TEXT,
          metadata TEXT
        )`
      ).run();

      await context.env.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_analytics_user_event_ts ON analytics_events(user_id, event_name, event_ts)"
      ).run();

      await context.env.DB.prepare(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_once_key ON analytics_events(once_key)"
      ).run();
    })().catch((err) => {
      analyticsSchemaReadyPromise = null;
      throw err;
    });
  }

  return analyticsSchemaReadyPromise;
}

async function insertAnalyticsRow(context, userId, eventName, metadata, onceKey) {
  return context.env.DB.prepare(
    `INSERT OR IGNORE INTO analytics_events (id, user_id, event_name, event_ts, once_key, metadata)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      userId,
      eventName,
      new Date().toISOString(),
      onceKey,
      safeJson(metadata)
    )
    .run();
}

async function persistEvent(context, userId, eventName, metadata, onceKey = null) {
  if (!userId || !eventName || !context?.env?.DB) return;

  try {
    await insertAnalyticsRow(context, userId, eventName, metadata, onceKey);
  } catch {
    await ensureAnalyticsSchema(context);
    await insertAnalyticsRow(context, userId, eventName, metadata, onceKey);
  }
}

export function trackEvent(context, { userId, eventName, metadata = {} }) {
  if (!hasAnalyticsConsent(context.request)) return;
  schedule(context, persistEvent(context, userId, eventName, metadata, null));
}

export function trackEventOnce(context, { userId, eventName, metadata = {}, onceKey }) {
  if (!hasAnalyticsConsent(context.request)) return;
  if (!onceKey) return;
  schedule(context, persistEvent(context, userId, eventName, metadata, onceKey));
}
