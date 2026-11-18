// Feature Flags API:
// - GET: retorna flags resolvidas por tipo de chave e overrides do usuário.
// - POST: admin define override de flag por usuário (cabeçalho `x-admin-secret` + usuário dev).
// - Persiste overrides em `user_feature_flags` via D1/SQLite.
import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { requireDevAdmin } from "../_lib/security.js";
import { ENTITLEMENTS_BY_PLAN, resolveUserEntitlements } from "../_lib/entitlements.js";

function getBaseFlagsForPlan(plan) {
  const src = ENTITLEMENTS_BY_PLAN[plan] || ENTITLEMENTS_BY_PLAN.free;
  return {
    can_access_generate: Boolean(src.can_access_generate),
    can_access_beta: Boolean(src.can_access_beta),
    can_manage_flags: Boolean(src.can_manage_flags),
  };
}

let flagsSchemaReadyPromise = null;

async function ensureFlagsSchema(context) {
  if (!flagsSchemaReadyPromise) {
    flagsSchemaReadyPromise = (async () => {
      await context.env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS user_feature_flags (
          user_id TEXT NOT NULL,
          flag_name TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, flag_name)
        )`
      ).run();
    })().catch((err) => {
      flagsSchemaReadyPromise = null;
      throw err;
    });
  }

  return flagsSchemaReadyPromise;
}

async function getUserFlagOverrides(context, userId) {
  await ensureFlagsSchema(context);

  const rows = await context.env.DB.prepare(
    "SELECT flag_name, enabled FROM user_feature_flags WHERE user_id = ?"
  ).bind(userId).all();

  const result = {};
  for (const row of rows.results || []) {
    result[row.flag_name] = row.enabled === 1;
  }

  return result;
}

function resolveFlagsForKeyType(keyType, overrides = {}) {
  const base = getBaseFlagsForPlan(keyType);
  return { ...base, ...overrides };
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const resolved = await resolveUserEntitlements(context, userId);
    const keyType = resolved.enforcedPlan;
    const overrides = await getUserFlagOverrides(context, userId);
    const defaultsFromKeyType = getBaseFlagsForPlan(keyType);
    const flags = resolveFlagsForKeyType(keyType, overrides);

    return trackedJson(context, trace, {
      hasKey: resolved.hasKey,
      keyType,
      flags,
      defaultsFromKeyType,
      overrideCount: Object.keys(overrides).length,
    });
  } catch (err) {
    return trackedJson(context, trace, { error: "Erro interno ao consultar feature flags." }, 500, { error: err });
  }
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  try {
    const actorUserId = await getUserIdFromRequest(context);
    setTraceUserId(trace, actorUserId);

    if (!actorUserId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    // Escrita administrativa exige simultaneamente usuário com chave `dev`
    // e segredo administrativo válido (comparação em tempo constante).
    const admin = await requireDevAdmin(context, {
      envKeys: ["FEATURE_FLAGS_ADMIN_SECRET"],
      userId: actorUserId,
    });

    if (!admin.ok) {
      return trackedJson(context, trace, { error: admin.error }, admin.status);
    }

    let body;
    try {
      body = await context.request.json();
    } catch {
      return trackedJson(context, trace, { error: "Corpo da requisição inválido." }, 400);
    }

    const targetUserId = typeof body?.userId === "string" ? body.userId.trim() : "";
    const flagName = typeof body?.flagName === "string" ? body.flagName.trim() : "";
    const enabled = body?.enabled === true;

    if (!targetUserId || !flagName) {
      return trackedJson(context, trace, { error: "userId e flagName são obrigatórios." }, 400);
    }

    if (!/^[a-z0-9_]{3,64}$/i.test(flagName)) {
      return trackedJson(context, trace, { error: "flagName inválido. Use letras, números e underscore." }, 400);
    }

    await ensureFlagsSchema(context);

    if (body?.remove === true) {
      await context.env.DB.prepare(
        "DELETE FROM user_feature_flags WHERE user_id = ? AND flag_name = ?"
      ).bind(targetUserId, flagName).run();

      return trackedJson(context, trace, {
        success: true,
        removed: true,
        userId: targetUserId,
        flagName,
      });
    }

    await context.env.DB.prepare(
      `INSERT INTO user_feature_flags (user_id, flag_name, enabled, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, flag_name) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`
    )
      .bind(targetUserId, flagName, enabled ? 1 : 0, new Date().toISOString())
      .run();

    return trackedJson(context, trace, {
      success: true,
      userId: targetUserId,
      flagName,
      enabled,
    });
  } catch (err) {
    return trackedJson(context, trace, { error: "Erro interno ao atualizar feature flag." }, 500, { error: err });
  }
}
