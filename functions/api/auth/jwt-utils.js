// jwt-utils.js - file purpose: .js code
// functions/api/auth/jwt-utils.js
// Utilitários de criação, assinatura (HMAC-SHA256) e verificação de JWTs,
// compatíveis com o runtime Cloudflare Workers (Web Crypto API).

// ── HMAC-SHA256 JWT utilities (Cloudflare Workers compatible) ─────────────────

const encoder = new TextEncoder();

// Base64URL encode (no padding)
function b64url(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Base64URL decode
function b64urlDecode(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Import HMAC key from secret string
async function getKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

// Sign a JWT with HMAC-SHA256
export async function signJWT(payload, secret) {
  const header = b64url(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const body = b64url(encoder.encode(JSON.stringify(payload)));
  const data = `${header}.${body}`;
  const key = await getKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return `${data}.${b64url(sig)}`;
}

// Verify and decode a JWT — returns payload or null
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

    // Check expiration
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;

    return payload;
  } catch {
    return null;
  }
}

// Extract user ID from request (cookie first, then Authorization header)
export async function getUserIdFromRequest(context) {
  const secret = context.env.JWT_SECRET;
  if (!secret) {
    console.error("[jwt] JWT_SECRET not configured");
    return null;
  }

  // 1. Try httpOnly cookie
  const cookieHeader = context.request.headers.get("Cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)auth_token=([^;]+)/);
  if (match) {
    const payload = await verifyJWT(match[1], secret);
    if (payload?.sub) return payload.sub;
  }

  // 2. Fallback to Authorization header (migration period)
  const authHeader = context.request.headers.get("Authorization");
  if (authHeader) {
    const token = authHeader.replace("Bearer ", "");
    const payload = await verifyJWT(token, secret);
    if (payload?.sub) return payload.sub;
  }

  return null;
}

// Build Set-Cookie header value
export function buildAuthCookie(token, maxAge = 86400) {
  return `auth_token=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

// Build expired cookie (for logout)
export function buildLogoutCookie() {
  return `auth_token=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;
}
