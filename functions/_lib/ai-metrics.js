// Coleta, persiste e sumariza métricas de requisições a provedores de IA
// (latência, providers usados, status/erros). Objetivo: fornecer dados
// operacionais e diagnósticos úteis para desenvolvedores — com escrita
// tolerante em ambientes serverless e consultas otimizadas via índices.
let aiMetricsSchemaReadyPromise = null;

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

export async function ensureAiMetricsSchema(context) {
  if (!aiMetricsSchemaReadyPromise) {
    aiMetricsSchemaReadyPromise = (async () => {
      // Table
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
          created_at TEXT NOT NULL
        )`
      ).run();

      // Useful indexes for common queries (time windows, endpoint aggregation, provider lookup)
      await context.env.DB.prepare(
        `CREATE INDEX IF NOT EXISTS idx_ai_request_metrics_created_at ON ai_request_metrics(created_at)`
      ).run();
      await context.env.DB.prepare(
        `CREATE INDEX IF NOT EXISTS idx_ai_request_metrics_endpoint_created_at ON ai_request_metrics(endpoint, created_at DESC)`
      ).run();
      await context.env.DB.prepare(
        `CREATE INDEX IF NOT EXISTS idx_ai_request_metrics_provider_final ON ai_request_metrics(provider_final)`
      ).run();
    })().catch((err) => {
      aiMetricsSchemaReadyPromise = null;
      throw err;
    });
  }

  return aiMetricsSchemaReadyPromise;
}

export async function recordAiRequestMetric(context, metric) {
  // Ensure schema exists, then insert. When running under Cloudflare Workers
  // we prefer offloading the actual DB write via `context.waitUntil` to
  // avoid adding latency to the request path.
  const createdAt = metric.createdAt || new Date().toISOString();
  const providersJson = JSON.stringify(Array.isArray(metric.providers) ? metric.providers : []);

  const dbOp = ensureAiMetricsSchema(context).then(() =>
    context.env.DB.prepare(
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
        metric.id || crypto.randomUUID(),
        metric.endpoint,
        metric.status,
        metric.userId || null,
        metric.keyType || null,
        metric.mode || null,
        metric.requestId || null,
        Math.max(0, Number(metric.durationMs) || 0),
        metric.providerFinal || null,
        providersJson,
        metric.errorCode || null,
        metric.errorMessage || null,
        createdAt
      )
      .run()
  ).catch(() => {});

  if (typeof context.waitUntil === "function") {
    try { context.waitUntil(dbOp); } catch { /* best effort */ }
    return;
  }

  await dbOp;
}

async function fetchRecentMetrics(context, windowHours = 24) {
  await ensureAiMetricsSchema(context);

  const safeWindow = Math.max(1, Math.min(24 * 30, Number(windowHours) || 24));
  const rows = await context.env.DB.prepare(
    `SELECT endpoint, status, duration_ms, provider_final, providers_json, error_code, error_message, created_at
     FROM ai_request_metrics
     WHERE created_at >= datetime('now', ?)
     ORDER BY created_at DESC`
  )
    .bind(`-${safeWindow} hours`)
    .all();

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
  const rows = await fetchRecentMetrics(context, windowHours);

  return {
    generatedAt: new Date().toISOString(),
    windowHours,
    endpoints: {
      generate: summarizeEndpoint(rows, "generate"),
      explain: summarizeEndpoint(rows, "explain"),
    },
  };
}

export async function getAiOperationsSummary(context, { windowHours = 24 } = {}) {
  const rows = await fetchRecentMetrics(context, windowHours);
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
    windowHours,
    endpoints: {
      generate: summarizeEndpoint(rows, "generate"),
      explain: summarizeEndpoint(rows, "explain"),
    },
    providers: summarizeProviders(rows),
    recentErrors,
  };
}
