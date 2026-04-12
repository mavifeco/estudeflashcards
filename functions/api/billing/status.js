// Billing status API:
// - GET: retorna status de assinatura do usuário, indicativo de `shadowMode` e se o billing está configurado.
// - Uso: consulta `getUserSubscription` em ../../_lib/billing.js.
import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { getUserSubscription } from "../../_lib/billing.js";

function isShadowMode(context) {
  return context.env.BILLING_SHADOW_MODE !== "0";
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);

  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const subscription = await getUserSubscription(context, userId);

    return trackedJson(context, trace, {
      shadowMode: isShadowMode(context),
      provider: "stripe",
      billingEnabled: !!context.env.STRIPE_SECRET_KEY,
      subscription,
    });
  } catch (err) {
    return trackedJson(context, trace, { error: err.message }, 500, { error: err });
  }
}
