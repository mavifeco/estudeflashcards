// functions/api/auth/me.js
// GET: Retorna dados do usuário autenticado e aplica sliding session quando o JWT
// estiver a menos de 5 dias de expirar. Remove cookie órfão se usuário não existir.

import {
  buildAuthCookie,
  buildLogoutCookie,
  getAuthContextFromRequest,
  SESSION_TTL_SECONDS,
  signJWT,
  SLIDING_REFRESH_THRESHOLD_SECONDS,
} from "./jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);
  try {
    const auth = await getAuthContextFromRequest(context);
    setTraceUserId(trace, auth?.userId || null);

    if (!auth?.userId) {
      return trackedJson(context, trace, { user: null }, 401);
    }

    const user = await context.env.DB.prepare(
      "SELECT id, email, name, google_id FROM users WHERE id = ? LIMIT 1"
    ).bind(auth.userId).first();

    if (!user) {
      return trackedJson(
        context,
        trace,
        { user: null },
        404,
        {
          headers: {
            "Set-Cookie": buildLogoutCookie(),
          },
        }
      );
    }

    const headers = {};
    const nowSeconds = Math.floor(Date.now() / 1000);
    const remainingSeconds = (auth.payload?.exp || 0) - nowSeconds;

    if (remainingSeconds > 0 && remainingSeconds < SLIDING_REFRESH_THRESHOLD_SECONDS && context.env.JWT_SECRET) {
      const freshJwt = await signJWT(
        {
          sub: user.id,
          email: user.email,
          jti: crypto.randomUUID(),
          iat: nowSeconds,
          exp: nowSeconds + SESSION_TTL_SECONDS,
        },
        context.env.JWT_SECRET
      );
      headers["Set-Cookie"] = buildAuthCookie(freshJwt);
    }

    return trackedJson(
      context,
      trace,
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          google_id: user.google_id,
        },
      },
      200,
      { headers }
    );
  } catch (err) {
    console.error("[auth/me] Erro ao buscar usuário:", err);
    return trackedJson(context, trace, { error: "Falha ao obter dados do usuário." }, 500, { error: err });
  }
}
