// functions/api/admin/housekeeping.js
// POST: Rotina de limpeza periódica de métricas antigas e contadores de rate limit expirados.
// Protegido por x-admin-secret ou perfil 'dev'.

import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, trackedJson } from "../observability.js";

async function isAuthorized(context) {
  const adminSecret = context.env.HOUSEKEEPING_ADMIN_SECRET || context.env.ADMIN_SECRET || context.env.DEV_ACCESS_KEY;
  const providedSecret = context.request.headers.get("x-admin-secret") ||
    context.request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

  if (adminSecret && providedSecret === adminSecret) {
    return true;
  }

  const userId = await getUserIdFromRequest(context);
  if (userId) {
    const keyRow = await context.env.DB.prepare(
      "SELECT type FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();
    if (keyRow?.type === "dev") {
      return true;
    }
  }

  return false;
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);

  try {
    const authorized = await isAuthorized(context);
    if (!authorized) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    // 1. Purga rate limit counters com mais de 24 horas (86.400 segundos)
    const twentyFourHoursAgoEpoch = Math.floor(Date.now() / 1000) - 86400;
    const rlRes = await context.env.DB.prepare(
      "DELETE FROM rate_limit_counters WHERE window_start < ?"
    ).bind(twentyFourHoursAgoEpoch).run();

    // 2. Purga métricas operacionais de IA com mais de 60 dias
    const sixtyDaysAgoIso = new Date(Date.now() - 60 * 86400 * 1000).toISOString();
    const metricsRes = await context.env.DB.prepare(
      "DELETE FROM ai_request_metrics WHERE created_at < ?"
    ).bind(sixtyDaysAgoIso).run();

    // 3. Purga eventos de telemetria com mais de 90 dias
    const ninetyDaysAgoIso = new Date(Date.now() - 90 * 86400 * 1000).toISOString();
    const analyticsRes = await context.env.DB.prepare(
      "DELETE FROM analytics_events WHERE event_ts < ?"
    ).bind(ninetyDaysAgoIso).run();

    return trackedJson(context, trace, {
      success: true,
      purged: {
        rateLimitCounters: rlRes?.meta?.changes ?? 0,
        aiMetrics: metricsRes?.meta?.changes ?? 0,
        analyticsEvents: analyticsRes?.meta?.changes ?? 0,
      },
      timestamp: new Date().toISOString(),
    }, 200);
  } catch (err) {
    return trackedJson(context, trace, { error: err.message || "Erro no housekeeping" }, 500, { error: err });
  }
}
