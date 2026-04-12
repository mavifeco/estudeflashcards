// Billing utilities:
// - manage billing_subscriptions and billing_events tables in D1/SQLite
// - normalize provider webhook events (Stripe) and extract user references
// - verify webhook signatures (timing-safe) and provide upsert/get helpers
// Intended to be used from server-side endpoints (webhooks/admin) via context.env.DB.
const encoder = new TextEncoder();

let billingSchemaReadyPromise = null;

function isoFromUnix(unixSec) {
  if (unixSec === null || unixSec === undefined) return null;
  const n = Number(unixSec);
  if (!Number.isFinite(n)) return null;
  return new Date(n * 1000).toISOString();
}

function pickPlanCode(obj = {}) {
  if (obj.metadata?.plan_code) return obj.metadata.plan_code;
  const item = obj.items?.data?.[0];
  if (!item) return null;
  return item.price?.lookup_key || item.price?.id || null;
}

function safeJson(value) {
  try {
    return JSON.stringify(value ?? {});
  } catch {
    return "{}";
  }
}

function normalizeStatus(eventType, obj = {}) {
  if (eventType === "invoice.payment_failed") return "past_due";
  if (eventType === "customer.subscription.deleted") return "canceled";
  if (eventType === "checkout.session.completed") {
    return obj.payment_status === "paid" ? "active" : "incomplete";
  }
  return obj.status || "unknown";
}

export async function ensureBillingSchema(context) {
  if (!billingSchemaReadyPromise) {
    billingSchemaReadyPromise = (async () => {
      await context.env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS billing_subscriptions (
          user_id TEXT PRIMARY KEY,
          provider TEXT NOT NULL,
          provider_customer_id TEXT,
          provider_subscription_id TEXT,
          plan_code TEXT,
          status TEXT NOT NULL,
          current_period_end TEXT,
          trial_end TEXT,
          cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
          shadow_mode INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`
      ).run();

      await context.env.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_billing_subscriptions_customer ON billing_subscriptions(provider_customer_id)"
      ).run();

      await context.env.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_billing_subscriptions_subscription ON billing_subscriptions(provider_subscription_id)"
      ).run();

      await context.env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS billing_events (
          id TEXT PRIMARY KEY,
          provider TEXT NOT NULL,
          event_id TEXT NOT NULL UNIQUE,
          event_type TEXT NOT NULL,
          user_id TEXT,
          payload TEXT NOT NULL,
          created_at TEXT NOT NULL
        )`
      ).run();

      await context.env.DB.prepare(
        "CREATE INDEX IF NOT EXISTS idx_billing_events_type_ts ON billing_events(event_type, created_at)"
      ).run();
    })().catch((err) => {
      billingSchemaReadyPromise = null;
      throw err;
    });
  }

  return billingSchemaReadyPromise;
}

