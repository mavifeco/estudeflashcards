// AI metrics admin API:
// - GET: painel operacional de IA para administradores (p50/p90/avg, providers, erros recentes).
// - Autenticação: header `x-admin-secret` comparado com `AI_METRICS_ADMIN_SECRET` ou `FEATURE_FLAGS_ADMIN_SECRET`.
// - Usa: ../../_lib/ai-metrics.js (getAiOperationsSummary).
import { createRequestTrace, trackedJson } from "../observability.js";
import { getAiOperationsSummary } from "../../_lib/ai-metrics.js";

function isAdminAuthorized(context) {
  const headerSecret = context.request.headers.get("x-admin-secret");
  const envSecret = context.env.AI_METRICS_ADMIN_SECRET || context.env.FEATURE_FLAGS_ADMIN_SECRET || "";
  if (!envSecret) return { ok: false, reason: "missing-secret" };
  if (headerSecret !== envSecret) return { ok: false, reason: "invalid-secret" };
  return { ok: true, reason: null };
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
    const summary = await getAiOperationsSummary(context, { windowHours });
    return trackedJson(context, trace, summary, 200);
  } catch (err) {
    return trackedJson(context, trace, { error: err.message || "Erro interno" }, 500, {
      error: err,
    });
  }
}
