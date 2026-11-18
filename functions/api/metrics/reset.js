// functions/api/metrics/reset.js
// POST: Reseta métricas recentes de IA do usuário `dev` na janela informada (default 24h).

import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import {
  ensureAiMetricsSchema,
  resetAiEstimateCache,
  sanitizeWindowHours,
} from "../../_lib/ai-metrics.js";
import { isDevUser } from "../../_lib/security.js";

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);
    if (!userId) return trackedJson(context, trace, { error: "Não autorizado" }, 401);

    if (!(await isDevUser(context, userId))) {
      return trackedJson(context, trace, { error: "Acesso negado." }, 403);
    }

    const url = new URL(context.request.url);
    const windowHours = sanitizeWindowHours(url.searchParams.get("windowHours"), 24);
    const cutoffIso = new Date(Date.now() - windowHours * 3600_000).toISOString();

    await ensureAiMetricsSchema(context);

    await context.env.DB.prepare(
      "DELETE FROM ai_request_metrics WHERE user_id = ? AND created_at >= ?"
    ).bind(userId, cutoffIso).run();

    resetAiEstimateCache();

    return trackedJson(context, trace, { ok: true, windowHours }, 200);
  } catch (err) {
    console.error("[metrics/reset] Erro interno:", err);
    return trackedJson(context, trace, { error: "Erro interno ao resetar métricas." }, 500, { error: err });
  }
}
