// functions/api/auth/logout.js
// Endpoint POST — encerra a sessão e invalida o cookie HttpOnly no navegador.

import { buildLogoutCookie } from "./jwt-utils.js";
import { createRequestTrace, trackedJson } from "../observability.js";

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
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
