import { onRequestGet, onRequestPost } from "../functions/api/flags.js";
import { signJWT } from "../functions/api/auth/jwt-utils.js";

class MockDB {
  constructor() {
    this.activationKeys = new Map();
    this.userFlags = new Map();
  }

  prepare(sql) {
    const db = this;

    const handler = {
      async first(args = []) {
        if (sql.includes("SELECT type, activated_at FROM activation_keys")) {
          const userId = args[0];
          return db.activationKeys.get(userId) || null;
        }
        return null;
      },

      async all(args = []) {
        if (sql.includes("SELECT flag_name, enabled FROM user_feature_flags")) {
          const userId = args[0];
          const rows = [...db.userFlags.entries()]
            .filter(([k]) => k.startsWith(`${userId}::`))
            .map(([k, enabled]) => ({
              flag_name: k.split("::")[1],
              enabled,
            }));

          return { results: rows };
        }
        return { results: [] };
      },

      async run(args = []) {
        if (sql.includes("INSERT INTO user_feature_flags")) {
          const [userId, flagName, enabled] = args;
          db.userFlags.set(`${userId}::${flagName}`, enabled);
        }
        return { success: true };
      },
    };

    return {
      bind(...args) {
        return {
          first: () => handler.first(args),
          all: () => handler.all(args),
          run: () => handler.run(args),
        };
      },
      run: () => handler.run([]),
    };
  }
}

function makeContext({ token = null, db, adminSecret = null, body = null, method = "GET" }) {
  const headers = new Headers();

  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (adminSecret) headers.set("x-admin-secret", adminSecret);

  const request = new Request("https://example.com/api/flags", {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  return {
    request,
    env: {
      DB: db,
      JWT_SECRET: "test-secret",
      FEATURE_FLAGS_ADMIN_SECRET: "admin-123",
    },
    waitUntil() {},
  };
}

async function toJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function report(label, ok, details = "") {
  const status = ok ? "PASS" : "FAIL";
  const suffix = details ? ` | ${details}` : "";
  console.log(`${status} | ${label}${suffix}`);
  return ok;
}

async function run() {
  const db = new MockDB();
  const userId = "user-1";

  db.activationKeys.set(userId, {
    type: "test",
    activated_at: new Date().toISOString(),
  });

  const token = await signJWT(
    {
      sub: userId,
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
    "test-secret"
  );

  const checks = [];

  const unauthGet = await onRequestGet(makeContext({ db }));
  checks.push(report("GET sem autenticacao retorna 401", unauthGet.status === 401, `status=${unauthGet.status}`));

  const authGetBefore = await onRequestGet(makeContext({ token, db }));
  const authGetBeforeJson = await toJson(authGetBefore);
  checks.push(report("GET autenticado retorna 200", authGetBefore.status === 200, `status=${authGetBefore.status}`));
  checks.push(report("keyType resolvido como test", authGetBeforeJson?.keyType === "test", `keyType=${authGetBeforeJson?.keyType}`));

  const wrongSecretPost = await onRequestPost(
    makeContext({
      token,
      db,
      method: "POST",
      adminSecret: "errado",
      body: { userId, flagName: "can_access_beta", enabled: true },
    })
  );
  checks.push(report("POST com admin secret invalido retorna 403", wrongSecretPost.status === 403, `status=${wrongSecretPost.status}`));

  const setFlagPost = await onRequestPost(
    makeContext({
      token,
      db,
      method: "POST",
      adminSecret: "admin-123",
      body: { userId, flagName: "can_access_beta", enabled: true },
    })
  );
  const setFlagJson = await toJson(setFlagPost);
  checks.push(report("POST de override retorna sucesso", setFlagPost.status === 200 && setFlagJson?.success === true, `status=${setFlagPost.status}`));

  const authGetAfter = await onRequestGet(makeContext({ token, db }));
  const authGetAfterJson = await toJson(authGetAfter);
  checks.push(report("Flag aplicada no GET", authGetAfterJson?.flags?.can_access_beta === true));

  const allOk = checks.every(Boolean);
  console.log("-");
  console.log(allOk ? "RESULTADO FINAL: PASS" : "RESULTADO FINAL: FAIL");

  if (!allOk) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error("Falha ao executar smoke test de flags:", err);
  process.exit(1);
});
