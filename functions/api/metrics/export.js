// functions/api/metrics/export.js
// GET: retorna CSV com linhas de `ai_request_metrics` para administradores.
// Autenticação: `x-admin-secret` comparado com `AI_METRICS_ADMIN_SECRET` ou `FEATURE_FLAGS_ADMIN_SECRET`.

import { createRequestTrace, trackedJson } from "../observability.js";
import { verifyAdminSecret } from "../../_lib/security.js";
import { sanitizeWindowHours } from "../../_lib/ai-metrics.js";

async function isAdminAuthorized(context) {
  return verifyAdminSecret(context, {
    envKeys: ["AI_METRICS_ADMIN_SECRET", "FEATURE_FLAGS_ADMIN_SECRET"],
  });
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** Neutraliza injeção de fórmula em planilhas (CSV injection). */
function sanitizeCsvValue(value) {
  const str = value == null ? "" : String(value);
  return FORMULA_PREFIX.test(str) ? `'${str}` : str;
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);

  try {
    const auth = await isAdminAuthorized(context);
    if (!auth.ok) {
      if (auth.reason === "missing-secret") {
        return trackedJson(context, trace, { error: "Admin secret não configurado" }, 503);
      }
      return trackedJson(context, trace, { error: "Não autorizado" }, 403);
    }

    const url = new URL(context.request.url);
    const windowHours = sanitizeWindowHours(url.searchParams.get("windowHours"), 24);
    const cutoffIso = new Date(Date.now() - windowHours * 3600_000).toISOString();

    const rawProvider = url.searchParams.get("provider");
    const provider = rawProvider && /^[a-zA-Z0-9._:/-]{1,80}$/.test(rawProvider)
      ? rawProvider
      : null;

    const rawLimit = Number(url.searchParams.get("limit") || "1000");
    const limit = Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(5000, Math.max(1, Math.floor(rawLimit)))
      : 1000;

    const buildQuery = (includeTokenCols) => {
      const cols = includeTokenCols
        ? "id, created_at, endpoint, status, duration_ms, provider_final, model, prompt_tokens, completion_tokens, providers_json, error_code, error_message, user_id, key_type"
        : "id, created_at, endpoint, status, duration_ms, provider_final, providers_json, error_code, error_message, user_id, key_type";
      let sql = `SELECT ${cols} FROM ai_request_metrics WHERE created_at >= ?`;
      const params = [cutoffIso];

      if (provider) {
        sql += " AND (provider_final = ? OR providers_json LIKE ?)";
        params.push(provider, `%"provider":"${provider}"%`);
      }

      sql += " ORDER BY created_at DESC LIMIT ?";
      params.push(limit);
      return { sql, params };
    };

    let includeTokens = true;
    let rows;
    try {
      const q = buildQuery(true);
      rows = await context.env.DB.prepare(q.sql).bind(...q.params).all();
    } catch {
      includeTokens = false;
      const q = buildQuery(false);
      rows = await context.env.DB.prepare(q.sql).bind(...q.params).all();
    }

    const results = (rows && rows.results) || [];
    const headers = includeTokens
      ? ["id", "created_at", "endpoint", "status", "duration_ms", "provider_final", "model", "prompt_tokens", "completion_tokens", "providers_json", "error_code", "error_message", "user_id", "key_type"]
      : ["id", "created_at", "endpoint", "status", "duration_ms", "provider_final", "providers_json", "error_code", "error_message", "user_id", "key_type"];
    const csvRows = [headers.join(",")];

    for (const r of results) {
      const vals = headers.map((h) => {
        const s = sanitizeCsvValue(r[h]).replace(/"/g, '""');
        return `"${s}"`;
      });
      csvRows.push(vals.join(","));
    }

    const csv = csvRows.join("\n");

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename=ai_metrics_${Date.now()}.csv`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[metrics/export] Erro interno:", err);
    return trackedJson(context, trace, { error: "Erro interno ao exportar métricas." }, 500, { error: err });
  }
}
