// Metrics summary API:
// - GET: retorna um resumo operacional das requisições de IA para usuários autenticados
//   (endpoints, p50/p90/avg, successRate, providers e erros recentes).
// - Usa: ../../_lib/ai-metrics.js (getAiOperationsSummary).
import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { getAiOperationsSummary } from "../../_lib/ai-metrics.js";

function buildErrorBuckets(recentErrors) {
  const map = new Map();

  for (const err of recentErrors || []) {
    const key = err?.errorCode || "unknown";
    map.set(key, (map.get(key) || 0) + 1);
  }

  return [...map.entries()]
    .map(([errorCode, count]) => ({ errorCode, count }))
    .sort((a, b) => b.count - a.count);
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);

  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const url = new URL(context.request.url);
    const windowHours = Number(url.searchParams.get("windowHours") || "24");
    const summary = await getAiOperationsSummary(context, { windowHours });

    const safeSummary = {
      generatedAt: summary.generatedAt,
      windowHours: summary.windowHours,
      endpoints: summary.endpoints,
      providers: summary.providers,
      errorBuckets: buildErrorBuckets(summary.recentErrors),
    };

    return trackedJson(context, trace, safeSummary, 200);
  } catch (err) {
    return trackedJson(context, trace, { error: err.message || "Erro interno" }, 500, {
      error: err,
    });
  }
}
