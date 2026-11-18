// functions/api/auth/login.js
// Endpoint POST — valida Google OAuth (tokeninfo + userinfo) ou chave dev,
// cria sessão JWT (7 dias) e define cookie HttpOnly SameSite=Lax.

import {
  signJWT,
  buildAuthCookie,
  getUserIdFromRequest,
  SESSION_TTL_SECONDS,
} from "./jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { evaluateRateLimit } from "../../_lib/rate-limit.js";
import { timingSafeEqual } from "../../_lib/security.js";
import { maybeRunOpportunisticHousekeeping } from "../../_lib/housekeeping-runner.js";

// Re-export for backward compatibility during migration
export { getUserIdFromRequest as extractUserIdFromJWT };
export { getUserIdFromRequest };

function isTruthyVerifiedFlag(value) {
  return value === true || value === "true";
}

function getExpectedGoogleClientId(env) {
  const candidate = String(env?.GOOGLE_CLIENT_ID || env?.VITE_GOOGLE_CLIENT_ID || "").trim();
  if (!candidate || candidate.toLowerCase().includes("dummy")) return null;
  return candidate;
}

// Valida token do Google via `tokeninfo` (aud/azp + email_verified) e `userinfo` (perfil).
export async function validateGoogleToken(token, context = {}) {
  if (!token || typeof token !== "string") return null;

  try {
    const tokenInfoUrl = `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(token)}`;
    const userInfoUrl = "https://www.googleapis.com/oauth2/v3/userinfo";

    const [tokenInfoRes, userInfoRes] = await Promise.all([
      fetch(tokenInfoUrl),
      fetch(userInfoUrl, { headers: { Authorization: `Bearer ${token}` } }),
    ]);

    if (!tokenInfoRes.ok || !userInfoRes.ok) {
      return null;
    }

    const [tokenInfo, userInfo] = await Promise.all([
      tokenInfoRes.json().catch(() => null),
      userInfoRes.json().catch(() => null),
    ]);

    if (!tokenInfo?.email || !userInfo?.email) {
      return null;
    }

    if (String(tokenInfo.email).toLowerCase() !== String(userInfo.email).toLowerCase()) {
      return null;
    }

    const tokenVerified = isTruthyVerifiedFlag(tokenInfo.email_verified);
    const userVerified = isTruthyVerifiedFlag(userInfo.email_verified) || isTruthyVerifiedFlag(userInfo.verified_email);
    if (!tokenVerified || !userVerified) {
      return null;
    }

    const expectedClientId = getExpectedGoogleClientId(context?.env);
    if (expectedClientId) {
      const tokenAud = tokenInfo.aud || tokenInfo.azp || "";
      if (tokenAud !== expectedClientId && tokenInfo.azp !== expectedClientId) {
        return null;
      }
    }

    const googleSub = userInfo.sub || userInfo.id || tokenInfo.sub;
    if (!googleSub) {
      return null;
    }

    return {
      id: String(googleSub),
      email: String(userInfo.email),
      name: userInfo.name || String(userInfo.email).split("@")[0],
      verified_email: true,
    };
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

    // Rate limit por IP com bloqueio duro contra brute force no login.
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
        id: user.google_id || user.id,
        email: user.email,
        name: user.name,
        verified_email: true,
      };
    } else {
      if (!credential) {
        return trackedJson(context, trace, { error: "Método de login inválido." }, 400);
      }

      googleUser = await validateGoogleToken(credential, context);
      if (!googleUser) {
        return trackedJson(context, trace, { error: "Falha ao autenticar com o Google. Tente novamente." }, 401);
      }

      user = await context.env.DB.prepare(
        "SELECT * FROM users WHERE google_id = ? OR email = ? LIMIT 1"
      ).bind(googleUser.id, googleUser.email).first();

      if (user && !user.google_id) {
        const nowIso = new Date().toISOString();
        await context.env.DB.prepare(
          "UPDATE users SET google_id = ?, name = COALESCE(NULLIF(name, ''), ?), updated_at = ? WHERE id = ?"
        )
          .bind(googleUser.id, googleUser.name, nowIso, user.id)
          .run();
        user = {
          ...user,
          google_id: googleUser.id,
          name: user.name || googleUser.name,
          updated_at: nowIso,
        };
      }
    }

    if (!user) {
      const newUserId = `user-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      try {
        await context.env.DB.prepare(
          "INSERT INTO users (id, email, name, google_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
        )
          .bind(newUserId, googleUser.email, googleUser.name, googleUser.id, nowIso, nowIso)
          .run();
        user = { id: newUserId, email: googleUser.email, name: googleUser.name, google_id: googleUser.id };
      } catch {
        // Em corrida simultânea no primeiro login, busca o registro recém-inserido
        user = await context.env.DB.prepare(
          "SELECT * FROM users WHERE google_id = ? OR email = ? LIMIT 1"
        ).bind(googleUser.id, googleUser.email).first();
        if (!user) {
          return trackedJson(context, trace, { error: "Falha ao registrar conta." }, 500);
        }
      }
    }

    setTraceUserId(trace, user.id);
    maybeRunOpportunisticHousekeeping(context);

    const nowSeconds = Math.floor(Date.now() / 1000);
    const jwtToken = await signJWT(
      {
        sub: user.id,
        email: user.email,
        jti: crypto.randomUUID(),
        iat: nowSeconds,
        exp: nowSeconds + SESSION_TTL_SECONDS,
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
          google_id: user.google_id,
        },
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
