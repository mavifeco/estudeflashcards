// Sistema de permissões e limites de uso por plano (free/paid/test/dev)
// - Centraliza regras de permissões (generate/beta/priority/flags) e validade
// - Resolve entitlements usando activation keys (com suporte a expires_at) e overrides manuais
// - Exporta: resolveUserEntitlements, setEntitlementOverride, removeEntitlementOverride,
//   isEntitlementsShadowMode, computeKeyExpiration, getUserActivationKey, getActivationKeyByCode,
//   PLAN_LIMITS, ENTITLEMENTS_BY_PLAN

export const PLAN_LIMITS = {
  dev: null,
  test: 50,
  paid: 30,
  free: 3,
};

export const ENTITLEMENTS_BY_PLAN = {
  free: {
    can_access_generate: true,
    can_access_beta: false,
    can_access_priority_models: false,
    can_manage_flags: false,
    generate_daily_limit: PLAN_LIMITS.free,
  },
  paid: {
    can_access_generate: true,
    can_access_beta: false,
    can_access_priority_models: true,
    can_manage_flags: false,
    generate_daily_limit: PLAN_LIMITS.paid,
  },
  test: {
    can_access_generate: true,
    can_access_beta: true,
    can_access_priority_models: true,
    can_manage_flags: false,
    generate_daily_limit: PLAN_LIMITS.test,
  },
  dev: {
    can_access_generate: true,
    can_access_beta: true,
    can_access_priority_models: true,
    can_manage_flags: true,
    generate_daily_limit: PLAN_LIMITS.dev,
  },
};

let entitlementsSchemaReadyPromise = null;

function normalizePlan(plan) {
  if (plan === "free" || plan === "paid" || plan === "test" || plan === "dev") return plan;
  return "free";
}

function copyEntitlements(plan) {
  return { ...(ENTITLEMENTS_BY_PLAN[plan] || ENTITLEMENTS_BY_PLAN.free) };
}

export function isEntitlementsShadowMode(context) {
  return context.env?.ENTITLEMENTS_SHADOW_MODE !== "0";
}

