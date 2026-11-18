// functions/api/admin/housekeeping.js
// POST: Rotina de limpeza periódica de métricas antigas, tokens revogados,
// tombstones expirados e contadores de rate limit.
// Protegido por x-admin-secret (HOUSEKEEPING_ADMIN_SECRET / ADMIN_SECRET) ou perfil 'dev'.

import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { isDevUser, verifyAdminSecret } from "../../_lib/security.js";
import { runHousekeeping } from "../../_lib/housekeeping-runner.js";

async function isAuthorized(context) {
  const secret = await verifyAdminSecret(context, {
    headerNames: ["x-admin-secret", "authorization"],
    envKeys: ["HOUSEKEEPING_ADMIN_SECRET", "ADMIN_SECRET"],
  });

  if (secret.ok) return true;

  const userId = await getUserIdFromRequest(context);
  setTraceUserId(context.__trace, userId);
  return isDevUser(context, userId);
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  context.__trace = trace;

  try {
    const authorized = await isAuthorized(context);
    if (!authorized) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const result = await runHousekeeping(context.env.DB);
    return trackedJson(
      context,
      trace,
      {
        success: true,
        ...result,
      },
      200
    );
  } catch (err) {
    console.error("[housekeeping] Erro interno:", err);
    return trackedJson(
      context,
      trace,
      { error: "Erro interno ao executar rotina de limpeza." },
      500,
      { error: err }
    );
  }
}
