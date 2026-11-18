// functions/_lib/ai-metrics.js
// Coleta, persiste e sumariza métricas de requisições a provedores de IA
// (latência, providers usados, status/erros e tokens quando disponíveis).

let aiMetricsSchemaReadyPromise = null;
let estimateCache = { expiresAtMs: 0, payload: null };

const ESTIMATE_CACHE_TTL_MS = 60 * 1000;

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo];
  const weight = index - lo;
  return Math.round(sorted[lo] * (1 - weight) + sorted[hi] * weight);
}

function normalizeProviderName(name) {
  if (!name) return "unknown";
  return String(name).trim().toLowerCase();
}

export function sanitizeWindowHours(rawValue, fallback = 24) {
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(1, Math.min(24 * 30, Math.floor(num)));
}

export function resetAiEstimateCache() {
  estimateCache = { expiresAtMs: 0, payload: null };
}

export async function ensureAiMetricsSchema(context) {
  if (!aiMetricsSchemaReadyPromise) {
    aiMetricsSchemaReadyPromise = (async () => {
      await context.env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS ai_request_metrics (
          id TEXT PRIMARY KEY,
          endpoint TEXT NOT NULL,
          status TEXT NOT NULL,
          user_id TEXT,
          key_type TEXT,
          mode TEXT,
          request_id TEXT,
          duration_ms INTEGER NOT NULL,
          provider_final TEXT,
          providers_json TEXT,
          error_code TEXT,
          error_message TEXT,
          model TEXT,
          prompt_tokens INTEGER,
          completion_tokens INTEGER,
          created_at TEXT NOT NULL
        )`
      ).run();

      // Compatibilidade caso a tabela já exista sem a migration 0003 aplicada
      try {
        const info = await context.env.DB.prepare("PRAGMA table_info(ai_request_metrics)").all();
        const cols = new Set((info?.results || []).map((r) => r.name));
        if (cols.size > 0) {
          if (!cols.has("model")) {
            await context.env.DB.prepare("ALTER TABLE ai_request_metrics ADD COLUMN model TEXT").run().catch(() => {});
          }
          if (!cols.has("prompt_tokens")) {
            await context.env.DB.prepare("ALTER TABLE ai_request_metrics ADD COLUMN prompt_tokens INTEGER").run().catch(() => {});
          }
          if (!cols.has("completion_tokens")) {
            await context.env.DB.prepare("ALTER TABLE ai_request_metrics ADD COLUMN completion_tokens INTEGER").run().catch(() => {});
          }
        }
      } catch {
        // Ignora em mocks que não suportam PRAGMA table_info
      }

      await context.env.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_ai_request_metrics_created_at ON ai_request_metrics(created_at)"
      ).run();
      await context.env.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_ai_request_metrics_endpoint_created_at ON ai_request_metrics(endpoint, created_at DESC)"
      ).run();
      await context.env.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_ai_request_metrics_provider_final ON ai_request_metrics(provider_final)"
      ).run();
    })().catch((err) => {
      aiMetricsSchemaReadyPromise = null;
      throw err;
    });
  }

  return aiMetricsSchemaReadyPromise;
}

export async function recordAiRequestMetric(context, metric) {
  const createdAt = metric.createdAt || new Date().toISOString();
  const providersJson = JSON.stringify(Array.isArray(metric.providers) ? metric.providers : []);
  const id = metric.id || crypto.randomUUID();
  const durationMs = Math.max(0, Number(metric.durationMs) || 0);
  const model = metric.model || null;
  const promptTokensRaw = metric.promptTokens ?? metric.prompt_tokens ?? null;
  const completionTokensRaw = metric.completionTokens ?? metric.completion_tokens ?? null;
  const promptTokens = Number.isFinite(Number(promptTokensRaw)) && promptTokensRaw !== null ? Math.max(0, Math.floor(Number(promptTokensRaw))) : null;
  const completionTokens = Number.isFinite(Number(completionTokensRaw)) && completionTokensRaw !== null ? Math.max(0, Math.floor(Number(completionTokensRaw))) : null;

  const dbOp = ensureAiMetricsSchema(context).then(async () => {
    try {
      await context.env.DB.prepare(
        `INSERT INTO ai_request_metrics (
          id,
          endpoint,
          status,
          user_id,
          key_type,
          mode,
          request_id,
          duration_ms,
          provider_final,
          providers_json,
          error_code,
          error_message,
          model,
          prompt_tokens,
          completion_tokens,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          id,
          metric.endpoint,
          metric.status,
          metric.userId || null,
          metric.keyType || null,
          metric.mode || null,
          metric.requestId || null,
          durationMs,
          metric.providerFinal || null,
          providersJson,
          metric.errorCode || null,
          metric.errorMessage || null,
          model,
          promptTokens,
          completionTokens,
          createdAt
        )
        .run();
    } catch {
      // Fallback caso o banco legado ainda não possua as novas colunas
      await context.env.DB.prepare(
        `INSERT INTO ai_request_metrics (
          id,
          endpoint,
          status,
          user_id,
          key_type,
          mode,
          request_id,
          duration_ms,
          provider_final,
          providers_json,
          error_code,
          error_message,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          id,
          metric.endpoint,
          metric.status,
          metric.userId || null,
          metric.keyType || null,
          metric.mode || null,
          metric.requestId || null,
          durationMs,
          metric.providerFinal || null,
          providersJson,
          metric.errorCode || null,
          metric.errorMessage || null,
          createdAt
        )
        .run();
    }
  }).catch(() => {});

  if (typeof context.waitUntil === "function") {
    try { context.waitUntil(dbOp); } catch { /* best effort */ }
    return;
  }

  await dbOp;
}

async function fetchRecentMetrics(context, windowHours = 24, { limit = 1000, endpoint = null } = {}) {
  await ensureAiMetricsSchema(context);

  const safeWindow = sanitizeWindowHours(windowHours, 24);
  const safeLimit = Math.max(1, Math.min(5000, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 1000));
  const cutoffIso = new Date(Date.now() - safeWindow * 3600_000).toISOString();

  const whereEndpoint = endpoint ? "AND endpoint = ?" : "";
  const sql = `SELECT endpoint, status, duration_ms, provider_final, providers_json, error_code, error_message, created_at
     FROM ai_request_metrics
     WHERE created_at >= ? ${whereEndpoint}
     ORDER BY created_at DESC
     LIMIT ?`;

  const bindings = endpoint ? [cutoffIso, endpoint, safeLimit] : [cutoffIso, safeLimit];
  const rows = await context.env.DB.prepare(sql).bind(...bindings).all();

  return rows.results || [];
}

function summarizeEndpoint(rows, endpoint) {
  const subset = rows.filter((r) => r.endpoint === endpoint);
  const durations = subset
    .map((r) => Number(r.duration_ms) || 0)
    .filter((d) => d > 0);
  const successCount = subset.filter((r) => r.status === "success").length;
  const errorCount = subset.filter((r) => r.status !== "success").length;
  const total = subset.length;

  return {
    endpoint,
    total,
    successCount,
    errorCount,
    successRate: total > 0 ? Number((successCount / total).toFixed(4)) : null,
    p50Ms: percentile(durations, 50),
    p90Ms: percentile(durations, 90),
    avgMs: durations.length ? Math.round(durations.reduce((s, n) => s + n, 0) / durations.length) : null,
  };
}

function summarizeProviders(rows) {
  const stats = new Map();

  for (const row of rows) {
    let parsedProviders = [];
    try {
      const parsed = JSON.parse(row.providers_json || "[]");
      if (Array.isArray(parsed)) parsedProviders = parsed;
    } catch {
      parsedProviders = [];
    }

    if (!parsedProviders.length && row.provider_final) {
      parsedProviders = [{ provider: row.provider_final, ok: row.status === "success" }];
    }

    for (const entry of parsedProviders) {
      const provider = normalizeProviderName(entry.provider);
      if (!stats.has(provider)) {
        stats.set(provider, { provider, attempts: 0, success: 0, failed: 0 });
      }
      const target = stats.get(provider);
      target.attempts += 1;
      if (entry.ok) target.success += 1;
      else target.failed += 1;
    }
  }

  return [...stats.values()]
    .map((s) => ({
      ...s,
      errorRate: s.attempts > 0 ? Number((s.failed / s.attempts).toFixed(4)) : null,
      successRate: s.attempts > 0 ? Number((s.success / s.attempts).toFixed(4)) : null,
    }))
    .sort((a, b) => b.attempts - a.attempts);
}

export async function getAiEstimateSummary(context, { windowHours = 24 } = {}) {
  const nowMs = Date.now();
  if (estimateCache.payload && estimateCache.expiresAtMs > nowMs) {
    return estimateCache.payload;
  }

  const rows = await fetchRecentMetrics(context, windowHours, { limit: 200, endpoint: "generate" });
  const stats = summarizeEndpoint(rows, "generate");

  const payload = {
    generatedAt: new Date(nowMs).toISOString(),
    windowHours: 24,
    endpoints: {
      generate: {
        p50Ms: stats.p50Ms,
        p90Ms: stats.p90Ms,
        avgMs: stats.avgMs,
      },
    },
  };

  estimateCache = {
    expiresAtMs: nowMs + ESTIMATE_CACHE_TTL_MS,
    payload,
  };

  return payload;
}

export async function getAiOperationsSummary(context, { windowHours = 24 } = {}) {
  const safeWindow = sanitizeWindowHours(windowHours, 24);
  const rows = await fetchRecentMetrics(context, safeWindow, { limit: 1000 });
  const recentErrors = rows
    .filter((r) => r.status !== "success")
    .slice(0, 20)
    .map((r) => ({
      endpoint: r.endpoint,
      errorCode: r.error_code || null,
      errorMessage: r.error_message || null,
      createdAt: r.created_at,
    }));

  return {
    generatedAt: new Date().toISOString(),
    windowHours: safeWindow,
    endpoints: {
      generate: summarizeEndpoint(rows, "generate"),
    },
    providers: summarizeProviders(rows),
    recentErrors,
  };
}
