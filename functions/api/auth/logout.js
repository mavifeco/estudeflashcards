// functions/api/auth/logout.js
// Endpoint POST — encerra a sessão, revoga o JWT e invalida o cookie HttpOnly no navegador.

import { buildLogoutCookie, getTokenFromRequest, revokeJWT } from "./jwt-utils.js";
import { createRequestTrace, trackedJson } from "../observability.js";

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);

  // Revoga o JWT no servidor para que o cookie não possa ser reutilizado.
  try {
    const token = getTokenFromRequest(context.request);
    if (token) await revokeJWT(context, token);
  } catch (err) {
    console.error("[logout] Falha ao revogar token:", err);
  }

  return trackedJson(
    context,
    trace,
    { success: true, message: "Sessão encerrada com sucesso." },
    200,
    {
      headers: {
        "Set-Cookie": buildLogoutCookie(),
      },
    }
  );
}
