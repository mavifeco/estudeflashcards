// functions/api/metrics/estimate.js
// GET: retorna apenas estimativas de latência (p50/p90/avg) para `generate`,
// com cache em memória (60s) e consulta limitada no D1 (sem expor contagens globais).

import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { getAiEstimateSummary } from "../../_lib/ai-metrics.js";

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);

  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const summary = await getAiEstimateSummary(context, { windowHours: 24 });
    return trackedJson(context, trace, summary, 200);
  } catch (err) {
    console.error("[metrics/estimate] Erro interno:", err);
    return trackedJson(context, trace, { error: "Erro interno ao calcular estimativa." }, 500, {
      error: err,
    });
  }
}
