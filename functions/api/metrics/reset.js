// functions/api/metrics/reset.js
// POST: Reseta/remova métricas recentes do usuário autenticado (default 24h).

import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { ensureAiMetricsSchema } from "../../_lib/ai-metrics.js";

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);
    if (!userId) return trackedJson(context, trace, { error: "Não autorizado" }, 401);

    const url = new URL(context.request.url);
    const windowHours = Math.max(1, Math.min(24 * 30, Number(url.searchParams.get("windowHours") || "24")));

    await ensureAiMetricsSchema(context);

    // Remove métricas do próprio usuário no intervalo solicitado (default 24h)
    await context.env.DB.prepare(
      `DELETE FROM ai_request_metrics WHERE user_id = ? AND created_at >= datetime('now', ?)`
    ).bind(userId, `-${windowHours} hours`).run();

    return trackedJson(context, trace, { ok: true }, 200);
  } catch (err) {
    return trackedJson(context, trace, { error: err.message || "Erro interno" }, 500, { error: err });
  }
}
