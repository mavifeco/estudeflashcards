// sync.js - file purpose: .js code
// functions/api/sync.js
// GET → devolve dados salvos na KV do usuário. POST → persiste dados na KV.

import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";
import { trackEventOnce } from "./analytics.js";

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    trackEventOnce(context, {
      userId,
      eventName: "first_session",
      onceKey: `first_session:${userId}`,
      metadata: { source: "sync_get" },
    });

    // Busca o estado completo do usuário como JSON único
    const row = await context.env.DB.prepare(
      "SELECT data FROM app_state WHERE id = ?"
    ).bind(`state-${userId}`).first();

    if (!row) {
      // Usuário novo — retorna estrutura vazia
      return trackedJson(context, trace, { cards: [], archived: [] });
    }

    const state = JSON.parse(row.data);

    return trackedJson(context, trace, state);

  } catch (err) {
    return trackedJson(context, trace, { error: err.message }, 500, { error: err });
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

    // Recebe o estado completo do frontend
    const raw = await context.request.text();

    // Limita tamanho do payload (5 MB)
    if (raw.length > 5 * 1024 * 1024) {
      return trackedJson(context, trace, { error: "Payload muito grande (máximo 5 MB)." }, 413);
    }

    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return trackedJson(context, trace, { error: "JSON inválido." }, 400);
    }

    // Validação básica: deve ser um objeto (não array, string, etc.)
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return trackedJson(context, trace, { error: "Dados inválidos." }, 400);
    }

    // Salva tudo como JSON único — simples, sem perda de campos
    await context.env.DB.prepare(
      "INSERT OR REPLACE INTO app_state (id, data) VALUES (?, ?)"
    )
      .bind(`state-${userId}`, JSON.stringify(data))
      .run();

    return trackedJson(context, trace, { success: true }, 200);

  } catch (err) {
    return trackedJson(context, trace, { error: err.message }, 500, { error: err });
  }
}
