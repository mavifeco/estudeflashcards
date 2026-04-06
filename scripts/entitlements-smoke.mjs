import { signJWT } from "../functions/api/auth/jwt-utils.js";
import { onRequestGet as onEntitlementsGet, onRequestPost as onEntitlementsPost } from "../functions/api/entitlements.js";

class MockDB {
  constructor() {
    this.activationKeys = new Map();
    this.subscriptions = new Map();
    this.entitlementOverrides = new Map();
  }

  prepare(sql) {
    const db = this;

    const handlers = {
      async first(args = []) {
        if (sql.includes("FROM activation_keys") && sql.includes("used_by = ?")) {
          return db.activationKeys.get(args[0]) || null;
        }

        if (sql.includes("FROM billing_subscriptions") && sql.includes("WHERE user_id = ?")) {
          return db.subscriptions.get(args[0]) || null;
        }

        return null;
      },

      async all(args = []) {
        if (sql.includes("FROM user_entitlement_overrides")) {
          const userId = args[0];
          const rows = [...db.entitlementOverrides.entries()]
            .filter(([k]) => k.startsWith(`${userId}::`))
            .map(([k, v]) => ({
              entitlement_key: k.split("::")[1],
              entitlement_value: v,
            }));

          return { results: rows };
        }

        return { results: [] };
      },

      async run(args = []) {
        if (sql.includes("INSERT INTO user_entitlement_overrides")) {
          const [userId, key, val] = args;
          db.entitlementOverrides.set(`${userId}::${key}`, val);
        }

        if (sql.includes("DELETE FROM user_entitlement_overrides")) {
          const [userId, key] = args;
          db.entitlementOverrides.delete(`${userId}::${key}`);
        }

        return { success: true };
      },
    };

    return {
      bind(...args) {
        return {
          first: () => handlers.first(args),
          all: () => handlers.all(args),
          run: () => handlers.run(args),
        };
      },
      run: () => handlers.run([]),
    };
  }
}

function makeContext({ db, token = null, method = "GET", body = null, headers = {}, path = "/api/entitlements", env = {} }) {
  const reqHeaders = new Headers(headers);
  if (token) reqHeaders.set("Authorization", `Bearer ${token}`);

  const request = new Request(`https://example.com${path}`, {
    method,
    headers: reqHeaders,
    body: body ? JSON.stringify(body) : undefined,
  });

  return {
    request,
    env: {
      DB: db,
      JWT_SECRET: "test-secret",
      ENTITLEMENTS_SHADOW_MODE: "1",
      ENTITLEMENTS_ADMIN_SECRET: "ent_admin_123",
      ...env,
    },
    waitUntil() {},
  };
}

function report(label, ok, details = "") {
  const status = ok ? "PASS" : "FAIL";
  const suffix = details ? ` | ${details}` : "";
  console.log(`${status} | ${label}${suffix}`);
  return ok;
}

async function toJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function run() {
  const db = new MockDB();
  const userId = "user-ent-1";

  db.activationKeys.set(userId, {
    type: "free",
    activated_at: null,
  });

  db.subscriptions.set(userId, {
    user_id: userId,
    provider: "stripe",
    provider_customer_id: "cus_ent_1",
    provider_subscription_id: "sub_ent_1",
    plan_code: "paid",
    status: "active",
    current_period_end: null,
    trial_end: null,
    cancel_at_period_end: 0,
    shadow_mode: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const token = await signJWT({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 }, "test-secret");
  const checks = [];

  const unauth = await onEntitlementsGet(makeContext({ db }));
  checks.push(report("GET sem auth retorna 401", unauth.status === 401, `status=${unauth.status}`));

  const get1 = await onEntitlementsGet(makeContext({ db, token }));
  const data1 = await toJson(get1);
  checks.push(report("GET autenticado retorna 200", get1.status === 200, `status=${get1.status}`));
  checks.push(report("Plano enforced segue key free", data1?.enforcedPlan === "free", `enforced=${data1?.enforcedPlan}`));
  checks.push(report("Plano simulado reflete billing paid", data1?.simulatedPlan === "paid", `simulated=${data1?.simulatedPlan}`));

  const postDenied = await onEntitlementsPost(
    makeContext({
      db,
      token,
      method: "POST",
      headers: { "x-admin-secret": "errado" },
      body: { userId, entitlementKey: "can_access_explain", entitlementValue: true },
    })
  );
  checks.push(report("POST com secret invalido retorna 403", postDenied.status === 403, `status=${postDenied.status}`));

  const postOk = await onEntitlementsPost(
    makeContext({
      db,
      token,
      method: "POST",
      headers: { "x-admin-secret": "ent_admin_123" },
      body: { userId, entitlementKey: "can_access_explain", entitlementValue: true },
    })
  );
  const postOkJson = await toJson(postOk);
  checks.push(report("POST override retorna 200", postOk.status === 200, `status=${postOk.status}`));
  checks.push(report("Override aplicado no snapshot", postOkJson?.snapshot?.entitlementsEnforced?.can_access_explain === true));

  const removeOk = await onEntitlementsPost(
    makeContext({
      db,
      token,
      method: "POST",
      headers: { "x-admin-secret": "ent_admin_123" },
      body: { userId, entitlementKey: "can_access_explain", remove: true },
    })
  );
  const removeJson = await toJson(removeOk);
  checks.push(report("POST remove override retorna 200", removeOk.status === 200, `status=${removeOk.status}`));
  checks.push(report("Override removido", removeJson?.removed === true));

  const allOk = checks.every(Boolean);
  console.log("-");
  console.log(allOk ? "RESULTADO FINAL: PASS" : "RESULTADO FINAL: FAIL");
  if (!allOk) process.exitCode = 1;
}

run().catch((err) => {
  console.error("Falha ao executar smoke test de entitlements:", err);
  process.exit(1);
});
