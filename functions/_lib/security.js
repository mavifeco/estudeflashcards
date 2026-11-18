// functions/_lib/security.js
// Utilitários de segurança compartilhados pelos endpoints do Worker.
// - Comparação de segredos em tempo constante (SHA-256 + XOR).
// - Verificação de segredo administrativo por variáveis de ambiente.
// - Verificação de usuário com chave do tipo `dev` e checagem de same-origin (CSRF).

import { getUserIdFromRequest } from "../api/auth/jwt-utils.js";

const encoder = new TextEncoder();

function readHeaderSecret(context, headerNames = ["x-admin-secret"]) {
  for (const name of headerNames) {
    const raw = context.request.headers.get(name);
    if (!raw) continue;
    const value = name.toLowerCase() === "authorization"
      ? raw.replace(/^Bearer\s+/i, "")
      : raw;
    if (value) return value;
  }
  return "";
}

/**
 * Compara duas strings sem vazar informação por tempo de execução.
 * O digest SHA-256 normaliza o tamanho antes da comparação XOR.
 */
export async function timingSafeEqual(a, b) {
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(a ?? ""))),
    crypto.subtle.digest("SHA-256", encoder.encode(String(b ?? ""))),
  ]);

  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  let diff = bytesA.length ^ bytesB.length;

  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }

  return diff === 0;
}

/**
 * Valida o segredo administrativo enviado no cabeçalho contra uma lista de
 * variáveis de ambiente. Retorna `{ ok, reason }` para o chamador decidir o
 * status HTTP (503 quando não configurado, 403 quando inválido).
 */
export async function verifyAdminSecret(context, {
  headerNames = ["x-admin-secret"],
  envKeys = [],
} = {}) {
  const configured = envKeys
    .map((key) => context.env?.[key])
    .filter((value) => typeof value === "string" && value.length > 0);

  if (configured.length === 0) {
    return { ok: false, reason: "missing-secret" };
  }

  const provided = readHeaderSecret(context, headerNames);
  if (!provided) {
    return { ok: false, reason: "missing-provided-secret" };
  }

  let matched = false;
  for (const secret of configured) {
    // Sem early-return: todas as comparações são executadas.
    if (await timingSafeEqual(provided, secret)) matched = true;
  }

  return matched ? { ok: true, reason: null } : { ok: false, reason: "invalid-secret" };
}

/** Retorna true quando o usuário possui uma chave de ativação do tipo `dev`. */
export async function isDevUser(context, userId) {
  if (!userId || !context?.env?.DB) return false;
  const row = await context.env.DB.prepare(
    "SELECT type FROM activation_keys WHERE used_by = ? AND type = 'dev' LIMIT 1"
  ).bind(userId).first();
  return row?.type === "dev";
}

/**
 * Garante proteção contra CSRF em mutações administrativas usando cookie HttpOnly.
 * Exige que `Origin` (ou `Referer`) corresponda à própria origem da requisição e
 * rejeita cabeçalhos `Sec-Fetch-Site` cross-site.
 */
export function verifySameOrigin(request) {
  if (!request?.url) return false;

  let expectedOrigin;
  try {
    expectedOrigin = new URL(request.url).origin;
  } catch {
    return false;
  }

  const secFetchSite = request.headers.get("Sec-Fetch-Site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }

  const origin = request.headers.get("Origin");
  if (origin !== null) {
    return origin === expectedOrigin;
  }

  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      return new URL(referer).origin === expectedOrigin;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Exige simultaneamente usuário autenticado com chave `dev` e segredo
 * administrativo válido. Use em endpoints de escrita administrativa.
 */
export async function requireDevAdmin(context, {
  envKeys = [],
  headerNames = ["x-admin-secret"],
  userId = null,
} = {}) {
  const resolvedUserId = userId || await getUserIdFromRequest(context);

  if (!resolvedUserId) {
    return { ok: false, status: 401, error: "Não autorizado" };
  }

  const devUser = await isDevUser(context, resolvedUserId);
  if (!devUser) {
    return { ok: false, status: 403, error: "Acesso negado." };
  }

  const secret = await verifyAdminSecret(context, { envKeys, headerNames });
  if (!secret.ok) {
    if (secret.reason === "missing-secret") {
      return { ok: false, status: 503, error: "Admin secret não configurado." };
    }
    return { ok: false, status: 403, error: "Acesso negado." };
  }

  return { ok: true, status: 200, userId: resolvedUserId };
}
