// Billing checkout API:
// - POST: cria sessão de Checkout no Stripe e registra intenção de assinatura via `upsertSubscription`.
// - Requer `STRIPE_SECRET_KEY` no ambiente; opera em modo sombra quando `BILLING_SHADOW_MODE` está habilitado.
import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { upsertSubscription } from "../../_lib/billing.js";

function isShadowMode(context) {
  return context.env.BILLING_SHADOW_MODE !== "0";
}

function getOrigin(context) {
  return new URL(context.request.url).origin;
}

async function createStripeCheckoutSession(context, payload) {
  const stripeKey = context.env.STRIPE_SECRET_KEY;
  if (!stripeKey) {
    throw new Error("STRIPE_SECRET_KEY não configurada.");
  }

  const origin = getOrigin(context);
  const params = new URLSearchParams();

  params.set("mode", "subscription");
  params.set("line_items[0][price]", payload.priceId);
  params.set("line_items[0][quantity]", "1");
  params.set("success_url", payload.successUrl || `${origin}/?billing=success`);
  params.set("cancel_url", payload.cancelUrl || `${origin}/?billing=cancel`);
  params.set("client_reference_id", payload.userId);
  params.set("metadata[user_id]", payload.userId);
  params.set("metadata[plan_code]", payload.planCode || "paid");
  params.set("metadata[shadow_mode]", payload.shadowMode ? "1" : "0");
  params.set("allow_promotion_codes", "true");

  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  const data = await response.json();
  if (!response.ok) {
    const msg = data?.error?.message || "Falha ao criar checkout no Stripe.";
    throw new Error(msg);
  }

  return data;
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);

  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const body = await context.request.json();
    const priceId = typeof body.priceId === "string" ? body.priceId.trim() : "";
    const planCode = typeof body.planCode === "string" ? body.planCode.trim() : "paid";

    if (!priceId) {
      return trackedJson(context, trace, { error: "priceId é obrigatório." }, 400);
    }

    const shadowMode = isShadowMode(context);

    const session = await createStripeCheckoutSession(context, {
      userId,
      priceId,
      planCode,
      successUrl: body.successUrl,
      cancelUrl: body.cancelUrl,
      shadowMode,
    });

    // Shadow mode: registramos intenção de assinatura sem alterar acesso/plano.
    await upsertSubscription(context, {
      userId,
      provider: "stripe",
      providerCustomerId: session.customer || null,
      providerSubscriptionId: session.subscription || null,
      planCode,
      status: "checkout_started",
      shadowMode,
    });

    return trackedJson(context, trace, {
      success: true,
      shadowMode,
      checkoutUrl: session.url,
      sessionId: session.id,
      note: shadowMode
        ? "Cobrança em modo sombra: assinatura registrada sem bloquear funcionalidades."
        : "Checkout criado com cobrança ativa.",
    });
  } catch (err) {
    const status = err.message?.includes("STRIPE_SECRET_KEY") ? 503 : 500;
    return trackedJson(context, trace, { error: err.message }, status, { error: err });
  }
}
