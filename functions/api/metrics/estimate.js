// Metrics estimate API:
// - GET: retorna estimativas de latência/tempo para endpoints de IA (p50/p90/avg) usando `getAiEstimateSummary`.
// - Uso: autorizado para usuários autenticados; útil para ajustar UX e informar tempos esperados.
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
    return trackedJson(context, trace, { error: err.message || "Erro interno" }, 500, {
      error: err,
    });
  }
}
