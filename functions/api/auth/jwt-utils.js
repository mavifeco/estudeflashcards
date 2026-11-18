// functions/api/auth/jwt-utils.js
// Utilitários de criação, assinatura (HMAC-SHA256) e verificação de JWTs,
// compatíveis com o runtime Cloudflare Workers (Web Crypto API).

const encoder = new TextEncoder();

// Janela máxima aceita para tokens emitidos, duração padrão da sessão (7d)
// e limiar de renovação deslizante (< 5d restantes).
export const MAX_TOKEN_AGE_SECONDS = 30 * 86400;
export const SESSION_TTL_SECONDS = 7 * 86400;
export const SLIDING_REFRESH_THRESHOLD_SECONDS = 5 * 86400;
const CLOCK_SKEW_SECONDS = 300;

function b64url(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function getKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signJWT(payload, secret) {
  const header = b64url(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const body = b64url(encoder.encode(JSON.stringify(payload)));
  const data = `${header}.${body}`;
  const key = await getKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return `${data}.${b64url(sig)}`;
}

export async function verifyJWT(token, secret) {
  try {
    if (!token) return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const key = await getKey(secret);
    const data = `${parts[0]}.${parts[1]}`;
    const sig = b64urlDecode(parts[2]);

    const valid = await crypto.subtle.verify("HMAC", key, sig, encoder.encode(data));
    if (!valid) return null;

    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
    const now = Math.floor(Date.now() / 1000);

    // `exp` é obrigatório: tokens sem expiração são rejeitados.
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) return null;
    if (payload.exp <= now) return null;

    // `iat` também é obrigatório e não pode estar no futuro nem exceder MAX_TOKEN_AGE_SECONDS.
    if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat)) return null;
    if (payload.iat > now + CLOCK_SKEW_SECONDS) return null;
    if (payload.iat < now - MAX_TOKEN_AGE_SECONDS) return null;

    return payload;
  } catch {
    return null;
  }
}

// Extrai o token da requisição (cookie HttpOnly primeiro, Authorization como fallback).
export function getTokenFromRequest(request) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)auth_token=([^;]+)/);
  if (match) return match[1];

  const authHeader = request.headers.get("Authorization");
  if (authHeader) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token) return token;
  }

  return null;
}

export async function isTokenRevoked(context, payload) {
  if (!payload?.jti || !context?.env?.DB) return false;

  try {
    const row = await context.env.DB.prepare(
      "SELECT jti FROM revoked_tokens WHERE jti = ? LIMIT 1"
    ).bind(payload.jti).first();
    return !!row;
  } catch (err) {
    // Se a tabela ainda não existir (ambiente novo pré-0002), tolera com log.
    const msg = String(err?.message || "");
    if (msg.toLowerCase().includes("no such table")) {
      console.error("[jwt] Tabela revoked_tokens ausente:", err);
      return false;
    }
    // Para falhas inesperadas de DB quando a tabela existe, falha fechado (mais seguro).
    console.error("[jwt] Falha ao consultar revoked_tokens:", err);
    return true;
  }
}

export async function getAuthContextFromRequest(context) {
  const secret = context?.env?.JWT_SECRET;
  if (!secret) {
    console.error("[jwt] JWT_SECRET not configured");
    return null;
  }

  const token = getTokenFromRequest(context.request);
  if (!token) return null;

  const payload = await verifyJWT(token, secret);
  if (!payload?.sub) return null;

  if (await isTokenRevoked(context, payload)) return null;

  return {
    userId: payload.sub,
    payload,
    token,
  };
}

export async function getUserIdFromRequest(context) {
  const auth = await getAuthContextFromRequest(context);
  return auth?.userId || null;
}

/**
 * Revoga um token (logout) gravando seu `jti` em `revoked_tokens`.
 * Retorna true quando a revogação foi persistida.
 */
export async function revokeJWT(context, token) {
  const secret = context?.env?.JWT_SECRET;
  if (!token || !secret || !context?.env?.DB) return false;

  const payload = await verifyJWT(token, secret);
  if (!payload?.jti || typeof payload.exp !== "number") return false;

  await context.env.DB.prepare(
    `INSERT INTO revoked_tokens (jti, user_id, expires_at, revoked_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(jti) DO NOTHING`
  )
    .bind(payload.jti, payload.sub || null, payload.exp, new Date().toISOString())
    .run();

  return true;
}

// Build Set-Cookie header value (SameSite=Lax mantém proteção CSRF em POST/DELETE
// sem perder a sessão ao retornar de redirecionamentos externos como checkout).
export function buildAuthCookie(token, maxAge = SESSION_TTL_SECONDS) {
  return `auth_token=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

export function buildLogoutCookie() {
  return `auth_token=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}
