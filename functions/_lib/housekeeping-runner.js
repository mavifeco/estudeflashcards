// functions/_lib/housekeeping-runner.js
// Rotina central de limpeza de registros antigos no D1, compartilhada entre
// o endpoint administrativo (/api/admin/housekeeping) e execução oportunista em background.

const OPPORTUNISTIC_INTERVAL_MS = 12 * 3600 * 1000;
let lastOpportunisticRunMs = 0;

export async function runHousekeeping(db) {
  if (!db) {
    throw new Error("Banco de dados indisponível");
  }

  const nowMs = Date.now();
  const twentyFourHoursAgoMs = nowMs - 86400 * 1000;
  const sixtyDaysAgoIso = new Date(nowMs - 60 * 86400 * 1000).toISOString();
  const ninetyDaysAgoIso = new Date(nowMs - 90 * 86400 * 1000).toISOString();
  const nowSeconds = Math.floor(nowMs / 1000);

  let rateLimitCounters = 0;
  try {
    const rlRes = await db.prepare(
      "DELETE FROM rate_limit_counters WHERE window_start < ?"
    ).bind(twentyFourHoursAgoMs).run();
    rateLimitCounters = rlRes?.meta?.changes ?? 0;
  } catch (err) {
    console.error("[housekeeping] Falha ao purgar rate_limit_counters:", err);
  }

  let aiMetrics = 0;
  try {
    const metricsRes = await db.prepare(
      "DELETE FROM ai_request_metrics WHERE created_at < ?"
    ).bind(sixtyDaysAgoIso).run();
    aiMetrics = metricsRes?.meta?.changes ?? 0;
  } catch (err) {
    console.error("[housekeeping] Falha ao purgar ai_request_metrics:", err);
  }

  let analyticsEvents = 0;
  try {
    const analyticsRes = await db.prepare(
      "DELETE FROM analytics_events WHERE event_ts < ?"
    ).bind(ninetyDaysAgoIso).run();
    analyticsEvents = analyticsRes?.meta?.changes ?? 0;
  } catch (err) {
    console.error("[housekeeping] Falha ao purgar analytics_events:", err);
  }

  let revokedTokens = 0;
  try {
    const revokedRes = await db.prepare(
      "DELETE FROM revoked_tokens WHERE expires_at < ?"
    ).bind(nowSeconds).run();
    revokedTokens = revokedRes?.meta?.changes ?? 0;
  } catch (err) {
    console.error("[housekeeping] Falha ao purgar revoked_tokens:", err);
  }

  let deletedCards = 0;
  try {
    const cardsRes = await db.prepare(
      "DELETE FROM cards WHERE deleted_at IS NOT NULL AND deleted_at < ?"
    ).bind(ninetyDaysAgoIso).run();
    deletedCards = cardsRes?.meta?.changes ?? 0;
  } catch {
    // Tabela cards pode ainda não existir antes da migration 0003
  }

  let deletedReviewLogs = 0;
  try {
    const logsRes = await db.prepare(
      "DELETE FROM review_logs WHERE deleted_at IS NOT NULL AND deleted_at < ?"
    ).bind(ninetyDaysAgoIso).run();
    deletedReviewLogs = logsRes?.meta?.changes ?? 0;
  } catch {
    // Tabela review_logs pode ainda não existir antes da migration 0003
  }

  return {
    purged: {
      rateLimitCounters,
      aiMetrics,
      analyticsEvents,
      revokedTokens,
      deletedCards,
      deletedReviewLogs,
    },
    timestamp: new Date().toISOString(),
  };
}

/**
 * Executa limpeza oportunista em background (máximo 1× a cada 12h por isolate)
 * sem bloquear a resposta ao usuário.
 */
export function maybeRunOpportunisticHousekeeping(context) {
  const db = context?.env?.DB;
  if (!db) return false;

  const nowMs = Date.now();
  if (lastOpportunisticRunMs && nowMs - lastOpportunisticRunMs < OPPORTUNISTIC_INTERVAL_MS) {
    return false;
  }

  lastOpportunisticRunMs = nowMs;
  const task = runHousekeeping(db).catch((err) => {
    console.error("[housekeeping] Falha na limpeza oportunista:", err);
  });

  if (typeof context.waitUntil === "function") {
    try {
      context.waitUntil(task);
    } catch {
      // ignora em ambiente sem waitUntil ativo
    }
  }

  return true;
}

export function resetOpportunisticHousekeepingForTest() {
  lastOpportunisticRunMs = 0;
}
