// Entitlements API endpoint:
// - GET: retorna entitlements resolvidos para o usuário autenticado.
// - POST: endpoint admin para definir/remover overrides de entitlement (usuário dev + x-admin-secret).
// - Integra com: ../_lib/entitlements.js (resolveUserEntitlements, setEntitlementOverride, removeEntitlementOverride).
// - Persistência: `user_entitlement_overrides` em D1/SQLite.
import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import {
  removeEntitlementOverride,
  resolveUserEntitlements,
  setEntitlementOverride,
} from "../_lib/entitlements.js";
import { requireDevAdmin } from "../_lib/security.js";

function validEntitlementKey(key) {
  return /^[a-z0-9_]{3,80}$/i.test(key || "");
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);

  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const data = await resolveUserEntitlements(context, userId);

    return trackedJson(context, trace, {
      userId,
      ...data,
    });
  } catch (err) {
    return trackedJson(context, trace, { error: "Erro interno ao consultar entitlements." }, 500, { error: err });
  }
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);

  try {
    const actor = await getUserIdFromRequest(context);
    setTraceUserId(trace, actor);

    if (!actor) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    // Escrita administrativa exige usuário com chave `dev` + segredo válido.
    const admin = await requireDevAdmin(context, {
      envKeys: ["ENTITLEMENTS_ADMIN_SECRET"],
      userId: actor,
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
    const entitlementKey = typeof body?.entitlementKey === "string" ? body.entitlementKey.trim() : "";

    if (!targetUserId || !entitlementKey) {
      return trackedJson(context, trace, { error: "userId e entitlementKey são obrigatórios." }, 400);
    }

    if (!validEntitlementKey(entitlementKey)) {
      return trackedJson(context, trace, { error: "entitlementKey inválido." }, 400);
    }

    if (body?.remove === true) {
      await removeEntitlementOverride(context, { userId: targetUserId, entitlementKey });
      const snapshot = await resolveUserEntitlements(context, targetUserId);
      return trackedJson(context, trace, {
        success: true,
        removed: true,
        userId: targetUserId,
        entitlementKey,
        snapshot,
      });
    }

    if (!("entitlementValue" in (body || {}))) {
      return trackedJson(context, trace, { error: "entitlementValue é obrigatório quando remove=false." }, 400);
    }

    await setEntitlementOverride(context, {
      userId: targetUserId,
      entitlementKey,
      entitlementValue: body.entitlementValue,
    });

    const snapshot = await resolveUserEntitlements(context, targetUserId);

    return trackedJson(context, trace, {
      success: true,
      removed: false,
      userId: targetUserId,
      entitlementKey,
      entitlementValue: body.entitlementValue,
      snapshot,
    });
  } catch (err) {
    return trackedJson(context, trace, { error: "Erro interno ao atualizar entitlements." }, 500, { error: err });
  }
}
