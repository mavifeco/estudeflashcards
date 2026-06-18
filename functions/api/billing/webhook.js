// Billing webhook endpoint:
// - POST: recebe eventos do Stripe, valida assinatura (STRIPE_WEBHOOK_SECRET) e persiste eventos/assinaturas.
// - Usa: ../../_lib/billing.js (ensureBillingSchema, normalizeStripeEvent, saveBillingEvent, upsertSubscription, verifyStripeSignature).
// - Suporta modo sombra via BILLING_SHADOW_MODE e permite webhooks inseguros quando BILLING_ALLOW_INSECURE_WEBHOOK=1.
import { createRequestTrace, trackedJson } from "../observability.js";
import {
  ensureBillingSchema,
  findUserIdByBillingRefs,
  normalizeStripeEvent,
  saveBillingEvent,
  upsertSubscription,
  verifyStripeSignature,
} from "../../_lib/billing.js";

function isShadowMode(context) {
  return context.env.BILLING_SHADOW_MODE !== "0";
}

function allowInsecureWebhook(context) {
  return context.env.BILLING_ALLOW_INSECURE_WEBHOOK === "1";
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);

  try {
    await ensureBillingSchema(context);

    const stripeSecret = context.env.STRIPE_WEBHOOK_SECRET;
    const signature = context.request.headers.get("stripe-signature");
    const rawBody = await context.request.text();

    if (!stripeSecret && !allowInsecureWebhook(context)) {
      return trackedJson(context, trace, { error: "STRIPE_WEBHOOK_SECRET não configurada." }, 503);
    }

    if (stripeSecret) {
      const valid = await verifyStripeSignature({
        payload: rawBody,
        signatureHeader: signature,
        secret: stripeSecret,
      });
      if (!valid) {
        return trackedJson(context, trace, { error: "Assinatura de webhook inválida." }, 400);
      }
    }

    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return trackedJson(context, trace, { error: "Payload inválido." }, 400);
    }

    const normalized = normalizeStripeEvent(event);

    const userIdFromRefs = await findUserIdByBillingRefs(context, {
      customerId: normalized.providerCustomerId,
      subscriptionId: normalized.providerSubscriptionId,
    });

    const resolvedUserId = normalized.userId || userIdFromRefs;

    await saveBillingEvent(context, {
      provider: "stripe",
      eventId: normalized.eventId,
      eventType: normalized.eventType,
      userId: resolvedUserId,
      payload: event,
    });

    if (resolvedUserId) {
      await upsertSubscription(context, {
        userId: resolvedUserId,
        provider: "stripe",
        providerCustomerId: normalized.providerCustomerId,
        providerSubscriptionId: normalized.providerSubscriptionId,
        planCode: normalized.planCode,
        status: normalized.status,
        currentPeriodEnd: normalized.currentPeriodEnd,
        trialEnd: normalized.trialEnd,
        cancelAtPeriodEnd: normalized.cancelAtPeriodEnd,
        shadowMode: isShadowMode(context),
      });
    }

    return trackedJson(context, trace, {
      success: true,
      shadowMode: isShadowMode(context),
      received: normalized.eventType,
      userLinked: !!resolvedUserId,
      note: "Webhook processado sem bloqueio de acesso (modo sombra).",
    });
  } catch (err) {
    return trackedJson(context, trace, { error: err.message }, 500, { error: err });
  }
}
