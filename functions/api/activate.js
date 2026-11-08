// functions/api/activate.js
// GET  → retorna o status da chave do usuário logado
// POST → valida e vincula uma chave ao usuário

import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { trackEvent, trackEventOnce } from "./analytics.js";
import { PLAN_LIMITS } from "../_lib/entitlements.js";
import { evaluateRateLimit } from "../_lib/rate-limit.js";

const LIMITS = PLAN_LIMITS;

// Retorna a data atual no fuso de Brasília
function todayBrasilia() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

// ── GET /api/activate ────────────────────────────────────────────────────────
// Retorna o tipo e limite da chave do usuário, e quantas gerações usou hoje.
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

    // Busca a chave vinculada ao usuário
    const keyRow = await context.env.DB.prepare(
      "SELECT type, activated_at FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();

    const type = keyRow?.type ?? "free";
    const inactiveType = type === "deleted" || type === "expired";
    const effectiveType = inactiveType ? "free" : type;
    const limit = LIMITS[effectiveType] ?? 1;

    // Busca o uso de hoje
    const logRow = await context.env.DB.prepare(
      "SELECT count FROM generation_log WHERE user_id = ? AND log_date = ?"
    ).bind(userId, today).first();

    const usedToday = logRow?.count ?? 0;

    // Calcula validade restante (paid e test têm 365 dias)
    let expiresAt = null;
    if ((effectiveType === "paid" || effectiveType === "test") && keyRow) {
      // Se activated_at não existe (chave antiga), atualiza agora
      if (!keyRow.activated_at) {
        const now = new Date().toISOString();
        await context.env.DB.prepare(
          "UPDATE activation_keys SET activated_at = ? WHERE used_by = ?"
        ).bind(now, userId).run();
        keyRow.activated_at = now;
      }
      const d = new Date(keyRow.activated_at);
      d.setDate(d.getDate() + 365);
      expiresAt = d.toISOString();
    }

    // Chaves `deleted`/`expired` e chaves fora da validade contam como free.
    const dateExpired = !!expiresAt && new Date(expiresAt) < new Date();
    const inactive = inactiveType || dateExpired;

    return respond({
      hasKey: !!keyRow && !inactive,
      type: inactive ? "free" : type,
      limit: inactive ? LIMITS.free : limit,
      planLimits: LIMITS,
      usedToday,
      expiresAt,
      expired: inactive,
    });

  } catch (err) {
    return respond({ error: "Erro interno ao processar a ativação." }, 500, { error: err });
  }
}

// ── POST /api/activate ───────────────────────────────────────────────────────
// Body: { key: "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" }
// Valida a chave, vincula ao usuário e retorna o tipo liberado.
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

    const { key } = body;

    if (!key || typeof key !== "string") {
      return respond({ error: "Chave não informada." }, 400);
    }

    const normalizedKey = key.trim().toUpperCase();

    // Valida o formato: 6 blocos de 5 chars separados por traço
    if (!/^[A-Z0-9]{5}(-[A-Z0-9]{5}){5}$/.test(normalizedKey)) {
      return respond({ error: "Formato de chave inválido." }, 400);
    }

    // Busca a chave no banco
    const keyRow = await context.env.DB.prepare(
      "SELECT key, type, used_by FROM activation_keys WHERE key = ?"
    ).bind(normalizedKey).first();

    if (!keyRow) {
      return respond({ error: "Chave inválida. Verifique e tente novamente." }, 404);
    }

    // Chaves deletadas/expiradas não podem ser reativadas por ninguém.
    if (keyRow.type === "deleted" || keyRow.type === "expired") {
      return respond({ error: "Esta chave não está mais ativa." }, 410);
    }

    if (keyRow.used_by && keyRow.used_by !== userId) {
      return respond({ error: "Esta chave já foi utilizada por outra conta." }, 409);
    }

    // Se a chave já pertence a este usuário, apenas confirma
    if (keyRow.used_by === userId) {
      return respond({ success: true, type: keyRow.type, limit: LIMITS[keyRow.type] ?? 1, alreadyLinked: true });
    }

    // Verifica se este usuário já tem outra chave vinculada
    const existingKey = await context.env.DB.prepare(
      "SELECT key, type, activated_at FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();

    if (existingKey) {
      // Verifica se a chave existente já expirou (365 dias) ou é free/deleted
      let isExpired = false;
      if (existingKey.activated_at && (existingKey.type === "paid" || existingKey.type === "test")) {
        const exp = new Date(existingKey.activated_at);
        exp.setDate(exp.getDate() + 365);
        if (exp < new Date()) isExpired = true;
      } else if (existingKey.type === "deleted" || existingKey.type === "free") {
        isExpired = true;
      }

      if (!isExpired) {
        return respond({ error: "Sua conta já possui uma chave de ativação ativa." }, 409);
      }

      // Desvincula a chave expirada para permitir a ativação da renovação
      await context.env.DB.prepare(
        "UPDATE activation_keys SET used_by = NULL, type = 'expired' WHERE key = ?"
      ).bind(existingKey.key).run();
    }

    // Vincula a chave ao usuário
    const now = new Date().toISOString();
    await context.env.DB.prepare(
      "UPDATE activation_keys SET used_by = ?, activated_at = ? WHERE key = ?"
    ).bind(userId, now, normalizedKey).run();

    // Calcula data de expiração (365 dias a partir de hoje para paid e test)
    let expiresAt = null;
    if (keyRow.type === "paid" || keyRow.type === "test") {
      const d = new Date();
      d.setDate(d.getDate() + 365);
      expiresAt = d.toISOString();
    }

    trackEvent(context, {
      userId,
      eventName: "activation_success",
      metadata: { keyType: keyRow.type },
    });

    if (keyRow.type === "paid") {
      trackEventOnce(context, {
        userId,
        eventName: "paid_conversion",
        onceKey: `paid_conversion:${userId}`,
        metadata: { source: "activation_key" },
      });
    }

    return respond({
      success: true,
      type: keyRow.type,
      limit: LIMITS[keyRow.type] ?? 3,
      expiresAt,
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

    // Busca a chave vinculada ao usuário
    const keyRow = await context.env.DB.prepare(
      "SELECT key FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();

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