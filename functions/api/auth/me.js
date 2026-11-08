// functions/api/auth/me.js
// GET: Retorna dados do usuário autenticado a partir do cookie HttpOnly (ou header Bearer de fallback)

import { getUserIdFromRequest } from "./jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { user: null }, 401);
    }

    const user = await context.env.DB.prepare(
      "SELECT id, email, name, google_id FROM users WHERE id = ? LIMIT 1"
    ).bind(userId).first();

    if (!user) {
      return trackedJson(context, trace, { user: null }, 404);
    }

    return trackedJson(context, trace, {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        google_id: user.google_id,
      },
    }, 200);
  } catch (err) {
    console.error("[auth/me] Erro ao buscar usuário:", err);
    return trackedJson(context, trace, { error: "Falha ao obter dados do usuário." }, 500, { error: err });
  }
}
