// Entitlements utilities:
// - Centraliza regras de permissões e limites por plano (generate/explain/beta/priority).
// - Resolve entitlements combinando: activation keys (chaves de ativação), billing (assinaturas), e overrides manuais.
// - Exporta: `resolveUserEntitlements`, `setEntitlementOverride`, `removeEntitlementOverride`, `isEntitlementsShadowMode`.
// - Persistência: cria/usa a tabela `user_entitlement_overrides` em D1/SQLite via `context.env.DB`.
// Uso: endpoints server-side (webhooks, admin) devem chamar `resolveUserEntitlements(context, userId)`
//       para obter a visão atual das permissões do usuário (enforced vs simulated) e `setEntitlementOverride`
//       para ajustes manuais por usuário.
import { ensureBillingSchema, getUserSubscription } from "./billing.js";

const ENTITLEMENTS_BY_PLAN = {
  free: {
    can_access_generate: true,
    can_access_explain: false,
    can_access_beta: false,
    can_access_priority_models: false,
    generate_daily_limit: 3,
    explain_daily_limit: 0,
  },
  paid: {
    can_access_generate: true,
    can_access_explain: true,
    can_access_beta: false,
    can_access_priority_models: true,
    generate_daily_limit: 30,
    explain_daily_limit: 1,
  },
  test: {
    can_access_generate: true,
    can_access_explain: true,
    can_access_beta: true,
    can_access_priority_models: true,
    generate_daily_limit: 50,
    explain_daily_limit: 3,
  },
  dev: {
    can_access_generate: true,
    can_access_explain: true,
    can_access_beta: true,
    can_access_priority_models: true,
    generate_daily_limit: null,
    explain_daily_limit: null,
  },
};

let entitlementsSchemaReadyPromise = null;

function normalizePlan(plan) {
  if (plan === "free" || plan === "paid" || plan === "test" || plan === "dev") return plan;
  return "free";
}

function normalizeBillingPlan(planCode) {
  if (!planCode || typeof planCode !== "string") return null;
  const p = planCode.toLowerCase();
  if (p.includes("dev")) return "dev";
  if (p.includes("test")) return "test";
  if (p.includes("paid") || p.includes("pro") || p.includes("premium")) return "paid";
  if (p.includes("free")) return "free";
  return null;
}

function billingIsActive(status) {
  return status === "active" || status === "trialing";
}

function copyEntitlements(plan) {
  return { ...(ENTITLEMENTS_BY_PLAN[plan] || ENTITLEMENTS_BY_PLAN.free) };
}

export function isEntitlementsShadowMode(context) {
  return context.env.ENTITLEMENTS_SHADOW_MODE !== "0";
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

async function getUserKeyPlan(context, userId) {
  const row = await context.env.DB.prepare(
    "SELECT type, activated_at FROM activation_keys WHERE used_by = ? LIMIT 1"
  ).bind(userId).first();

  if (!row) return "free";

  let plan = normalizePlan(row.type);
  if ((plan === "paid" || plan === "test") && row.activated_at) {
    const exp = new Date(row.activated_at);
    exp.setDate(exp.getDate() + 365);
    if (exp < new Date()) plan = "free";
  }

  return plan;
}

async function getUserEntitlementOverrides(context, userId) {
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
}

function mergeEntitlements(base, overrides) {
  return { ...base, ...overrides };
}

export async function resolveUserEntitlements(context, userId) {
  await ensureBillingSchema(context);

  const keyPlan = await getUserKeyPlan(context, userId);
  const subscription = await getUserSubscription(context, userId);
  const billingPlan = normalizeBillingPlan(subscription?.planCode);
  const billingActive = billingIsActive(subscription?.status);

  const enforcedPlan = keyPlan;
  const simulatedPlan = billingActive && billingPlan ? billingPlan : keyPlan;

  const overrides = await getUserEntitlementOverrides(context, userId);

  const entitlementsEnforced = mergeEntitlements(copyEntitlements(enforcedPlan), overrides);
  const entitlementsSimulated = mergeEntitlements(copyEntitlements(simulatedPlan), overrides);

  const differences = Object.keys(entitlementsSimulated)
    .filter((k) => entitlementsSimulated[k] !== entitlementsEnforced[k])
    .map((k) => ({
      key: k,
      enforced: entitlementsEnforced[k],
      simulated: entitlementsSimulated[k],
    }));

  return {
    shadowMode: isEntitlementsShadowMode(context),
    keyPlan,
    billing: {
      active: billingActive,
      status: subscription?.status || null,
      planCode: subscription?.planCode || null,
      mappedPlan: billingPlan,
      shadowMode: subscription?.shadowMode ?? true,
    },
    enforcedPlan,
    simulatedPlan,
    entitlementsEnforced,
    entitlementsSimulated,
    overrides,
    differences,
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
