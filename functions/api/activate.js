// functions/api/activate.js
// GET    → retorna o status da chave e limites resolvidos do usuário logado
// POST   → valida e vincula atomicamente uma chave ao usuário
// DELETE → invalida permanentemente a chave atual do usuário

import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { trackEvent, trackEventOnce } from "./analytics.js";
import {
  PLAN_LIMITS,
  computeKeyExpiration,
  getActivationKeyByCode,
  getUserActivationKey,
  resolveUserEntitlements,
} from "../_lib/entitlements.js";
import { evaluateRateLimit } from "../_lib/rate-limit.js";

// Retorna a data atual no fuso de Brasília
function todayBrasilia() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

// ── GET /api/activate ────────────────────────────────────────────────────────
// Retorna o tipo, limite e validade resolvidos do usuário, e quantas gerações usou hoje.
export async function onRequestGet(context) {
  const trace = createRequestTrace(context);
  const respond = (body, status = 200, options = {}) => trackedJson(context, trace, body, status, options);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);
    if (!userId) {
      return respond({ error: "Não autorizado" }, 401);
    }

    const today = todayBrasilia();

    // Se a chave antiga paid/test ainda não possui activated_at nem expires_at, registra agora
    const existingRow = await getUserActivationKey(context, userId);
    if (
      existingRow &&
      (existingRow.type === "paid" || existingRow.type === "test") &&
      !existingRow.activated_at &&
      !existingRow.expires_at
    ) {
      const now = new Date().toISOString();
      await context.env.DB.prepare(
        "UPDATE activation_keys SET activated_at = ? WHERE key = ? AND used_by = ?"
      ).bind(now, existingRow.key, userId).run();
    }

    const resolved = await resolveUserEntitlements(context, userId);

    // Busca o uso de hoje
    const logRow = await context.env.DB.prepare(
      "SELECT count FROM generation_log WHERE user_id = ? AND log_date = ?"
    ).bind(userId, today).first();

    const usedToday = logRow?.count ?? 0;

    return respond({
      hasKey: resolved.hasKey,
      type: resolved.enforcedPlan,
      limit: resolved.dailyLimit,
      planLimits: PLAN_LIMITS,
      usedToday,
      expiresAt: resolved.expiresAt,
      expired: resolved.expired,
    });
  } catch (err) {
    return respond({ error: "Erro interno ao processar a ativação." }, 500, { error: err });
  }
}

