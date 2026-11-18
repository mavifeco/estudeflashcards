// functions/api/account.js
// Endpoint DELETE /api/account — exclusão definitiva de conta e dados pessoais (LGPD).

import {
  buildLogoutCookie,
  getTokenFromRequest,
  getUserIdFromRequest,
  revokeJWT,
} from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { verifySameOrigin } from "../_lib/security.js";

async function safeRun(db, sql, ...bindings) {
  try {
    await db.prepare(sql).bind(...bindings).run();
  } catch (err) {
    const msg = String(err?.message || "").toLowerCase();
    // Tolera tabela ou coluna ainda não criada em ambientes parciais
    if (msg.includes("no such table") || msg.includes("no such column")) {
      return;
    }
    throw err;
  }
}

export async function onRequestDelete(context) {
  const trace = createRequestTrace(context);

  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    if (!verifySameOrigin(context.request)) {
      return trackedJson(context, trace, { error: "Origem não autorizada." }, 403);
    }

    let body = {};
    try {
      body = await context.request.json();
    } catch {
      return trackedJson(context, trace, { error: "Corpo da requisição inválido." }, 400);
    }

    if (String(body?.confirm || "").trim() !== "EXCLUIR") {
      return trackedJson(
        context,
        trace,
        { error: 'Confirmação inválida. Envie { "confirm": "EXCLUIR" } para excluir a conta.' },
        400
      );
    }

    const db = context.env.DB;
    const token = getTokenFromRequest(context.request);

    // 1. Revoga o token atual antes de apagar o vínculo com o usuário
    try {
      if (token) await revokeJWT(context, token);
    } catch (err) {
      console.error("[account/delete] Falha ao revogar JWT atual:", err);
    }

    // 2. Desvincula e invalida chaves de ativação do usuário
    try {
      await db.prepare(
        "UPDATE activation_keys SET type = 'deleted', used_by = NULL, activated_at = NULL, expires_at = NULL WHERE used_by = ?"
      ).bind(userId).run();
    } catch {
      await safeRun(
        db,
        "UPDATE activation_keys SET type = 'deleted', used_by = NULL, activated_at = NULL WHERE used_by = ?",
        userId
      );
    }

    // 3. Remove todos os dados associados ao usuário nas demais tabelas
    await safeRun(db, "DELETE FROM cards WHERE user_id = ?", userId);
    await safeRun(db, "DELETE FROM review_logs WHERE user_id = ?", userId);
    await safeRun(db, "DELETE FROM user_settings WHERE user_id = ?", userId);
    await safeRun(db, "DELETE FROM app_state WHERE id = ?", `state-${userId}`);
    await safeRun(db, "DELETE FROM generation_log WHERE user_id = ?", userId);
    await safeRun(db, "DELETE FROM ai_request_metrics WHERE user_id = ?", userId);
    await safeRun(db, "DELETE FROM analytics_events WHERE user_id = ?", userId);
    await safeRun(db, "DELETE FROM user_entitlement_overrides WHERE user_id = ?", userId);
    await safeRun(db, "DELETE FROM user_feature_flags WHERE user_id = ?", userId);

    // Anonimiza o registro do token atual em `revoked_tokens` (mantém o `jti` bloqueado até expirar)
    await safeRun(
      db,
      "UPDATE revoked_tokens SET user_id = NULL WHERE user_id = ?",
      userId
    );

    // 4. Remove o registro principal do usuário
    await db.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();

    return trackedJson(
      context,
      trace,
      {
        success: true,
        message: "Conta e todos os dados associados foram excluídos permanentemente.",
      },
      200,
      {
        headers: {
          "Set-Cookie": buildLogoutCookie(),
        },
      }
    );
  } catch (err) {
    console.error("[account/delete] Erro interno:", err);
    return trackedJson(
      context,
      trace,
      { error: "Erro interno ao excluir a conta." },
      500,
      { error: err }
    );
  }
}
