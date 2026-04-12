// Metrics CSV export (admin):
// - GET: retorna CSV com linhas da tabela `ai_request_metrics` filtrável por janela, provider e limite.
// - Autenticação: header `x-admin-secret` comparado com `AI_METRICS_ADMIN_SECRET` ou `FEATURE_FLAGS_ADMIN_SECRET`.
// - Uso: útil para análises offline, auditoria e exportação rápida de métricas.
import { createRequestTrace, trackedJson } from "../observability.js";

function isAdminAuthorized(context) {
  const headerSecret = context.request.headers.get("x-admin-secret");
  const envSecret = context.env.AI_METRICS_ADMIN_SECRET || context.env.FEATURE_FLAGS_ADMIN_SECRET || "";
  if (!envSecret) return { ok: false, reason: "missing-secret" };
  if (headerSecret !== envSecret) return { ok: false, reason: "invalid-secret" };
  return { ok: true };
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);

  try {
    const auth = isAdminAuthorized(context);
    if (!auth.ok) {
      if (auth.reason === "missing-secret") {
        return trackedJson(context, trace, { error: "Admin secret não configurado" }, 503);
      }
      return trackedJson(context, trace, { error: "Não autorizado" }, 403);
    }

    const url = new URL(context.request.url);
    const windowHours = Number(url.searchParams.get("windowHours") || "24");
    const provider = url.searchParams.get("provider") || null;
    const limit = Math.min(5000, Number(url.searchParams.get("limit") || "1000"));

    let sql = `SELECT id, created_at, endpoint, status, duration_ms, provider_final, providers_json, error_code, error_message, user_id, key_type
               FROM ai_request_metrics
               WHERE created_at >= datetime('now', ?)`;
    const params = [`-${windowHours} hours`];

    if (provider) {
      sql += " AND (provider_final = ? OR providers_json LIKE ? )";
      params.push(provider, `%\"provider\":\"${provider}\"%`);
    }

    sql += " ORDER BY created_at DESC LIMIT ?";
    params.push(limit.toString());

    const rows = await context.env.DB.prepare(sql).bind(...params).all();
    const results = (rows && rows.results) || [];

    const headers = ["id","created_at","endpoint","status","duration_ms","provider_final","providers_json","error_code","error_message","user_id","key_type"];
    const csvRows = [headers.join(",")];

    for (const r of results) {
      const vals = headers.map((h) => {
        const v = r[h] == null ? "" : String(r[h]);
        const s = v.replace(/"/g, '""');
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
