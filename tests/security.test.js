// tests/security.test.js

/* global Request */
import { describe, it, expect } from "vitest";
import { signJWT, verifyJWT } from "../functions/api/auth/jwt-utils.js";
import { timingSafeEqual, verifyAdminSecret } from "../functions/_lib/security.js";

const SECRET = "test-secret-apenas-para-testes";
const now = Math.floor(Date.now() / 1000);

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

  it("rejeita iat mais antigo que 7 dias", async () => {
    const token = await signJWT({ sub: "user-1", iat: now - 8 * 86400, exp: now + 60 }, SECRET);
    expect(await verifyJWT(token, SECRET)).toBeNull();
  });

  it("rejeita assinatura adulterada", async () => {
    const token = await signJWT({ sub: "user-1", iat: now, exp: now + 60 }, SECRET);
    const parts = token.split(".");
    parts[2] = `${parts[2].slice(0, -2)}AA`;
    expect(await verifyJWT(parts.join("."), SECRET)).toBeNull();
  });
});

describe("security", () => {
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
});
