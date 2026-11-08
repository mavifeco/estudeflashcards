// functions/api/admin/housekeeping.js
// POST: Rotina de limpeza periódica de métricas antigas e contadores de rate limit expirados.
// Protegido por x-admin-secret ou perfil 'dev'.

import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, trackedJson } from "../observability.js";
import { isDevUser, verifyAdminSecret } from "../../_lib/security.js";

async function isAuthorized(context) {
  const secret = await verifyAdminSecret(context, {
    headerNames: ["x-admin-secret", "authorization"],
    envKeys: ["HOUSEKEEPING_ADMIN_SECRET", "ADMIN_SECRET"],
  });

  if (secret.ok) return true;

  const userId = await getUserIdFromRequest(context);
  return isDevUser(context, userId);
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);

  try {
    const authorized = await isAuthorized(context);
    if (!authorized) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    // 1. Purga rate limit counters com mais de 24 horas.
    // `window_start` é gravado em milissegundos por `evaluateRateLimit`.
    const twentyFourHoursAgoMs = Date.now() - 86400 * 1000;
    const rlRes = await context.env.DB.prepare(
      "DELETE FROM rate_limit_counters WHERE window_start < ?"
    ).bind(twentyFourHoursAgoMs).run();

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

    // 4. Purga tokens revogados já expirados (expires_at em segundos).
    let revokedRes = null;
    try {
      const nowSeconds = Math.floor(Date.now() / 1000);
      revokedRes = await context.env.DB.prepare(
        "DELETE FROM revoked_tokens WHERE expires_at < ?"
      ).bind(nowSeconds).run();
    } catch (err) {
      console.error("[housekeeping] Falha ao purgar revoked_tokens:", err);
    }

    return trackedJson(context, trace, {
      success: true,
      purged: {
        rateLimitCounters: rlRes?.meta?.changes ?? 0,
        aiMetrics: metricsRes?.meta?.changes ?? 0,
        analyticsEvents: analyticsRes?.meta?.changes ?? 0,
        revokedTokens: revokedRes?.meta?.changes ?? 0,
      },
      timestamp: new Date().toISOString(),
    }, 200);
  } catch (err) {
    return trackedJson(context, trace, { error: err.message || "Erro no housekeeping" }, 500, { error: err });
  }
}
