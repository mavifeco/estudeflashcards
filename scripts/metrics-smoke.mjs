import { signJWT } from "../functions/api/auth/jwt-utils.js";
import { onRequestGet as onMetricsEstimateGet } from "../functions/api/metrics/estimate.js";
import { onRequestGet as onMetricsAiGet } from "../functions/api/metrics/ai.js";
import { onRequestGet as onMetricsSummaryGet } from "../functions/api/metrics/summary.js";
import { recordAiRequestMetric } from "../functions/_lib/ai-metrics.js";

class MockDB {
  constructor() {
    this.metrics = [];
  }

  prepare(sql) {
    const db = this;

    const handlers = {
      async all(args = []) {
        if (sql.includes("FROM ai_request_metrics")) {
          const windowArg = args[0] || "-24 hours";
          const h = Number(String(windowArg).replace(/[^\d]/g, "")) || 24;
          const cutoff = Date.now() - h * 60 * 60 * 1000;

          return {
            results: db.metrics
              .filter((m) => new Date(m.created_at).getTime() >= cutoff)
              .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
          };
        }
        return { results: [] };
      },

      async run(args = []) {
        if (sql.includes("CREATE TABLE IF NOT EXISTS ai_request_metrics")) {
          return { success: true };
        }

        if (sql.includes("INSERT INTO ai_request_metrics")) {
          const [
            id,
            endpoint,
            status,
            userId,
            keyType,
            mode,
            requestId,
            durationMs,
            providerFinal,
            providersJson,
            errorCode,
            errorMessage,
            createdAt,
          ] = args;

          db.metrics.push({
            id,
            endpoint,
            status,
            user_id: userId,
            key_type: keyType,
            mode,
            request_id: requestId,
            duration_ms: durationMs,
            provider_final: providerFinal,
            providers_json: providersJson,
            error_code: errorCode,
            error_message: errorMessage,
            created_at: createdAt,
          });
        }

        return { success: true };
      },
    };

    return {
      bind(...args) {
        return {
          all: () => handlers.all(args),
          run: () => handlers.run(args),
        };
      },
      run: () => handlers.run([]),
    };
  }
}

function makeContext({ db, token = null, path = "/api/metrics/estimate", adminSecret = null, env = {} }) {
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (adminSecret) headers.set("x-admin-secret", adminSecret);

  const request = new Request(`https://example.com${path}`, {
    method: "GET",
    headers,
  });

  return {
    request,
    env: {
      DB: db,
      JWT_SECRET: "test-secret",
      AI_METRICS_ADMIN_SECRET: "metrics-admin-123",
      FEATURE_FLAGS_ADMIN_SECRET: "flags-admin-456",
      ...env,
    },
    waitUntil() {},
  };
}

function report(label, ok, details = "") {
  const status = ok ? "PASS" : "FAIL";
  const suffix = details ? ` | ${details}` : "";
  console.log(`${status} | ${label}${suffix}`);
  return ok;
}

async function toJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function seedMetrics(db) {
  const ctx = makeContext({ db });
  await recordAiRequestMetric(ctx, {
    endpoint: "generate",
    status: "success",
    userId: "u1",
    keyType: "paid",
    mode: "vunesp",
    requestId: "r1",
    durationMs: 2200,
    providerFinal: "DeepSeek",
    providers: [{ provider: "DeepSeek", ok: true }],
  });
  await recordAiRequestMetric(ctx, {
    endpoint: "generate",
    status: "error",
    userId: "u2",
    keyType: "free",
    mode: "geral",
    requestId: "r2",
    durationMs: 1800,
    providerFinal: "OpenRouter",
    providers: [{ provider: "OpenRouter", ok: false, error: "HTTP 502" }],
    errorCode: "upstream_error",
    errorMessage: "HTTP 502",
  });
  await recordAiRequestMetric(ctx, {
    endpoint: "explain",
    status: "success",
    userId: "u1",
    keyType: "paid",
    mode: "penal",
    requestId: "r3",
    durationMs: 12800,
    providerFinal: "Mistral",
    providers: [
      { provider: "OpenRouter", ok: false, error: "Timeout" },
      { provider: "Mistral", ok: true },
    ],
  });
}

async function run() {
  const db = new MockDB();
  await seedMetrics(db);

  const token = await signJWT(
    { sub: "user-metrics-1", exp: Math.floor(Date.now() / 1000) + 3600 },
    "test-secret"
  );

  const checks = [];

  const estimateUnauth = await onMetricsEstimateGet(makeContext({ db, path: "/api/metrics/estimate" }));
  checks.push(report("Estimate sem auth retorna 401", estimateUnauth.status === 401, `status=${estimateUnauth.status}`));

  const estimateAuth = await onMetricsEstimateGet(makeContext({ db, token, path: "/api/metrics/estimate" }));
  const estimateJson = await toJson(estimateAuth);
  checks.push(report("Estimate autenticado retorna 200", estimateAuth.status === 200, `status=${estimateAuth.status}`));
  checks.push(report("Estimate inclui endpoint generate", typeof estimateJson?.endpoints?.generate === "object"));
  checks.push(report("Estimate inclui endpoint explain", typeof estimateJson?.endpoints?.explain === "object"));

  const summaryUnauth = await onMetricsSummaryGet(makeContext({ db, path: "/api/metrics/summary" }));
  checks.push(report("Summary sem auth retorna 401", summaryUnauth.status === 401, `status=${summaryUnauth.status}`));

  const summaryAuth = await onMetricsSummaryGet(makeContext({ db, token, path: "/api/metrics/summary?windowHours=24" }));
  const summaryJson = await toJson(summaryAuth);
  checks.push(report("Summary autenticado retorna 200", summaryAuth.status === 200, `status=${summaryAuth.status}`));
  checks.push(report("Summary retorna providers", Array.isArray(summaryJson?.providers) && summaryJson.providers.length > 0));
  checks.push(report("Summary retorna errorBuckets", Array.isArray(summaryJson?.errorBuckets)));

  const adminNoSecret = await onMetricsAiGet(makeContext({ db, path: "/api/metrics/ai" }));
  checks.push(report("Admin sem secret retorna 403", adminNoSecret.status === 403, `status=${adminNoSecret.status}`));

  const adminWrongSecret = await onMetricsAiGet(makeContext({ db, path: "/api/metrics/ai", adminSecret: "errado" }));
  checks.push(report("Admin com secret invalido retorna 403", adminWrongSecret.status === 403, `status=${adminWrongSecret.status}`));

  const adminOk = await onMetricsAiGet(makeContext({ db, path: "/api/metrics/ai?windowHours=24", adminSecret: "metrics-admin-123" }));
  const adminJson = await toJson(adminOk);
  checks.push(report("Admin com secret valido retorna 200", adminOk.status === 200, `status=${adminOk.status}`));
  checks.push(report("Admin retorna providers", Array.isArray(adminJson?.providers) && adminJson.providers.length > 0));
  checks.push(report("Admin retorna recentErrors", Array.isArray(adminJson?.recentErrors)));

  const allOk = checks.every(Boolean);
  console.log("-");
  console.log(allOk ? "RESULTADO FINAL: PASS" : "RESULTADO FINAL: FAIL");
  if (!allOk) process.exitCode = 1;
}

run().catch((err) => {
  console.error("Falha ao executar smoke test de metrics:", err);
  process.exit(1);
});
