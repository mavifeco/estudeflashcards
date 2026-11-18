// functions/api/admin/users.js
// Painel administrativo para dev único:
// - GET ?q=...: lista usuários com chave, validade, uso hoje e contagem de cards.
// - POST: gera chaves `test`/`paid` com validade configurável ou revoga chaves existentes.
// Restrito a usuário autenticado com chave `dev`, com checagem de same-origin no POST.

import { getUserIdFromRequest } from "../auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "../observability.js";
import { isDevUser, verifySameOrigin } from "../../_lib/security.js";

const KEY_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32 chars (sem I, O, 0, 1)

function todayBrasilia() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function generateActivationKey() {
  const bytes = new Uint8Array(30);
  crypto.getRandomValues(bytes);
  const parts = [];
  for (let g = 0; g < 6; g += 1) {
    let segment = "";
    for (let c = 0; c < 5; c += 1) {
      segment += KEY_ALPHABET[bytes[g * 5 + c] & 31];
    }
    parts.push(segment);
  }
  return parts.join("-");
}

function computeExpiresAt(row) {
  if (row?.expires_at) return row.expires_at;
  if ((row?.key_type === "paid" || row?.key_type === "test") && row?.activated_at) {
    const d = new Date(row.activated_at);
    if (!Number.isNaN(d.getTime())) {
      d.setDate(d.getDate() + 365);
      return d.toISOString();
    }
  }
  return null;
}

