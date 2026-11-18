// tests/security.test.js
/* global Request, Response */
import { describe, it, expect } from "vitest";
import {
  signJWT,
  verifyJWT,
  buildAuthCookie,
  getAuthContextFromRequest,
  revokeJWT,
  MAX_TOKEN_AGE_SECONDS,
} from "../functions/api/auth/jwt-utils.js";
import { timingSafeEqual, verifyAdminSecret, verifySameOrigin } from "../functions/_lib/security.js";
import { evaluateRateLimit, getRateLimitMode } from "../functions/_lib/rate-limit.js";
import { onRequestGet as meGet } from "../functions/api/auth/me.js";
import { validateGoogleToken } from "../functions/api/auth/login.js";
import { onRequestDelete as deleteAccount } from "../functions/api/account.js";
import { onRequestGet as adminUsersGet, onRequestPost as adminUsersPost } from "../functions/api/admin/users.js";
import { onRequestGet as summaryGet } from "../functions/api/metrics/summary.js";
import { onRequestPost as resetPost } from "../functions/api/metrics/reset.js";
import { onRequestGet as estimateGet } from "../functions/api/metrics/estimate.js";
import { resetAiEstimateCache } from "../functions/_lib/ai-metrics.js";

const SECRET = "test-secret-apenas-para-testes";
const now = Math.floor(Date.now() / 1000);

function createSecurityMockDb({
  users = new Map(),
  keys = new Map(),
  revoked = new Map(),
  rateLimits = new Map(),
  aiMetrics = [],
  revokedError = null,
} = {}) {
  return {
    _users: users,
    _keys: keys,
    _revoked: revoked,
    _rateLimits: rateLimits,
    _aiMetrics: aiMetrics,
    prepare(sql) {
      const q = sql.replace(/\s+/g, " ").trim();
      return {
        params: [],
        bind(...args) {
          this.params = args;
          return this;
        },
        async first() {
          if (q.startsWith("SELECT jti FROM revoked_tokens")) {
            if (revokedError) throw revokedError;
            return revoked.has(this.params[0]) ? { jti: this.params[0] } : null;
          }
          if (q.startsWith("SELECT id, email, name, google_id FROM users WHERE id = ?")) {
            return users.get(this.params[0]) || null;
          }
          if (q.startsWith("SELECT type FROM activation_keys WHERE used_by = ? AND type = 'dev'")) {
            for (const row of keys.values()) {
              if (row.used_by === this.params[0] && row.type === "dev") return { type: "dev" };
            }
            return null;
          }
          if (q.startsWith("SELECT type, activated_at")) {
            for (const row of keys.values()) {
              if (row.used_by === this.params[0]) return row;
            }
            return null;
          }
          if (q.startsWith("SELECT type FROM activation_keys WHERE key = ?")) {
            return keys.get(this.params[0]) || null;
          }
          if (q.startsWith("INSERT INTO rate_limit_counters")) {
            const [scope, scopeId, endpoint, windowStart] = this.params;
            const k = `${scope}|${scopeId}|${endpoint}|${windowStart}`;
            const next = (rateLimits.get(k) || 0) + 1;
            rateLimits.set(k, next);
            return { request_count: next };
          }
          return null;
        },
        async all() {
          if (q.includes("FROM ai_request_metrics")) {
            return { results: aiMetrics };
          }
          if (q.includes("FROM users u")) {
            const results = Array.from(users.values()).map((u) => {
              const keyRow = Array.from(keys.values()).find((k) => k.used_by === u.id) || {};
              return {
                id: u.id,
                email: u.email,
                name: u.name,
                created_at: u.created_at || "2026-11-01T00:00:00Z",
                updated_at: u.updated_at || "2026-11-01T00:00:00Z",
                key_code: keyRow.key || null,
                key_type: keyRow.type || "free",
                activated_at: keyRow.activated_at || null,
                expires_at: keyRow.expires_at || null,
                used_today: 0,
              };
            });
            return { results };
          }
          return { results: [] };
        },
        async run() {
          if (q.startsWith("INSERT INTO revoked_tokens")) {
            const [jti, userId, expiresAt] = this.params;
            revoked.set(jti, { jti, user_id: userId, expires_at: expiresAt });
            return { meta: { changes: 1 } };
          }
          if (q.startsWith("INSERT INTO activation_keys")) {
            const [key, type, createdAt, expiresAt] = this.params;
            keys.set(key, { key, type, created_at: createdAt, expires_at: expiresAt || null, used_by: null });
            return { meta: { changes: 1 } };
          }
          if (q.startsWith("UPDATE activation_keys SET type = 'deleted'")) {
            const [userId] = this.params;
            let changes = 0;
            for (const row of keys.values()) {
              if (row.used_by === userId) {
                row.type = "deleted";
                row.used_by = null;
                row.activated_at = null;
                changes += 1;
              }
            }
            return { meta: { changes } };
          }
          if (q.startsWith("UPDATE activation_keys SET type = 'expired'")) {
            const [target] = this.params;
            let changes = 0;
            if (keys.has(target)) {
              const r = keys.get(target);
              if (r.type !== "dev") {
                r.type = "expired";
                r.used_by = null;
                changes = 1;
              }
            }
            return { meta: { changes } };
          }
          if (q.startsWith("DELETE FROM users WHERE id = ?")) {
            const existed = users.delete(this.params[0]);
            return { meta: { changes: existed ? 1 : 0 } };
          }
          return { meta: { changes: 1 } };
        },
      };
    },
  };
}