export async function getUserSubscription(context, userId) {
  await ensureBillingSchema(context);
  const row = await context.env.DB.prepare(
    `SELECT user_id, provider, provider_customer_id, provider_subscription_id,
            plan_code, status, current_period_end, trial_end,
            cancel_at_period_end, shadow_mode, created_at, updated_at
     FROM billing_subscriptions
     WHERE user_id = ?
     LIMIT 1`
  ).bind(userId).first();

  if (!row) return null;

  return {
    userId: row.user_id,
    provider: row.provider,
    providerCustomerId: row.provider_customer_id,
    providerSubscriptionId: row.provider_subscription_id,
    planCode: row.plan_code,
    status: row.status,
    currentPeriodEnd: row.current_period_end,
    trialEnd: row.trial_end,
    cancelAtPeriodEnd: row.cancel_at_period_end === 1,
    shadowMode: row.shadow_mode === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function saveBillingEvent(context, { provider, eventId, eventType, userId, payload }) {
  await ensureBillingSchema(context);
  await context.env.DB.prepare(
    `INSERT OR IGNORE INTO billing_events (id, provider, event_id, event_type, user_id, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      provider,
      eventId,
      eventType,
      userId || null,
      safeJson(payload),
      new Date().toISOString()
    )
    .run();
}

export async function findUserIdByBillingRefs(context, { customerId, subscriptionId }) {
  await ensureBillingSchema(context);

  if (subscriptionId) {
    const bySub = await context.env.DB.prepare(
      "SELECT user_id FROM billing_subscriptions WHERE provider_subscription_id = ? LIMIT 1"
    ).bind(subscriptionId).first();
    if (bySub?.user_id) return bySub.user_id;
  }

  if (customerId) {
    const byCustomer = await context.env.DB.prepare(
      "SELECT user_id FROM billing_subscriptions WHERE provider_customer_id = ? LIMIT 1"
    ).bind(customerId).first();
    if (byCustomer?.user_id) return byCustomer.user_id;
  }

  return null;
}

export async function upsertSubscription(context, {
  userId,
  provider = "stripe",
  providerCustomerId = null,
  providerSubscriptionId = null,
  planCode = null,
  status = "unknown",
  currentPeriodEnd = null,
  trialEnd = null,
  cancelAtPeriodEnd = false,
  shadowMode = true,
}) {
  await ensureBillingSchema(context);

  const now = new Date().toISOString();
  await context.env.DB.prepare(
    `INSERT INTO billing_subscriptions (
      user_id, provider, provider_customer_id, provider_subscription_id,
      plan_code, status, current_period_end, trial_end,
      cancel_at_period_end, shadow_mode, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      provider = excluded.provider,
      provider_customer_id = COALESCE(excluded.provider_customer_id, billing_subscriptions.provider_customer_id),
      provider_subscription_id = COALESCE(excluded.provider_subscription_id, billing_subscriptions.provider_subscription_id),
      plan_code = COALESCE(excluded.plan_code, billing_subscriptions.plan_code),
      status = excluded.status,
      current_period_end = COALESCE(excluded.current_period_end, billing_subscriptions.current_period_end),
      trial_end = COALESCE(excluded.trial_end, billing_subscriptions.trial_end),
      cancel_at_period_end = excluded.cancel_at_period_end,
      shadow_mode = excluded.shadow_mode,
      updated_at = excluded.updated_at`
  )
    .bind(
      userId,
      provider,
      providerCustomerId,
      providerSubscriptionId,
      planCode,
      status,
      currentPeriodEnd,
      trialEnd,
      cancelAtPeriodEnd ? 1 : 0,
      shadowMode ? 1 : 0,
      now,
      now
    )
    .run();
}

function extractUserIdFromObject(obj = {}) {
  if (obj.metadata?.user_id) return obj.metadata.user_id;
  if (obj.client_reference_id) return obj.client_reference_id;
  return null;
}

export function normalizeStripeEvent(event) {
  const eventType = event?.type || "unknown";
  const obj = event?.data?.object || {};

  const subscriptionId = obj.subscription || (obj.object === "subscription" ? obj.id : null);
  const customerId = obj.customer || null;
  const userId = extractUserIdFromObject(obj);

  return {
    eventType,
    eventId: event?.id || crypto.randomUUID(),
    userId,
    providerCustomerId: customerId,
    providerSubscriptionId: subscriptionId,
    planCode: pickPlanCode(obj),
    status: normalizeStatus(eventType, obj),
    currentPeriodEnd: isoFromUnix(obj.current_period_end),
    trialEnd: isoFromUnix(obj.trial_end),
    cancelAtPeriodEnd: obj.cancel_at_period_end === true,
    rawObject: obj,
  };
}

function toHex(buffer) {
  return [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

export async function verifyStripeSignature({ payload, signatureHeader, secret, toleranceSec = 300 }) {
  if (!signatureHeader || !secret) return false;

  const parts = signatureHeader.split(",").map((p) => p.trim());
  const timestampPart = parts.find((p) => p.startsWith("t="));
  const v1Parts = parts.filter((p) => p.startsWith("v1="));

  if (!timestampPart || v1Parts.length === 0) return false;

  const timestamp = Number(timestampPart.slice(2));
  if (!timestamp || Number.isNaN(timestamp)) return false;

  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - timestamp);
  if (ageSec > toleranceSec) return false;

  const signedPayload = `${timestamp}.${payload}`;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(signedPayload));
  const expected = toHex(digest);

  return v1Parts.some((part) => timingSafeEqual(expected, part.slice(3)));
}