// ── POST /api/activate ───────────────────────────────────────────────────────
// Body: { key: "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" }
// Valida a chave, vincula atomicamente ao usuário e retorna o plano/limite resolvido.
export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  const respond = (body, status = 200, options = {}) => trackedJson(context, trace, body, status, options);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);
    if (!userId) {
      return respond({ error: "Não autorizado" }, 401);
    }

    // Rate limit duro contra tentativa e erro de chaves de ativação.
    const rateLimit = await evaluateRateLimit(context, {
      userId,
      keyType: "free",
      endpoint: "activate",
      limitsByKeyType: { free: 10 },
      defaultUserLimit: 10,
      defaultIpLimit: 30,
      defaultWindowSeconds: 60,
      envWindowKey: "RATE_LIMIT_ACTIVATE_WINDOW_SECONDS",
      envIpLimitKey: "RATE_LIMIT_ACTIVATE_IP_LIMIT",
    });

    if (rateLimit.exceeded) {
      return respond({
        error: "Muitas tentativas de ativação. Aguarde um minuto e tente novamente.",
      }, 429, {
        headers: {
          ...rateLimit.headers,
          "Retry-After": rateLimit.headers["X-RateLimit-Reset"] || "60",
        },
        extra: { rate_limit: rateLimit.telemetry },
      });
    }

    let body;
    try {
      body = await context.request.json();
    } catch {
      return respond({ error: "Corpo da requisição inválido." }, 400);
    }

    const { key } = body || {};

    if (!key || typeof key !== "string") {
      return respond({ error: "Chave não informada." }, 400);
    }

    const normalizedKey = key.trim().toUpperCase();

    // Valida o formato: 6 blocos de 5 chars separados por traço
    if (!/^[A-Z0-9]{5}(-[A-Z0-9]{5}){5}$/.test(normalizedKey)) {
      return respond({ error: "Formato de chave inválido." }, 400);
    }

    // Busca a chave no banco
    const keyRow = await getActivationKeyByCode(context, normalizedKey);

    if (!keyRow) {
      return respond({ error: "Chave inválida. Verifique e tente novamente." }, 404);
    }

    // Chaves deletadas/expiradas ou vencidas por expires_at não podem ser ativadas.
    const keyStatus = computeKeyExpiration(keyRow);
    if (keyRow.type === "deleted" || keyRow.type === "expired" || keyStatus.expired) {
      return respond({ error: "Esta chave não está mais ativa." }, 410);
    }

    if (keyRow.used_by && keyRow.used_by !== userId) {
      return respond({ error: "Esta chave já foi utilizada por outra conta." }, 409);
    }

    // Se a chave já pertence a este usuário, resolve limites/overrides e confirma
    if (keyRow.used_by === userId) {
      const resolved = await resolveUserEntitlements(context, userId);
      return respond({
        success: true,
        type: resolved.enforcedPlan,
        limit: resolved.dailyLimit,
        expiresAt: resolved.expiresAt,
        alreadyLinked: true,
      });
    }

    // Verifica se este usuário já tem outra chave vinculada
    const existingKey = await getUserActivationKey(context, userId);

    if (existingKey) {
      const existingStatus = computeKeyExpiration(existingKey);
      const isInactiveOrFree =
        existingStatus.inactive ||
        existingStatus.expired ||
        existingStatus.keyPlan === "free";

      if (!isInactiveOrFree) {
        return respond({ error: "Sua conta já possui uma chave de ativação ativa." }, 409);
      }

      // Desvincula a chave expirada/inativa para permitir a ativação da renovação
      const nextOldType = existingKey.type === "deleted" || existingKey.type === "free"
        ? existingKey.type
        : "expired";
      await context.env.DB.prepare(
        "UPDATE activation_keys SET used_by = NULL, type = ? WHERE key = ? AND used_by = ?"
      ).bind(nextOldType, existingKey.key, userId).run();
    }

    // Vincula a chave atomicamente ao usuário (evita race condition entre requisições concorrentes)
    const now = new Date().toISOString();
    const bindResult = await context.env.DB.prepare(
      "UPDATE activation_keys SET used_by = ?, activated_at = ? WHERE key = ? AND (used_by IS NULL OR used_by = '')"
    ).bind(userId, now, normalizedKey).run();

    if (!bindResult?.meta || bindResult.meta.changes === 0) {
      return respond({ error: "Esta chave já foi utilizada por outra conta." }, 409);
    }

    const resolved = await resolveUserEntitlements(context, userId);

    trackEvent(context, {
      userId,
      eventName: "activation_success",
      metadata: { keyType: resolved.enforcedPlan },
    });

    if (resolved.enforcedPlan === "paid") {
      trackEventOnce(context, {
        userId,
        eventName: "paid_conversion",
        onceKey: `paid_conversion:${userId}`,
        metadata: { source: "activation_key" },
      });
    }

    return respond({
      success: true,
      type: resolved.enforcedPlan,
      limit: resolved.dailyLimit,
      expiresAt: resolved.expiresAt,
    });
  } catch (err) {
    return respond({ error: "Erro interno ao processar a ativação." }, 500, { error: err });
  }
}

// ── DELETE /api/activate ─────────────────────────────────────────────────────
// Invalida permanentemente a chave do usuário — sem possibilidade de recuperação.
export async function onRequestDelete(context) {
  const trace = createRequestTrace(context);
  const respond = (body, status = 200, options = {}) => trackedJson(context, trace, body, status, options);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);
    if (!userId) return respond({ error: "Não autorizado" }, 401);

    const keyRow = await getUserActivationKey(context, userId);

    if (!keyRow) return respond({ error: "Nenhuma chave encontrada para esta conta." }, 404);

    // Marca a chave como deletada — type = 'deleted', desvincula do usuário
    // Isso a torna inutilizável: não pode ser reativada por ninguém
    await context.env.DB.prepare(
      "UPDATE activation_keys SET type = 'deleted', used_by = NULL, activated_at = NULL WHERE key = ?"
    ).bind(keyRow.key).run();

    return respond({ success: true });
  } catch (err) {
    return respond({ error: "Erro interno ao processar a ativação." }, 500, { error: err });
  }
}
