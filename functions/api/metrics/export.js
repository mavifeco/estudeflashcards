// Metrics CSV export (admin):
// - GET: retorna CSV com linhas da tabela `ai_request_metrics` filtrável por janela, provider e limite.
// - Autenticação: header `x-admin-secret` comparado com `AI_METRICS_ADMIN_SECRET` ou `FEATURE_FLAGS_ADMIN_SECRET`.
// - Uso: útil para análises offline, auditoria e exportação rápida de métricas.
import { createRequestTrace, trackedJson } from "../observability.js";
import { verifyAdminSecret } from "../../_lib/security.js";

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

    const rawWindowHours = Number(url.searchParams.get("windowHours") || "24");
    const windowHours = Number.isFinite(rawWindowHours)
      ? Math.min(720, Math.max(1, Math.floor(rawWindowHours)))
      : 24;

    const rawProvider = url.searchParams.get("provider");
    const provider = rawProvider && /^[a-zA-Z0-9._:/-]{1,80}$/.test(rawProvider)
      ? rawProvider
      : null;

    const rawLimit = Number(url.searchParams.get("limit") || "1000");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(5000, Math.max(1, Math.floor(rawLimit)))
      : 1000;

    let sql = `SELECT id, created_at, endpoint, status, duration_ms, provider_final, providers_json, error_code, error_message, user_id, key_type
               FROM ai_request_metrics
               WHERE created_at >= datetime('now', ?)`;
    const params = [`-${windowHours} hours`];

    if (provider) {
      sql += " AND (provider_final = ? OR providers_json LIKE ? )";
      params.push(provider, `%"provider":"${provider}"%`);
    }

    sql += " ORDER BY created_at DESC LIMIT ?";
    params.push(limit.toString());

    const rows = await context.env.DB.prepare(sql).bind(...params).all();
    const results = (rows && rows.results) || [];

    const headers = ["id","created_at","endpoint","status","duration_ms","provider_final","providers_json","error_code","error_message","user_id","key_type"];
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
      },
    });
  } catch (err) {
    return trackedJson(context, trace, { error: err.message || "Erro interno" }, 500, { error: err });
  }
}
