// functions/api/metrics/summary.js
// GET: resumo operacional das requisições de IA, restrito a usuários `dev` ou `test`.

import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { getAiOperationsSummary, sanitizeWindowHours } from "../../_lib/ai-metrics.js";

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

async function getActiveKeyType(context, userId) {
  let keyRow = null;
  try {
    keyRow = await context.env.DB.prepare(
      "SELECT type, activated_at, expires_at FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();
  } catch {
    keyRow = await context.env.DB.prepare(
      "SELECT type, activated_at FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();
  }

  if (!keyRow) return "free";
  const type = keyRow.type;
  if (type === "dev") return "dev";
  if (type !== "paid" && type !== "test") return "free";

  let expiresAt = keyRow.expires_at || null;
  if (!expiresAt && keyRow.activated_at) {
    const d = new Date(keyRow.activated_at);
    if (!Number.isNaN(d.getTime())) {
      d.setDate(d.getDate() + 365);
      expiresAt = d.toISOString();
    }
  }
  if (expiresAt && new Date(expiresAt) < new Date()) return "free";
  return type;
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);

  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const keyType = await getActiveKeyType(context, userId);
    if (keyType !== "dev" && keyType !== "test") {
      return trackedJson(context, trace, { error: "Acesso negado." }, 403);
    }

    const url = new URL(context.request.url);
    const windowHours = sanitizeWindowHours(url.searchParams.get("windowHours"), 24);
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
    console.error("[metrics/summary] Erro interno:", err);
    return trackedJson(context, trace, { error: "Erro interno ao consultar métricas." }, 500, {
      error: err,
    });
  }
}
