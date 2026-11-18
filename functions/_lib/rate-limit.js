// functions/_lib/rate-limit.js
// Implementa contadores de taxa (rate limiting) por escopo (`user`/`ip`) e `endpoint` usando D1/SQLite.
// Configuração: `RATE_LIMIT_MODE` (padrão `enforce`; só `monitor` desativa o bloqueio duro).

let rateLimitSchemaReadyPromise = null;

function parsePositiveInt(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function normalizeKeyType(keyType) {
  if (keyType === "free" || keyType === "paid" || keyType === "test" || keyType === "dev") {
    return keyType;
  }
  return "free";
}

function getClientIp(request) {
  // Não confiar em X-Forwarded-For: o cliente pode forjá-lo. Em Cloudflare
  // Pages, CF-Connecting-IP é definido pela borda.
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Real-IP") ||
    "unknown"
  );
}

async function ensureRateLimitSchema(context) {
  if (!rateLimitSchemaReadyPromise) {
    rateLimitSchemaReadyPromise = (async () => {
      await context.env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS rate_limit_counters (
          scope TEXT NOT NULL,
          scope_id TEXT NOT NULL,
          endpoint TEXT NOT NULL,
          window_start INTEGER NOT NULL,
          request_count INTEGER NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (scope, scope_id, endpoint, window_start)
        )`
      ).run();

      await context.env.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_rate_limit_window_start ON rate_limit_counters(window_start)"
      ).run();
    })().catch((err) => {
      rateLimitSchemaReadyPromise = null;
      throw err;
    });
  }

  return rateLimitSchemaReadyPromise;
}

async function bumpCounter(context, { scope, scopeId, endpoint, windowStart }) {
  const nowIso = new Date().toISOString();
  const returned = await context.env.DB.prepare(
    `INSERT INTO rate_limit_counters (scope, scope_id, endpoint, window_start, request_count, updated_at)
     VALUES (?, ?, ?, ?, 1, ?)
     ON CONFLICT(scope, scope_id, endpoint, window_start)
     DO UPDATE SET request_count = request_count + 1, updated_at = excluded.updated_at
     RETURNING request_count`
  )
    .bind(scope, scopeId, endpoint, windowStart, nowIso)
    .first();

  if (typeof returned?.request_count === "number") {
    return returned.request_count;
  }

  const row = await context.env.DB.prepare(
    `SELECT request_count
     FROM rate_limit_counters
     WHERE scope = ? AND scope_id = ? AND endpoint = ? AND window_start = ?`
  )
    .bind(scope, scopeId, endpoint, windowStart)
    .first();

  return row?.request_count ?? 0;
}

export function getRateLimitMode(context) {
  const raw = String(context?.env?.RATE_LIMIT_MODE || "").trim().toLowerCase();
  return raw === "monitor" ? "monitor" : "enforce";
}

export async function evaluateRateLimit(context, {
  userId,
  keyType,
  endpoint,
  limitsByKeyType,
  defaultUserLimit,
  defaultIpLimit,
  defaultWindowSeconds,
  envWindowKey,
  envIpLimitKey,
}) {
  const mode = getRateLimitMode(context);
  const normalizedKeyType = normalizeKeyType(keyType);
  const windowSeconds = parsePositiveInt(context.env[envWindowKey], defaultWindowSeconds);
  const ipLimit = parsePositiveInt(context.env[envIpLimitKey], defaultIpLimit);
  const userLimit = limitsByKeyType?.[normalizedKeyType] ?? defaultUserLimit;

  const nowMs = Date.now();
  const windowMs = windowSeconds * 1000;
  const windowStart = Math.floor(nowMs / windowMs) * windowMs;
  const resetAfterSeconds = Math.max(1, Math.ceil((windowStart + windowMs - nowMs) / 1000));

  const headers = {
    "X-RateLimit-Mode": mode,
    "X-RateLimit-Window": String(windowSeconds),
    "X-RateLimit-Reset": String(resetAfterSeconds),
  };

  await ensureRateLimitSchema(context);

  const ipAddress = getClientIp(context.request);
  const userCount = userLimit === null ? null : await bumpCounter(context, {
    scope: "user",
    scopeId: userId || "anonymous",
    endpoint,
    windowStart,
  });
  const ipCount = ipLimit === null ? null : await bumpCounter(context, {
    scope: "ip",
    scopeId: ipAddress,
    endpoint,
    windowStart,
  });

  const userExceeded = userLimit !== null && userCount > userLimit;
  const ipExceeded = ipLimit !== null && ipCount > ipLimit;
  const exceeded = userExceeded || ipExceeded;

  if (userLimit !== null) {
    headers["X-RateLimit-Limit-User"] = String(userLimit);
    headers["X-RateLimit-Count-User"] = String(userCount);
    headers["X-RateLimit-Remaining-User"] = String(Math.max(0, userLimit - userCount));
  }

  if (ipLimit !== null) {
    headers["X-RateLimit-Limit-IP"] = String(ipLimit);
    headers["X-RateLimit-Count-IP"] = String(ipCount);
    headers["X-RateLimit-Remaining-IP"] = String(Math.max(0, ipLimit - ipCount));
  }

  headers["X-RateLimit-Exceeded"] = exceeded ? "1" : "0";

  return {
    mode,
    exceeded,
    shouldBlock: mode === "enforce" && exceeded,
    bypass: false,
    keyType: normalizedKeyType,
    headers,
    telemetry: {
      endpoint,
      keyType: normalizedKeyType,
      mode,
      bypass: false,
      user: {
        id: userId,
        limit: userLimit,
        count: userCount,
        exceeded: userExceeded,
      },
      ip: {
        id: ipAddress,
        limit: ipLimit,
        count: ipCount,
        exceeded: ipExceeded,
      },
    },
  };
}