async function ensureEntitlementsSchema(context) {
  if (!entitlementsSchemaReadyPromise) {
    entitlementsSchemaReadyPromise = (async () => {
      await context.env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS user_entitlement_overrides (
          user_id TEXT NOT NULL,
          entitlement_key TEXT NOT NULL,
          entitlement_value TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, entitlement_key)
        )`
      ).run();
    })().catch((err) => {
      entitlementsSchemaReadyPromise = null;
      throw err;
    });
  }

  return entitlementsSchemaReadyPromise;
}

function isMissingExpiresColumnError(err) {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("no such column") && msg.includes("expires_at");
}

export async function getUserActivationKey(context, userId) {
  if (!userId || !context?.env?.DB) return null;
  try {
    return await context.env.DB.prepare(
      "SELECT key, type, used_by, activated_at, expires_at FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();
  } catch (err) {
    if (!isMissingExpiresColumnError(err)) throw err;
    const legacy = await context.env.DB.prepare(
      "SELECT key, type, used_by, activated_at FROM activation_keys WHERE used_by = ? LIMIT 1"
    ).bind(userId).first();
    return legacy ? { ...legacy, expires_at: null } : null;
  }
}

export async function getActivationKeyByCode(context, key) {
  if (!key || !context?.env?.DB) return null;
  try {
    return await context.env.DB.prepare(
      "SELECT key, type, used_by, activated_at, expires_at FROM activation_keys WHERE key = ? LIMIT 1"
    ).bind(key).first();
  } catch (err) {
    if (!isMissingExpiresColumnError(err)) throw err;
    const legacy = await context.env.DB.prepare(
      "SELECT key, type, used_by, activated_at FROM activation_keys WHERE key = ? LIMIT 1"
    ).bind(key).first();
    return legacy ? { ...legacy, expires_at: null } : null;
  }
}

export function computeKeyExpiration(keyRow, nowDate = new Date()) {
  if (!keyRow) {
    return {
      rawType: null,
      keyPlan: "free",
      hasKey: false,
      expiresAt: null,
      expired: false,
      inactive: false,
    };
  }

  const rawType = keyRow.type || "free";
  if (rawType === "deleted" || rawType === "expired") {
    return {
      rawType,
      keyPlan: "free",
      hasKey: false,
      expiresAt: keyRow.expires_at || null,
      expired: true,
      inactive: true,
    };
  }

  const normalized = normalizePlan(rawType);
  if (normalized === "free") {
    return {
      rawType,
      keyPlan: "free",
      hasKey: false,
      expiresAt: null,
      expired: false,
      inactive: false,
    };
  }

  let expiresAt = null;
  if (keyRow.expires_at) {
    expiresAt = keyRow.expires_at;
  } else if ((normalized === "paid" || normalized === "test") && keyRow.activated_at) {
    const exp = new Date(keyRow.activated_at);
    if (!Number.isNaN(exp.getTime())) {
      exp.setDate(exp.getDate() + 365);
      expiresAt = exp.toISOString();
    }
  }

  const parsedExp = expiresAt ? new Date(expiresAt) : null;
  const dateExpired = !!parsedExp && !Number.isNaN(parsedExp.getTime()) && parsedExp < nowDate;

  if (dateExpired) {
    return {
      rawType,
      keyPlan: "free",
      hasKey: false,
      expiresAt,
      expired: true,
      inactive: true,
    };
  }

  return {
    rawType,
    keyPlan: normalized,
    hasKey: true,
    expiresAt,
    expired: false,
    inactive: false,
  };
}

async function getUserEntitlementOverrides(context, userId) {
  try {
    await ensureEntitlementsSchema(context);
    const rows = await context.env.DB.prepare(
      "SELECT entitlement_key, entitlement_value FROM user_entitlement_overrides WHERE user_id = ?"
    ).bind(userId).all();

    const result = {};
    for (const row of rows.results || []) {
      const raw = row.entitlement_value;
      if (raw === "true") result[row.entitlement_key] = true;
      else if (raw === "false") result[row.entitlement_key] = false;
      else if (raw === "null") result[row.entitlement_key] = null;
      else if (!Number.isNaN(Number(raw)) && raw.trim() !== "") result[row.entitlement_key] = Number(raw);
      else result[row.entitlement_key] = raw;
    }

    return result;
  } catch (err) {
    console.warn("[entitlements] Falha segura ao ler user_entitlement_overrides:", err?.message || err);
    return {};
  }
}

function mergeEntitlements(base, overrides) {
  return { ...base, ...overrides };
}

export async function resolveUserEntitlements(context, userId) {
  const keyRow = await getUserActivationKey(context, userId);
  const keyStatus = computeKeyExpiration(keyRow);
  const overrides = await getUserEntitlementOverrides(context, userId);

  const entitlementsEnforced = mergeEntitlements(copyEntitlements(keyStatus.keyPlan), overrides);
  const rawLimit = entitlementsEnforced.generate_daily_limit;
  const fallbackLimit = PLAN_LIMITS[keyStatus.keyPlan] !== undefined
    ? PLAN_LIMITS[keyStatus.keyPlan]
    : PLAN_LIMITS.free;
  const dailyLimit = rawLimit === undefined ? fallbackLimit : rawLimit;

  return {
    shadowMode: isEntitlementsShadowMode(context),
    keyPlan: keyStatus.keyPlan,
    enforcedPlan: keyStatus.keyPlan,
    simulatedPlan: keyStatus.keyPlan,
    hasKey: keyStatus.hasKey,
    expiresAt: keyStatus.expiresAt,
    expired: keyStatus.expired,
    inactive: keyStatus.inactive,
    rawKeyType: keyStatus.rawType,
    dailyLimit,
    planLimits: PLAN_LIMITS,
    entitlementsEnforced,
    entitlementsSimulated: entitlementsEnforced,
    overrides,
    differences: [],
  };
}

export async function setEntitlementOverride(context, {
  userId,
  entitlementKey,
  entitlementValue,
}) {
  await ensureEntitlementsSchema(context);

  const valueAsString = entitlementValue === null
    ? "null"
    : String(entitlementValue);

  await context.env.DB.prepare(
    `INSERT INTO user_entitlement_overrides (user_id, entitlement_key, entitlement_value, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, entitlement_key) DO UPDATE SET
       entitlement_value = excluded.entitlement_value,
       updated_at = excluded.updated_at`
  )
    .bind(userId, entitlementKey, valueAsString, new Date().toISOString())
    .run();
}

export async function removeEntitlementOverride(context, {
  userId,
  entitlementKey,
}) {
  await ensureEntitlementsSchema(context);

  await context.env.DB.prepare(
    "DELETE FROM user_entitlement_overrides WHERE user_id = ? AND entitlement_key = ?"
  ).bind(userId, entitlementKey).run();
}
