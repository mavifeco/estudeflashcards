// Feature Flags API:
// - GET: retorna flags resolvidas por tipo de chave e overrides do usuário.
// - POST: admin define override de flag por usuário (cabeçalho `x-admin-secret`).
// - Persiste overrides em `user_feature_flags` via D1/SQLite.
import { getUserIdFromRequest } from "./auth/jwt-utils.js";
import { createRequestTrace, setTraceUserId, trackedJson } from "./observability.js";

const KEY_TYPE_FLAGS = {
  free: {
    can_access_generate: true,
    can_access_explain: false,
    can_access_beta: false,
    can_manage_flags: false,
  },
  paid: {
    can_access_generate: true,
    can_access_explain: true,
    can_access_beta: false,
    can_manage_flags: false,
  },
  test: {
    can_access_generate: true,
    can_access_explain: true,
    can_access_beta: true,
    can_manage_flags: false,
  },
  dev: {
    can_access_generate: true,
    can_access_explain: true,
    can_access_beta: true,
    can_manage_flags: true,
  },
};

let flagsSchemaReadyPromise = null;

function normalizeKeyType(type) {
  if (!type) return "free";
  if (type === "paid" || type === "test" || type === "dev" || type === "free") {
    return type;
  }
  return "free";
}

async function ensureFlagsSchema(context) {
  if (!flagsSchemaReadyPromise) {
    flagsSchemaReadyPromise = (async () => {
      await context.env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS user_feature_flags (
          user_id TEXT NOT NULL,
          flag_name TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, flag_name)
        )`
      ).run();
    })().catch((err) => {
      flagsSchemaReadyPromise = null;
      throw err;
    });
  }

  return flagsSchemaReadyPromise;
}

async function getUserKeyType(context, userId) {
  const keyRow = await context.env.DB.prepare(
    "SELECT type, activated_at FROM activation_keys WHERE used_by = ? LIMIT 1"
  ).bind(userId).first();

  if (!keyRow) return "free";

  let keyType = normalizeKeyType(keyRow.type);
  if ((keyType === "paid" || keyType === "test") && keyRow.activated_at) {
    const exp = new Date(keyRow.activated_at);
    exp.setDate(exp.getDate() + 365);
    if (exp < new Date()) keyType = "free";
  }

  return keyType;
}

async function getUserFlagOverrides(context, userId) {
  await ensureFlagsSchema(context);

  const rows = await context.env.DB.prepare(
    "SELECT flag_name, enabled FROM user_feature_flags WHERE user_id = ?"
  ).bind(userId).all();

  const result = {};
  for (const row of rows.results || []) {
    result[row.flag_name] = row.enabled === 1;
  }

  return result;
}

function resolveFlagsForKeyType(keyType, overrides = {}) {
  const base = KEY_TYPE_FLAGS[keyType] || KEY_TYPE_FLAGS.free;
  return { ...base, ...overrides };
}

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);
  try {
    const userId = await getUserIdFromRequest(context);
    setTraceUserId(trace, userId);

    if (!userId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const keyType = await getUserKeyType(context, userId);
    const overrides = await getUserFlagOverrides(context, userId);
    const flags = resolveFlagsForKeyType(keyType, overrides);

    return trackedJson(context, trace, {
      hasKey: keyType !== "free",
      keyType,
      flags,
      defaultsFromKeyType: KEY_TYPE_FLAGS[keyType] || KEY_TYPE_FLAGS.free,
      overrideCount: Object.keys(overrides).length,
    });
  } catch (err) {
    return trackedJson(context, trace, { error: err.message }, 500, { error: err });
  }
}

export async function onRequestPost(context) {
  const trace = createRequestTrace(context);
  try {
    const actorUserId = await getUserIdFromRequest(context);
    setTraceUserId(trace, actorUserId);

    if (!actorUserId) {
      return trackedJson(context, trace, { error: "Não autorizado" }, 401);
    }

    const adminSecret = context.env.FEATURE_FLAGS_ADMIN_SECRET;
    if (!adminSecret) {
      return trackedJson(context, trace, { error: "FEATURE_FLAGS_ADMIN_SECRET não configurado." }, 503);
    }

    const providedSecret = context.request.headers.get("x-admin-secret");
    if (providedSecret !== adminSecret) {
      return trackedJson(context, trace, { error: "Acesso negado." }, 403);
    }

    const body = await context.request.json();
    const targetUserId = typeof body.userId === "string" ? body.userId.trim() : "";
    const flagName = typeof body.flagName === "string" ? body.flagName.trim() : "";
    const enabled = body.enabled === true;

    if (!targetUserId || !flagName) {
      return trackedJson(context, trace, { error: "userId e flagName são obrigatórios." }, 400);
    }

    if (!/^[a-z0-9_]{3,64}$/i.test(flagName)) {
      return trackedJson(context, trace, { error: "flagName inválido. Use letras, números e underscore." }, 400);
    }

    await ensureFlagsSchema(context);

    await context.env.DB.prepare(
      `INSERT INTO user_feature_flags (user_id, flag_name, enabled, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, flag_name) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`
    )
      .bind(targetUserId, flagName, enabled ? 1 : 0, new Date().toISOString())
      .run();

    return trackedJson(context, trace, {
      success: true,
      userId: targetUserId,
      flagName,
      enabled,
    });
  } catch (err) {
    return trackedJson(context, trace, { error: err.message }, 500, { error: err });
  }
}