describe("jwt-utils", () => {
  it("assina e verifica um JWT válido", async () => {
    const token = await signJWT({ sub: "user-1", jti: "jti-1", iat: now, exp: now + 60 }, SECRET);
    const payload = await verifyJWT(token, SECRET);
    expect(payload?.sub).toBe("user-1");
    expect(payload?.jti).toBe("jti-1");
  });

  it("rejeita token expirado", async () => {
    const token = await signJWT({ sub: "user-1", iat: now - 120, exp: now - 60 }, SECRET);
    expect(await verifyJWT(token, SECRET)).toBeNull();
  });

  it("rejeita token sem exp", async () => {
    const token = await signJWT({ sub: "user-1", iat: now }, SECRET);
    expect(await verifyJWT(token, SECRET)).toBeNull();
  });

  it("rejeita token sem iat", async () => {
    const token = await signJWT({ sub: "user-1", exp: now + 60 }, SECRET);
    expect(await verifyJWT(token, SECRET)).toBeNull();
  });

  it("rejeita iat no futuro além da tolerância", async () => {
    const token = await signJWT({ sub: "user-1", iat: now + 600, exp: now + 900 }, SECRET);
    expect(await verifyJWT(token, SECRET)).toBeNull();
  });

  it("rejeita iat mais antigo que MAX_TOKEN_AGE_SECONDS (30 dias)", async () => {
    expect(MAX_TOKEN_AGE_SECONDS).toBe(30 * 86400);
    const token = await signJWT({ sub: "user-1", iat: now - 31 * 86400, exp: now + 60 }, SECRET);
    expect(await verifyJWT(token, SECRET)).toBeNull();
  });

  it("rejeita assinatura adulterada", async () => {
    const token = await signJWT({ sub: "user-1", iat: now, exp: now + 60 }, SECRET);
    const parts = token.split(".");
    parts[2] = `${parts[2].slice(0, -2)}AA`;
    expect(await verifyJWT(parts.join("."), SECRET)).toBeNull();
  });

  it("gera cookie HttpOnly Secure SameSite=Lax de 7 dias", () => {
    const cookie = buildAuthCookie("abc.def.ghi");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Max-Age=604800");
  });

  it("bloqueia token revogado e falha fechado em erro inesperado de DB", async () => {
    const db = createSecurityMockDb();
    const token = await signJWT({ sub: "u1", jti: "jti-rev", iat: now, exp: now + 3600 }, SECRET);

    await revokeJWT({ env: { DB: db, JWT_SECRET: SECRET } }, token);
    const authRevoked = await getAuthContextFromRequest({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/sync", { headers: { Cookie: `auth_token=${token}` } }),
    });
    expect(authRevoked).toBeNull();

    const dbErr = createSecurityMockDb({ revokedError: new Error("connection reset") });
    const authFailClosed = await getAuthContextFromRequest({
      env: { DB: dbErr, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/sync", { headers: { Cookie: `auth_token=${token}` } }),
    });
    expect(authFailClosed).toBeNull();
  });
});

describe("security & same-origin", () => {
  it("compara strings em tempo constante", async () => {
    expect(await timingSafeEqual("segredo", "segredo")).toBe(true);
    expect(await timingSafeEqual("segredo", "outro")).toBe(false);
    expect(await timingSafeEqual("", "")).toBe(true);
  });

  it("valida segredo administrativo", async () => {
    const makeContext = (provided, env = { ADMIN_SECRET: "s3cr3t" }) => ({
      env,
      request: new Request("https://example.com/api/admin", {
        headers: provided ? { "x-admin-secret": provided } : {},
      }),
    });

    await expect(
      verifyAdminSecret(makeContext("s3cr3t"), { envKeys: ["ADMIN_SECRET"] })
    ).resolves.toMatchObject({ ok: true });

    await expect(
      verifyAdminSecret(makeContext("errado"), { envKeys: ["ADMIN_SECRET"] })
    ).resolves.toMatchObject({ ok: false, reason: "invalid-secret" });

    await expect(
      verifyAdminSecret(makeContext("s3cr3t", {}), { envKeys: ["ADMIN_SECRET"] })
    ).resolves.toMatchObject({ ok: false, reason: "missing-secret" });

    await expect(
      verifyAdminSecret(makeContext(""), { envKeys: ["ADMIN_SECRET"] })
    ).resolves.toMatchObject({ ok: false, reason: "missing-provided-secret" });
  });

  it("valida proteção CSRF same-origin", () => {
    expect(verifySameOrigin(new Request("https://app.com/api/admin/users", {
      method: "POST",
      headers: { Origin: "https://app.com" },
    }))).toBe(true);

    expect(verifySameOrigin(new Request("https://app.com/api/admin/users", {
      method: "POST",
      headers: { Origin: "https://evil.com" },
    }))).toBe(false);

    expect(verifySameOrigin(new Request("https://app.com/api/admin/users", {
      method: "POST",
      headers: { Origin: "https://app.com", "Sec-Fetch-Site": "cross-site" },
    }))).toBe(false);

    expect(verifySameOrigin(new Request("https://app.com/api/admin/users", {
      method: "POST",
    }))).toBe(false);
  });
});

describe("auth/me sliding session & Google OAuth aud validation", () => {
  it("renova cookie em /api/auth/me quando faltam menos de 5 dias e limpa cookie em 404", async () => {
    const users = new Map([["u1", { id: "u1", email: "a@b.com", name: "Ana", google_id: "g1" }]]);
    const db = createSecurityMockDb({ users });

    const expiringSoonToken = await signJWT({ sub: "u1", jti: "j1", iat: now - 3 * 86400, exp: now + 2 * 86400 }, SECRET);
    const res = await meGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/auth/me", { headers: { Cookie: `auth_token=${expiringSoonToken}` } }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Set-Cookie")).toContain("auth_token=");
    expect(res.headers.get("Set-Cookie")).toContain("SameSite=Lax");

    const ghostToken = await signJWT({ sub: "u-missing", jti: "j2", iat: now, exp: now + 3600 }, SECRET);
    const res404 = await meGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/auth/me", { headers: { Cookie: `auth_token=${ghostToken}` } }),
    });
    expect(res404.status).toBe(404);
    expect(res404.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });

  it("valida aud/azp e email_verified no validateGoogleToken", async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (url) => {
        if (String(url).includes("tokeninfo")) {
          return new Response(JSON.stringify({
            aud: "other-app.apps.googleusercontent.com",
            email: "user@gmail.com",
            email_verified: "true",
            sub: "g-123",
          }), { status: 200 });
        }
        return new Response(JSON.stringify({
          sub: "g-123",
          email: "user@gmail.com",
          email_verified: true,
          name: "User",
        }), { status: 200 });
      };

      const rejected = await validateGoogleToken("tok", {
        env: { GOOGLE_CLIENT_ID: "my-app.apps.googleusercontent.com" },
      });
      expect(rejected).toBeNull();

      globalThis.fetch = async (url) => {
        if (String(url).includes("tokeninfo")) {
          return new Response(JSON.stringify({
            aud: "my-app.apps.googleusercontent.com",
            email: "user@gmail.com",
            email_verified: "true",
            sub: "g-123",
          }), { status: 200 });
        }
        return new Response(JSON.stringify({
          sub: "g-123",
          email: "user@gmail.com",
          email_verified: true,
          name: "User",
        }), { status: 200 });
      };

      const accepted = await validateGoogleToken("tok", {
        env: { GOOGLE_CLIENT_ID: "my-app.apps.googleusercontent.com" },
      });
      expect(accepted?.email).toBe("user@gmail.com");
      expect(accepted?.id).toBe("g-123");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("rate-limit enforce default", () => {
  it("usa enforce como default e bloqueia ao exceder", async () => {
    expect(getRateLimitMode({ env: {} })).toBe("enforce");
    expect(getRateLimitMode({ env: { RATE_LIMIT_MODE: "monitor" } })).toBe("monitor");

    const db = createSecurityMockDb();
    const ctx = {
      env: { DB: db },
      request: new Request("https://example.com/api/generate", {
        headers: { "CF-Connecting-IP": "198.51.100.1", "X-Forwarded-For": "1.2.3.4" },
      }),
    };

    const r1 = await evaluateRateLimit(ctx, {
      userId: "u1",
      keyType: "free",
      endpoint: "generate",
      limitsByKeyType: { free: 1 },
      defaultUserLimit: 1,
      defaultIpLimit: 100,
      defaultWindowSeconds: 60,
    });
    expect(r1.shouldBlock).toBe(false);

    const r2 = await evaluateRateLimit(ctx, {
      userId: "u1",
      keyType: "free",
      endpoint: "generate",
      limitsByKeyType: { free: 1 },
      defaultUserLimit: 1,
      defaultIpLimit: 100,
      defaultWindowSeconds: 60,
    });
    expect(r2.shouldBlock).toBe(true);
    expect(r2.telemetry.ip.id).toBe("198.51.100.1");
  });
});

describe("LGPD account delete, admin/users e metrics access", () => {
  it("DELETE /api/account exige confirmação EXCLUIR, apaga dados, revoga token e limpa cookie", async () => {
    const users = new Map([["u1", { id: "u1", email: "a@b.com", name: "Ana", google_id: "g1" }]]);
    const keys = new Map([["K1", { key: "K1", type: "paid", used_by: "u1" }]]);
    const db = createSecurityMockDb({ users, keys });
    const token = await signJWT({ sub: "u1", jti: "jti-del", iat: now, exp: now + 3600 }, SECRET);

    const badRes = await deleteAccount({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/account", {
        method: "DELETE",
        headers: { Cookie: `auth_token=${token}`, Origin: "https://example.com", "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "nao" }),
      }),
    });
    expect(badRes.status).toBe(400);

    const okRes = await deleteAccount({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/account", {
        method: "DELETE",
        headers: { Cookie: `auth_token=${token}`, Origin: "https://example.com", "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "EXCLUIR" }),
      }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Set-Cookie")).toContain("Max-Age=0");
    expect(users.has("u1")).toBe(false);
    expect(keys.get("K1").type).toBe("deleted");
    expect(db._revoked.has("jti-del")).toBe(true);
  });

  it("admin/users restringe a dev e valida same-origin no POST", async () => {
    const users = new Map([
      ["u-dev", { id: "u-dev", email: "dev@app.com", name: "Dev" }],
      ["u-free", { id: "u-free", email: "free@app.com", name: "Free" }],
    ]);
    const keys = new Map([["DEVKEY", { key: "DEVKEY", type: "dev", used_by: "u-dev" }]]);
    const db = createSecurityMockDb({ users, keys });

    const freeToken = await signJWT({ sub: "u-free", jti: "jf", iat: now, exp: now + 3600 }, SECRET);
    const devToken = await signJWT({ sub: "u-dev", jti: "jd", iat: now, exp: now + 3600 }, SECRET);

    const res403 = await adminUsersGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/admin/users", { headers: { Cookie: `auth_token=${freeToken}` } }),
    });
    expect(res403.status).toBe(403);

    const res200 = await adminUsersGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/admin/users", { headers: { Cookie: `auth_token=${devToken}` } }),
    });
    expect(res200.status).toBe(200);
    const listBody = await res200.json();
    expect(listBody.users.length).toBe(2);

    const crossOriginPost = await adminUsersPost({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/admin/users", {
        method: "POST",
        headers: { Cookie: `auth_token=${devToken}`, Origin: "https://evil.com", "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_key", keyType: "test", expiresInDays: 7 }),
      }),
    });
    expect(crossOriginPost.status).toBe(403);

    const validPost = await adminUsersPost({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/admin/users", {
        method: "POST",
        headers: { Cookie: `auth_token=${devToken}`, Origin: "https://example.com", "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_key", keyType: "test", expiresInDays: 15 }),
      }),
    });
    expect(validPost.status).toBe(201);
    const created = await validPost.json();
    expect(created.key).toMatch(/^[A-Z0-9]{5}(-[A-Z0-9]{5}){5}$/);
    expect(created.type).toBe("test");
  });

  it("restringe /api/metrics/summary a dev/test, /reset a dev e enxuga /estimate", async () => {
    resetAiEstimateCache();
    const users = new Map([
      ["u-paid", { id: "u-paid", email: "p@app.com", name: "Paid" }],
      ["u-dev", { id: "u-dev", email: "d@app.com", name: "Dev" }],
    ]);
    const keys = new Map([
      ["PK", { key: "PK", type: "paid", used_by: "u-paid", activated_at: new Date().toISOString() }],
      ["DK", { key: "DK", type: "dev", used_by: "u-dev" }],
    ]);
    const aiMetrics = [
      { endpoint: "generate", status: "success", duration_ms: 1200, provider_final: "openrouter", providers_json: "[]", created_at: new Date().toISOString() },
    ];
    const db = createSecurityMockDb({ users, keys, aiMetrics });

    const paidToken = await signJWT({ sub: "u-paid", jti: "jp", iat: now, exp: now + 3600 }, SECRET);
    const devToken = await signJWT({ sub: "u-dev", jti: "jd", iat: now, exp: now + 3600 }, SECRET);

    const sumPaid = await summaryGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/metrics/summary", { headers: { Cookie: `auth_token=${paidToken}` } }),
    });
    expect(sumPaid.status).toBe(403);

    const resetPaid = await resetPost({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/metrics/reset", { method: "POST", headers: { Cookie: `auth_token=${paidToken}` } }),
    });
    expect(resetPaid.status).toBe(403);

    const sumDev = await summaryGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/metrics/summary?windowHours=NaN", { headers: { Cookie: `auth_token=${devToken}` } }),
    });
    expect(sumDev.status).toBe(200);
    const sumBody = await sumDev.json();
    expect(sumBody.windowHours).toBe(24);

    const estRes = await estimateGet({
      env: { DB: db, JWT_SECRET: SECRET },
      request: new Request("https://example.com/api/metrics/estimate", { headers: { Cookie: `auth_token=${paidToken}` } }),
    });
    expect(estRes.status).toBe(200);
    const estBody = await estRes.json();
    expect(Object.keys(estBody.endpoints.generate).sort()).toEqual(["avgMs", "p50Ms", "p90Ms"]);
  });
});