async function fetchUsersList(db, queryText, today) {
  const hasQuery = Boolean(queryText);
  const like = `%${queryText}%`;
  const whereClause = hasQuery
    ? "WHERE u.email LIKE ? OR u.name LIKE ? OR u.id LIKE ? OR ak.key LIKE ?"
    : "";
  const bindings = hasQuery ? [today, like, like, like, like] : [today];

  let rows;
  try {
    rows = await db.prepare(
      `SELECT
         u.id,
         u.email,
         u.name,
         u.created_at,
         u.updated_at,
         ak.key AS key_code,
         ak.type AS key_type,
         ak.activated_at,
         ak.expires_at,
         COALESCE(gl.count, 0) AS used_today
       FROM users u
       LEFT JOIN activation_keys ak ON ak.used_by = u.id
       LEFT JOIN generation_log gl ON gl.user_id = u.id AND gl.log_date = ?
       ${whereClause}
       ORDER BY u.created_at DESC
       LIMIT 50`
    ).bind(...bindings).all();
  } catch {
    // Fallback se a coluna expires_at ainda não existir
    rows = await db.prepare(
      `SELECT
         u.id,
         u.email,
         u.name,
         u.created_at,
         u.updated_at,
         ak.key AS key_code,
         ak.type AS key_type,
         ak.activated_at,
         COALESCE(gl.count, 0) AS used_today
       FROM users u
       LEFT JOIN activation_keys ak ON ak.used_by = u.id
       LEFT JOIN generation_log gl ON gl.user_id = u.id AND gl.log_date = ?
       ${whereClause}
       ORDER BY u.created_at DESC
       LIMIT 50`
    ).bind(...bindings).all();
  }

  const userRows = rows?.results || [];
  const cardsCountMap = new Map();

  if (userRows.length > 0) {
    // Contagem na tabela relacional `cards`
    try {
      const countsRes = await db.prepare(
        "SELECT user_id, COUNT(*) AS cnt FROM cards WHERE deleted_at IS NULL AND status = 'active' GROUP BY user_id"
      ).all();
      for (const r of countsRes?.results || []) {
        cardsCountMap.set(r.user_id, Number(r.cnt) || 0);
      }
    } catch {
      // Tabela cards ainda não existe
    }

    // Fallback para usuários ainda não migrados de app_state
    for (const u of userRows) {
      if (!cardsCountMap.has(u.id)) {
        try {
          const blob = await db.prepare(
            "SELECT json_array_length(json_extract(data, '$.cards')) AS cnt FROM app_state WHERE id = ?"
          ).bind(`state-${u.id}`).first();
          cardsCountMap.set(u.id, Number(blob?.cnt) || 0);
        } catch {
          cardsCountMap.set(u.id, 0);
        }
      }
    }
  }

  return userRows.map((row) => ({
    id: row.id,
    email: row.email || null,
    name: row.name || null,
    key: row.key_code || null,
    keyType: row.key_type || "free",
    activatedAt: row.activated_at || null,
    expiresAt: computeExpiresAt(row),
    usedToday: Number(row.used_today) || 0,
    cardsCount: cardsCountMap.get(row.id) ?? 0,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  }));
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);

  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    if (!(await isDevUser(context, userId))) {
      return trackedJson(context, trace, { error: "Acesso negado." }, 403);
    }

    const url = new URL(context.request.url);
    const q = String(url.searchParams.get("q") || "").trim().slice(0, 120);
    const users = await fetchUsersList(context.env.DB, q, todayBrasilia());

    return trackedJson(context, trace, { users, total: users.length }, 200);
  } catch (err) {
    console.error("[admin/users GET] Erro interno:", err);
    return trackedJson(context, trace, { error: "Erro interno ao listar usuários." }, 500, { error: err });
  }
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);

  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    if (!(await isDevUser(context, userId))) {
      return trackedJson(context, trace, { error: "Acesso negado." }, 403);
    }

    if (!verifySameOrigin(context.request)) {
      return trackedJson(context, trace, { error: "Origem não autorizada." }, 403);
    }

    let body;
    try {
      body = await context.request.json();
    } catch {
      return trackedJson(context, trace, { error: "Corpo da requisição inválido." }, 400);
    }

    const action = String(body?.action || "").trim();
    const db = context.env.DB;

    if (action === "create_key") {
      const keyType = String(body?.keyType || "test").trim();
      if (keyType !== "paid" && keyType !== "test") {
        return trackedJson(context, trace, { error: "keyType deve ser 'paid' ou 'test'." }, 400);
      }

      const rawDays = Number(body?.expiresInDays);
      const expiresInDays = Number.isFinite(rawDays) && rawDays >= 1
        ? Math.min(3650, Math.floor(rawDays))
        : 365;

      const key = generateActivationKey();
      const nowMs = Date.now();
      const createdAt = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + expiresInDays * 86400 * 1000).toISOString();

      try {
        await db.prepare(
          "INSERT INTO activation_keys (key, type, created_at, expires_at) VALUES (?, ?, ?, ?)"
        ).bind(key, keyType, createdAt, expiresAt).run();
      } catch {
        await db.prepare(
          "INSERT INTO activation_keys (key, type, created_at) VALUES (?, ?, ?)"
        ).bind(key, keyType, createdAt).run();
      }

      return trackedJson(
        context,
        trace,
        {
          success: true,
          key,
          type: keyType,
          expiresAt,
        },
        201
      );
    }

    if (action === "revoke_key") {
      const targetKey = typeof body?.key === "string" ? body.key.trim().toUpperCase() : "";
      const targetUserId = typeof body?.userId === "string" ? body.userId.trim() : "";

      if (!targetKey && !targetUserId) {
        return trackedJson(context, trace, { error: "Informe 'key' ou 'userId' para revogar." }, 400);
      }

      if (targetKey) {
        const existing = await db.prepare(
          "SELECT type FROM activation_keys WHERE key = ? LIMIT 1"
        ).bind(targetKey).first();

        if (!existing) {
          return trackedJson(context, trace, { error: "Chave não encontrada." }, 404);
        }
        if (existing.type === "dev") {
          return trackedJson(context, trace, { error: "Chaves dev não podem ser revogadas por este painel." }, 400);
        }

        const res = await db.prepare(
          "UPDATE activation_keys SET type = 'expired', used_by = NULL WHERE key = ? AND type != 'dev'"
        ).bind(targetKey).run();

        return trackedJson(context, trace, { success: true, revoked: res?.meta?.changes ?? 0 }, 200);
      }

      const res = await db.prepare(
        "UPDATE activation_keys SET type = 'expired', used_by = NULL WHERE used_by = ? AND type != 'dev'"
      ).bind(targetUserId).run();

      return trackedJson(context, trace, { success: true, revoked: res?.meta?.changes ?? 0 }, 200);
    }

    return trackedJson(context, trace, { error: "Ação administrativa inválida." }, 400);
  } catch (err) {
    console.error("[admin/users POST] Erro interno:", err);
    return trackedJson(context, trace, { error: "Erro interno ao gerenciar usuário/chave." }, 500, { error: err });
  }
}
