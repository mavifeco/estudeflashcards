// functions/api/auth/login.js
// Endpoint POST — valida o token Google OAuth, cria sessão JWT e define cookie de autenticação.

import { signJWT, buildAuthCookie, getUserIdFromRequest } from "./jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { evaluateRateLimit } from "../../_lib/rate-limit.js";
import { timingSafeEqual } from "../../_lib/security.js";


// Re-export for backward compatibility during migration
export { getUserIdFromRequest as extractUserIdFromJWT };
export { getUserIdFromRequest };

// Função para validar token do Google.
// Retorna o payload de usuário do Google ou null na falha.
async function validateGoogleToken(token) {
  if (!token) return null;

  try {
    const response = await fetch("https://www.googleapis.com/oauth2/v1/userinfo", {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok) {
      return null;
    }

    const user = await response.json();
    if (!user?.email || user.verified_email === false) {
      return null;
    }
    return user;
  } catch {
    return null;
  }
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  try {
    const secret = context.env.JWT_SECRET;
    if (!secret) {
      return trackedJson(context, trace, { error: "JWT_SECRET não configurado no servidor." }, 500);
    }

    // Rate limit por IP com bloqueio duro, mesmo em modo `monitor`.
    // Protege tanto o login Google quanto o login por chave dev contra brute force.
    const rateLimit = await evaluateRateLimit(context, {
      userId: null,
      keyType: "free",
      endpoint: "auth-login",
      limitsByKeyType: { free: null },
      defaultUserLimit: null,
      defaultIpLimit: 10,
      defaultWindowSeconds: 60,
      envWindowKey: "RATE_LIMIT_LOGIN_WINDOW_SECONDS",
      envIpLimitKey: "RATE_LIMIT_LOGIN_IP_LIMIT",
    });

    if (rateLimit.exceeded) {
      return trackedJson(context, trace, {
        error: "Muitas tentativas de login. Aguarde um minuto e tente novamente.",
      }, 429, {
        headers: {
          ...rateLimit.headers,
          "Retry-After": rateLimit.headers["X-RateLimit-Reset"] || "60",
        },
        extra: { rate_limit: rateLimit.telemetry },
      });
    }

    let data;
    try {
      data = await context.request.json();
    } catch {
      return trackedJson(context, trace, { error: "Corpo da requisição inválido." }, 400);
    }

    const loginMethod = data.loginMethod || "google";
    const credential = data.credential;

    let googleUser;
    let user;

    if (loginMethod === "access_key") {
      const normalizedKey = String(credential || "").trim();

      const devAccessKey = context.env.DEV_ACCESS_KEY;
      if (!devAccessKey) {
        return trackedJson(context, trace, { error: "Acesso de desenvolvimento não configurado no servidor." }, 503);
      }

      if (!(await timingSafeEqual(normalizedKey, devAccessKey))) {
        return trackedJson(context, trace, { error: "Chave de acesso inválida." }, 401);
      }

      const keyRow = await context.env.DB.prepare(
        "SELECT key, type, used_by FROM activation_keys WHERE key = ? LIMIT 1"
      ).bind(normalizedKey).first();

      if (!keyRow) {
        return trackedJson(context, trace, { error: "Chave de acesso não encontrada no banco." }, 404);
      }

      if (keyRow.type !== "dev") {
        return trackedJson(context, trace, { error: "Essa chave não é do tipo dev." }, 403);
      }

      if (!keyRow.used_by) {
        return trackedJson(context, trace, { error: "Essa chave dev ainda não está vinculada a um usuário." }, 409);
      }

      user = await context.env.DB.prepare(
        "SELECT * FROM users WHERE id = ? LIMIT 1"
      ).bind(keyRow.used_by).first();

      if (!user) {
        return trackedJson(context, trace, { error: "Usuário vinculado à chave dev não encontrado no banco." }, 404);
      }

      googleUser = {
        id: user.id,
        email: user.email,
        name: user.name,
        verified_email: true,
      };
    } else {
      if (!credential) {
        return trackedJson(context, trace, { error: "Método de login inválido." }, 400);
      }

      googleUser = await validateGoogleToken(credential);
      if (!googleUser) {
        return trackedJson(context, trace, { error: "Falha ao autenticar com o Google. Tente novamente." }, 401);
      }

      user = await context.env.DB.prepare(
        "SELECT * FROM users WHERE google_id = ? OR email = ? LIMIT 1"
      ).bind(googleUser.id, googleUser.email).first();
    }

    const userId = googleUser.id;
    const email = googleUser.email;
    const name = googleUser.name;

    if (!user) {
      const newUserId = `user-${crypto.randomUUID()}`;
      await context.env.DB.prepare(
        "INSERT INTO users (id, email, name, google_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(newUserId, email, name, userId, new Date().toISOString(), new Date().toISOString())
        .run();

      user = { id: newUserId, email, name, google_id: userId };
    }

    setTraceUserId(trace, user.id);

    const nowSeconds = Math.floor(Date.now() / 1000);
    const jwtToken = await signJWT(
      {
        sub: user.id,
        email: user.email,
        jti: crypto.randomUUID(),
        iat: nowSeconds,
        exp: nowSeconds + 86400,
      },
      secret
    );

    // O token vai apenas no cookie HttpOnly; nunca no corpo da resposta.
    return trackedJson(
      context,
      trace,
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          google_id: user.google_id
        }
      },
      200,
      {
        headers: {
          "Set-Cookie": buildAuthCookie(jwtToken),
        },
      }
    );

  } catch (err) {
    console.error("Erro no login:", err);
    return trackedJson(context, trace, { error: "Erro interno ao processar o login." }, 500, { error: err });
  }
}