import { signJWT } from "../functions/api/auth/jwt-utils.js";
import { onRequestGet as onBillingStatusGet } from "../functions/api/billing/status.js";
import { onRequestPost as onBillingCheckoutPost } from "../functions/api/billing/checkout.js";
import { onRequestPost as onBillingWebhookPost } from "../functions/api/billing/webhook.js";

class MockDB {
  constructor() {
    this.subscriptions = new Map();
    this.eventsByEventId = new Map();
  }

  _getByCustomer(customerId) {
    for (const row of this.subscriptions.values()) {
      if (row.provider_customer_id === customerId) return row;
    }
    return null;
  }

  _getBySubscription(subscriptionId) {
    for (const row of this.subscriptions.values()) {
      if (row.provider_subscription_id === subscriptionId) return row;
    }
    return null;
  }

  prepare(sql) {
    const db = this;

    const handlers = {
      async first(args = []) {
        if (sql.includes("FROM billing_subscriptions") && sql.includes("WHERE user_id = ?")) {
          return db.subscriptions.get(args[0]) || null;
        }

        if (sql.includes("WHERE provider_subscription_id = ?")) {
          const row = db._getBySubscription(args[0]);
          return row ? { user_id: row.user_id } : null;
        }

        if (sql.includes("WHERE provider_customer_id = ?")) {
          const row = db._getByCustomer(args[0]);
          return row ? { user_id: row.user_id } : null;
        }

        return null;
      },

      async all() {
        return { results: [] };
      },

      async run(args = []) {
        if (sql.includes("INSERT INTO billing_subscriptions")) {
          const [
            userId,
            provider,
            providerCustomerId,
            providerSubscriptionId,
            planCode,
            status,
            currentPeriodEnd,
            trialEnd,
            cancelAtPeriodEnd,
            shadowMode,
            createdAt,
            updatedAt,
          ] = args;

          const existing = db.subscriptions.get(userId);
          db.subscriptions.set(userId, {
            user_id: userId,
            provider,
            provider_customer_id: providerCustomerId ?? existing?.provider_customer_id ?? null,
            provider_subscription_id: providerSubscriptionId ?? existing?.provider_subscription_id ?? null,
            plan_code: planCode ?? existing?.plan_code ?? null,
            status,
            current_period_end: currentPeriodEnd ?? existing?.current_period_end ?? null,
            trial_end: trialEnd ?? existing?.trial_end ?? null,
            cancel_at_period_end: cancelAtPeriodEnd,
            shadow_mode: shadowMode,
            created_at: existing?.created_at ?? createdAt,
            updated_at: updatedAt,
          });
        }

        if (sql.includes("INSERT OR IGNORE INTO billing_events")) {
          const eventId = args[2];
          if (!db.eventsByEventId.has(eventId)) {
            db.eventsByEventId.set(eventId, {
              id: args[0],
              provider: args[1],
              event_id: args[2],
              event_type: args[3],
              user_id: args[4],
              payload: args[5],
              created_at: args[6],
            });
          }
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

function makeContext({ token = null, db, method = "GET", path = "/api/billing/status", body = null, env = {}, headers = {} }) {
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
      BILLING_SHADOW_MODE: "1",
      STRIPE_SECRET_KEY: "sk_test_mock",
      STRIPE_WEBHOOK_SECRET: "",
      BILLING_ALLOW_INSECURE_WEBHOOK: "1",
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
  const userId = "user-billing-1";
  const token = await signJWT({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 }, "test-secret");

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const target = typeof url === "string" ? url : url.url;
    if (target.includes("api.stripe.com/v1/checkout/sessions")) {
      return new Response(
        JSON.stringify({
          id: "cs_test_123",
          url: "https://checkout.stripe.com/pay/cs_test_123",
          customer: "cus_test_123",
          subscription: "sub_test_123",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${target}`);
  };

  const checks = [];

  const statusUnauth = await onBillingStatusGet(makeContext({ db }));
  checks.push(report("billing status sem auth retorna 401", statusUnauth.status === 401, `status=${statusUnauth.status}`));

  const statusAuth = await onBillingStatusGet(makeContext({ db, token }));
  const statusAuthJson = await toJson(statusAuth);
  checks.push(report("billing status autenticado retorna 200", statusAuth.status === 200, `status=${statusAuth.status}`));
  checks.push(report("billing status em shadow mode", statusAuthJson?.shadowMode === true));

  const checkoutMissingPrice = await onBillingCheckoutPost(
    makeContext({ db, token, method: "POST", path: "/api/billing/checkout", body: {} })
  );
  checks.push(report("checkout sem priceId retorna 400", checkoutMissingPrice.status === 400, `status=${checkoutMissingPrice.status}`));

  const checkoutOk = await onBillingCheckoutPost(
    makeContext({
      db,
      token,
      method: "POST",
      path: "/api/billing/checkout",
      body: { priceId: "price_test_123", planCode: "paid" },
    })
  );
  const checkoutOkJson = await toJson(checkoutOk);
  checks.push(report("checkout com priceId retorna 200", checkoutOk.status === 200, `status=${checkoutOk.status}`));
  checks.push(report("checkout retorna URL", typeof checkoutOkJson?.checkoutUrl === "string" && checkoutOkJson.checkoutUrl.length > 0));

  const webhookPayload = {
    id: "evt_test_123",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_123",
        object: "checkout.session",
        customer: "cus_test_123",
        subscription: "sub_test_123",
        payment_status: "paid",
        metadata: {
          user_id: userId,
          plan_code: "paid",
        },
      },
    },
  };

  const webhookRes = await onBillingWebhookPost(
    makeContext({
      db,
      method: "POST",
      path: "/api/billing/webhook",
      body: webhookPayload,
      headers: { "Content-Type": "application/json" },
    })
  );
  const webhookJson = await toJson(webhookRes);
  checks.push(report("webhook retorna 200", webhookRes.status === 200, `status=${webhookRes.status}`));
  checks.push(report("webhook indica user linked", webhookJson?.userLinked === true));

  const statusAfter = await onBillingStatusGet(makeContext({ db, token }));
  const statusAfterJson = await toJson(statusAfter);
  checks.push(report("status apos webhook possui subscription", !!statusAfterJson?.subscription));
  checks.push(report("status apos webhook reflete active", statusAfterJson?.subscription?.status === "active", `status=${statusAfterJson?.subscription?.status}`));

  globalThis.fetch = originalFetch;

  const allOk = checks.every(Boolean);
  console.log("-");
  console.log(allOk ? "RESULTADO FINAL: PASS" : "RESULTADO FINAL: FAIL");
  if (!allOk) process.exitCode = 1;
}

run().catch((err) => {
  console.error("Falha ao executar smoke test de billing:", err);
  process.exit(1);
});
