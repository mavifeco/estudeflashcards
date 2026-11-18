// functions/api/metrics/ai.js
// GET: painel operacional completo de IA para administradores.

import { createRequestTrace, trackedJson } from "../observability.js";
import { getAiOperationsSummary, sanitizeWindowHours } from "../../_lib/ai-metrics.js";
import { verifyAdminSecret } from "../../_lib/security.js";

async function isAdminAuthorized(context) {
  return verifyAdminSecret(context, {
    envKeys: ["AI_METRICS_ADMIN_SECRET", "FEATURE_FLAGS_ADMIN_SECRET"],
  });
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
    const summary = await getAiOperationsSummary(context, { windowHours });
    return trackedJson(context, trace, summary, 200);
  } catch (err) {
    console.error("[metrics/ai] Erro interno:", err);
    return trackedJson(context, trace, { error: "Erro interno ao consultar métricas." }, 500, {
      error: err,
    });
  }
}
