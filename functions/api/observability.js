// Observability utilities:
// - Request tracing, structured logging, Sentry envelope building, and helper `trackedJson` to return responses.
// - Exports: `createRequestTrace`, `setTraceUserId`, `withRequestIdHeader`, `logRequest`, `captureException`, `trackedJson`.
// - Uso: importado por handlers para instrumentação e captura de erros; agendas uploads com `context.waitUntil` quando disponível.
const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function nowIso() {
  return new Date().toISOString();
}

function makeEventId() {
  return crypto.randomUUID().replace(/-/g, "");
}

function safeErrorMessage(err) {
  if (!err) return null;
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return String(err);
}

function schedule(context, promise) {
  const p = promise.catch(() => {});
  if (typeof context.waitUntil === "function") {
    context.waitUntil(p);
  }
}

function buildSentryEnvelope(dsn, payload) {
  const header = {
    event_id: payload.event_id,
    dsn,
    sent_at: nowIso(),
    sdk: { name: "estudeflashcards-observability", version: "1.0.0" },
  };

  const itemHeader = { type: "event" };
  return `${JSON.stringify(header)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(payload)}`;
}

export function createRequestTrace(context) {
  const url = new URL(context.request.url);
  return {
    requestId: crypto.randomUUID(),
    startedAtMs: Date.now(),
    method: context.request.method,
    endpoint: url.pathname,
    userId: null,
  };
}

export function setTraceUserId(trace, userId) {
  trace.userId = userId || null;
}

export function withRequestIdHeader(trace, headers = {}) {
  return {
    ...headers,
    "X-Request-Id": trace.requestId,
  };
}

export function logRequest(trace, status, error = null, extra = {}) {
  const payload = {
    timestamp: nowIso(),
    request_id: trace.requestId,
    method: trace.method,
    endpoint: trace.endpoint,
    user_id: trace.userId,
    status,
    latency_ms: Date.now() - trace.startedAtMs,
    ...extra,
  };

  const message = safeErrorMessage(error);
  if (message) payload.error = message;

  const serialized = JSON.stringify(payload);
  if (message || status >= 500) {
    console.error(serialized);
  } else {
    console.log(serialized);
  }
}

export function captureException(context, trace, err, extra = {}) {
  const dsn = context.env.SENTRY_DSN;
  if (!dsn) return;

  let parsedDsn;
  try {
    parsedDsn = new URL(dsn);
  } catch {
    return;
  }

  const projectId = parsedDsn.pathname.replace(/^\//, "");
  if (!projectId) return;

  const eventId = makeEventId();
  const message = safeErrorMessage(err) || "Unhandled error";
  const errorType = err instanceof Error ? err.name : "Error";

  const eventPayload = {
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: "javascript",
    level: "error",
    transaction: `${trace.method} ${trace.endpoint}`,
    tags: {
      endpoint: trace.endpoint,
      method: trace.method,
    },
    user: trace.userId ? { id: trace.userId } : undefined,
    request: {
      method: trace.method,
      url: trace.endpoint,
      headers: {
        "x-request-id": trace.requestId,
      },
    },
    extra: {
      request_id: trace.requestId,
      ...extra,
    },
    exception: {
      values: [
        {
          type: errorType,
          value: message,
          stacktrace: err instanceof Error && err.stack
            ? {
                frames: err.stack
                  .split("\n")
                  .map((line) => ({ filename: line.trim() }))
                  .slice(0, 50),
              }
            : undefined,
        },
      ],
    },
  };

  const envelope = buildSentryEnvelope(dsn, eventPayload);
  const ingestUrl = `${parsedDsn.protocol}//${parsedDsn.host}/api/${projectId}/envelope/`;

  schedule(
    context,
    fetch(ingestUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
      },
      body: envelope,
    })
  );
}

export function trackedJson(context, trace, body, status = 200, options = {}) {
  const { error = null, headers = {}, extra = {} } = options;

  logRequest(trace, status, error, extra);
  if (error) {
    captureException(context, trace, error, { status, ...extra });
  }

  return new Response(JSON.stringify(body), {
    status,
    headers: withRequestIdHeader(trace, {
      ...JSON_HEADERS,
      ...headers,
    }),
  });
}
