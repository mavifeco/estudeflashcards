import { evaluateRateLimit } from "../functions/_lib/rate-limit.js";

class MockDB {
  constructor() {
    this.counters = new Map();
  }

  prepare(sql) {
    const db = this;

    const handlers = {
      async first(args = []) {
        if (sql.includes("SELECT request_count") && sql.includes("FROM rate_limit_counters")) {
          const [scope, scopeId, endpoint, windowStart] = args;
          const key = `${scope}::${scopeId}::${endpoint}::${windowStart}`;
          const request_count = db.counters.get(key) ?? 0;
          return { request_count };
        }
        return null;
      },

      async run(args = []) {
        if (sql.includes("CREATE TABLE IF NOT EXISTS rate_limit_counters")) {
          return { success: true };
        }

        if (sql.includes("INSERT INTO rate_limit_counters")) {
          const [scope, scopeId, endpoint, windowStart] = args;
          const key = `${scope}::${scopeId}::${endpoint}::${windowStart}`;
          const current = db.counters.get(key) ?? 0;
          db.counters.set(key, current + 1);
        }

        return { success: true };
      },
    };

    return {
      bind(...args) {
        return {
          first: () => handlers.first(args),
          run: () => handlers.run(args),
        };
      },
      run: () => handlers.run([]),
    };
  }
}

function makeContext({ db, mode = "monitor", ip = "203.0.113.10" }) {
  const request = new Request("https://example.com/api/generate", {
    method: "POST",
    headers: {
      "CF-Connecting-IP": ip,
    },
  });

  return {
    request,
    env: {
      DB: db,
      RATE_LIMIT_MODE: mode,
    },
  };
}

function report(label, ok, details = "") {
  const status = ok ? "PASS" : "FAIL";
  const suffix = details ? ` | ${details}` : "";
  console.log(`${status} | ${label}${suffix}`);
  return ok;
}

async function run() {
  const checks = [];

  const dbMonitor = new MockDB();
  const monitorCtx = makeContext({ db: dbMonitor, mode: "monitor", ip: "198.51.100.1" });

  const mon1 = await evaluateRateLimit(monitorCtx, {
    userId: "user-free-1",
    keyType: "free",
    endpoint: "generate",
    limitsByKeyType: { free: 1, paid: 5, test: 5, dev: null },
    defaultUserLimit: 1,
    defaultIpLimit: 50,
    defaultWindowSeconds: 60,
    envWindowKey: "RATE_LIMIT_GENERATE_WINDOW_SECONDS",
    envIpLimitKey: "RATE_LIMIT_GENERATE_IP_LIMIT",
  });
  const mon2 = await evaluateRateLimit(monitorCtx, {
    userId: "user-free-1",
    keyType: "free",
    endpoint: "generate",
    limitsByKeyType: { free: 1, paid: 5, test: 5, dev: null },
    defaultUserLimit: 1,
    defaultIpLimit: 50,
    defaultWindowSeconds: 60,
    envWindowKey: "RATE_LIMIT_GENERATE_WINDOW_SECONDS",
    envIpLimitKey: "RATE_LIMIT_GENERATE_IP_LIMIT",
  });

  checks.push(report("Monitor: primeira chamada nao excede", mon1.exceeded === false, `exceeded=${mon1.exceeded}`));
  checks.push(report("Monitor: segunda chamada excede", mon2.exceeded === true, `exceeded=${mon2.exceeded}`));
  checks.push(report("Monitor: nao bloqueia quando excede", mon2.shouldBlock === false, `shouldBlock=${mon2.shouldBlock}`));

  const dbEnforce = new MockDB();
  const enforceCtx = makeContext({ db: dbEnforce, mode: "enforce", ip: "198.51.100.2" });
  await evaluateRateLimit(enforceCtx, {
    userId: "user-free-2",
    keyType: "free",
    endpoint: "generate",
    limitsByKeyType: { free: 1, paid: 5, test: 5, dev: null },
    defaultUserLimit: 1,
    defaultIpLimit: 50,
    defaultWindowSeconds: 60,
    envWindowKey: "RATE_LIMIT_GENERATE_WINDOW_SECONDS",
    envIpLimitKey: "RATE_LIMIT_GENERATE_IP_LIMIT",
  });
  const enf2 = await evaluateRateLimit(enforceCtx, {
    userId: "user-free-2",
    keyType: "free",
    endpoint: "generate",
    limitsByKeyType: { free: 1, paid: 5, test: 5, dev: null },
    defaultUserLimit: 1,
    defaultIpLimit: 50,
    defaultWindowSeconds: 60,
    envWindowKey: "RATE_LIMIT_GENERATE_WINDOW_SECONDS",
    envIpLimitKey: "RATE_LIMIT_GENERATE_IP_LIMIT",
  });

  checks.push(report("Enforce: excedente bloqueia", enf2.shouldBlock === true, `shouldBlock=${enf2.shouldBlock}`));

  const dbDev = new MockDB();
  const devCtx = makeContext({ db: dbDev, mode: "enforce", ip: "198.51.100.3" });
  const devResult = await evaluateRateLimit(devCtx, {
    userId: "user-dev-1",
    keyType: "dev",
    endpoint: "generate",
    limitsByKeyType: { free: 1, paid: 1, test: 1, dev: null },
    defaultUserLimit: 1,
    defaultIpLimit: 1,
    defaultWindowSeconds: 60,
    envWindowKey: "RATE_LIMIT_GENERATE_WINDOW_SECONDS",
    envIpLimitKey: "RATE_LIMIT_GENERATE_IP_LIMIT",
  });

  checks.push(report("Dev: bypass ativo", devResult.bypass === true, `bypass=${devResult.bypass}`));
  checks.push(report("Dev: nunca bloqueia", devResult.shouldBlock === false, `shouldBlock=${devResult.shouldBlock}`));
  checks.push(report("Dev: header de bypass presente", devResult.headers?.["X-RateLimit-Bypass"] === "dev"));

  const allOk = checks.every(Boolean);
  console.log("-");
  console.log(allOk ? "RESULTADO FINAL: PASS" : "RESULTADO FINAL: FAIL");
  if (!allOk) process.exitCode = 1;
}

run().catch((err) => {
  console.error("Falha ao executar smoke test de rate limit:", err);
  process.exit(1);
});