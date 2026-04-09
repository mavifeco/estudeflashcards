// login.js - file purpose: .js code
// functions/api/auth/login.js
// Endpoint POST — valida o token Google OAuth, cria sessão JWT e define cookie de autenticação.

import { signJWT, buildAuthCookie, getUserIdFromRequest } from "./jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";

// Re-export for backward compatibility during migration
export { getUserIdFromRequest as extractUserIdFromJWT };
export { getUserIdFromRequest };

// Função para validar token do Google
async function validateGoogleToken(token) {
  try {
    const response = await fetch("https://www.googleapis.com/oauth2/v1/userinfo", {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!response.ok) {
      throw new Error("Token inválido");
    }

    const user = await response.json();
    if (user.verified_email === false) {
      throw new Error("Conta Google não verificada");
    }
    return user;
  } catch (err) {
    throw new Error("Falha ao validar token: " + err.message);
  }
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  try {
    const secret = context.env.JWT_SECRET;
    if (!secret) {
      return trackedJson(context, trace, { error: "JWT_SECRET não configurado no servidor." }, 500);
    }

    const data = await context.request.json();
    const googleToken = data.credential;

    if (!googleToken) {
      return trackedJson(context, trace, { error: "Token do Google não fornecido" }, 400);
    }

    const googleUser = await validateGoogleToken(googleToken);

    const userId = googleUser.id;
    const email = googleUser.email;
    const name = googleUser.name;

    let user = await context.env.DB.prepare(
      "SELECT * FROM users WHERE google_id = ?"
    ).bind(userId).first();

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

    const jwtToken = await signJWT(
      {
        sub: user.id,
        email: user.email,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 86400,
      },
      secret
    );

    return trackedJson(
      context,
      trace,
      {
        token: jwtToken,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          google_id: user.google_id
        }
      }
      ,
      200,
      {
        headers: {
          "Set-Cookie": buildAuthCookie(jwtToken),
        },
      }
    );

  } catch (err) {
    console.error("Erro no login:", err);
    return trackedJson(context, trace, { error: err.message }, 500, { error: err });
  }
}
