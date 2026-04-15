// OpenAPI spec endpoint:
// - GET: retorna o contrato OpenAPI v1 em JSON descrevendo as rotas públicas e schemas.
// - Uso: útil para documentação automatizada e ferramentas de cliente.
import { createRequestTrace, trackedJson } from "../observability.js";

const OPENAPI_SPEC = {
  openapi: "3.1.0",
  info: {
    title: "EstudeFlashcards API",
    version: "1.0.0",
    description: "Contrato oficial v1 da API, compativel com as rotas atuais.",
  },
  paths: {
    "/api/auth/login": {
      post: {
        tags: ["auth"],
        summary: "Autentica usuario via Google OAuth",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  credential: { type: "string" },
                },
                required: ["credential"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Login efetuado",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    token: { type: "string" },
                    user: {
                      type: "object",
                      properties: {
                        id: { type: "string" },
                        email: { type: "string" },
                        name: { type: "string" },
                        google_id: { type: "string" },
                      },
                      required: ["id", "email", "name", "google_id"],
                      additionalProperties: true,
                    },
                  },
                  required: ["token", "user"],
                  additionalProperties: true,
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/sync": {
      get: {
        tags: ["sync"],
        summary: "Retorna estado persistido do usuario",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Estado do app",
            content: {
              "application/json": {
                schema: {
                  oneOf: [
                    { $ref: "#/components/schemas/AppState" },
                    {
                      type: "object",
                      additionalProperties: true,
                    },
                  ],
                },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
      post: {
        tags: ["sync"],
        summary: "Persiste estado completo do usuario",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Estado salvo com sucesso",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                  },
                  required: ["success"],
                  additionalProperties: true,
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          401: { $ref: "#/components/responses/Error" },
          413: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/activate": {
      get: {
        tags: ["activation"],
        summary: "Consulta status da chave do usuario",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Status de ativacao",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ActivateStatus" },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
      post: {
        tags: ["activation"],
        summary: "Vincula chave de ativacao ao usuario",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  key: { type: "string" },
                },
                required: ["key"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Chave ativada",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    type: { type: "string" },
                    limit: { type: ["number", "null"] },
                    expiresAt: { type: ["string", "null"] },
                    alreadyLinked: { type: "boolean" },
                  },
                  required: ["success"],
                  additionalProperties: true,
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          401: { $ref: "#/components/responses/Error" },
          404: { $ref: "#/components/responses/Error" },
          409: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
      delete: {
        tags: ["activation"],
        summary: "Invalida chave atual do usuario",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Chave invalidada",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                  },
                  required: ["success"],
                  additionalProperties: true,
                },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          404: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/generate": {
      post: {
        tags: ["cards"],
        summary: "Gera flashcards via IA",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  payload: { type: "string" },
                  subject: { type: "string" },
                  subcats: {
                    type: "array",
                    items: { type: "string" },
                  },
                  sourceType: { type: "string", enum: ["raw_input", "explanation_bundle"] },
                },
                required: ["payload"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Cards gerados",
            content: {
              "application/json": {
                schema: {
                  type: "array",
                  items: { $ref: "#/components/schemas/GeneratedCard" },
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          401: { $ref: "#/components/responses/Error" },
          429: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/explain": {
      post: {
        tags: ["explain"],
        summary: "Gera explicacao de dispositivos legais via SSE",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  payload: { type: "string" },
                  materia: { type: "string" },
                },
                required: ["payload", "materia"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Stream SSE com progresso e resultado final",
            content: {
              "text/event-stream": {
                schema: {
                  type: "string",
                  description: "Eventos SSE no formato data: {json}",
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          401: { $ref: "#/components/responses/Error" },
          429: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/flags": {
      get: {
        tags: ["flags"],
        summary: "Retorna flags resolvidas por tipo de chave e overrides do usuario",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Flags do usuario",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    hasKey: { type: "boolean" },
                    keyType: { type: "string", enum: ["free", "paid", "test", "dev"] },
                    flags: { type: "object", additionalProperties: { type: "boolean" } },
                    defaultsFromKeyType: { type: "object", additionalProperties: { type: "boolean" } },
                    overrideCount: { type: "number" },
                  },
                  required: ["hasKey", "keyType", "flags", "defaultsFromKeyType", "overrideCount"],
                  additionalProperties: true,
                },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
      post: {
        tags: ["flags"],
        summary: "Define override de flag por usuario (admin)",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [
          {
            in: "header",
            name: "x-admin-secret",
            required: true,
            schema: { type: "string" },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  userId: { type: "string" },
                  flagName: { type: "string" },
                  enabled: { type: "boolean" },
                },
                required: ["userId", "flagName", "enabled"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Override salvo",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    userId: { type: "string" },
                    flagName: { type: "string" },
                    enabled: { type: "boolean" },
                  },
                  required: ["success", "userId", "flagName", "enabled"],
                  additionalProperties: true,
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          401: { $ref: "#/components/responses/Error" },
          403: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
          503: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/billing/status": {
      get: {
        tags: ["billing"],
        summary: "Retorna status de assinatura do usuário (modo sombra)",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Status de assinatura",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    shadowMode: { type: "boolean" },
                    provider: { type: "string" },
                    billingEnabled: { type: "boolean" },
                    subscription: {
                      type: ["object", "null"],
                      additionalProperties: true,
                    },
                  },
                  required: ["shadowMode", "provider", "billingEnabled", "subscription"],
                  additionalProperties: true,
                },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/billing/checkout": {
      post: {
        tags: ["billing"],
        summary: "Cria sessão de checkout no Stripe",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  priceId: { type: "string" },
                  planCode: { type: "string" },
                  successUrl: { type: "string" },
                  cancelUrl: { type: "string" },
                },
                required: ["priceId"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Sessão criada",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    shadowMode: { type: "boolean" },
                    checkoutUrl: { type: "string" },
                    sessionId: { type: "string" },
                    note: { type: "string" },
                  },
                  required: ["success", "shadowMode", "checkoutUrl", "sessionId"],
                  additionalProperties: true,
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          401: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
          503: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/billing/webhook": {
      post: {
        tags: ["billing"],
        summary: "Recebe eventos do Stripe e atualiza status de assinatura",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Webhook processado",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    shadowMode: { type: "boolean" },
                    received: { type: "string" },
                    userLinked: { type: "boolean" },
                    note: { type: "string" },
                  },
                  required: ["success", "shadowMode", "received", "userLinked"],
                  additionalProperties: true,
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
          503: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/entitlements": {
      get: {
        tags: ["entitlements"],
        summary: "Retorna entitlements do usuário (enforced e simulado)",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Snapshot de entitlements",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: true,
                },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
      post: {
        tags: ["entitlements"],
        summary: "Define ou remove override de entitlement por usuário (admin)",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [
          {
            in: "header",
            name: "x-admin-secret",
            required: true,
            schema: { type: "string" },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  userId: { type: "string" },
                  entitlementKey: { type: "string" },
                  entitlementValue: {},
                  remove: { type: "boolean" },
                },
                required: ["userId", "entitlementKey"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Override processado",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: true,
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          401: { $ref: "#/components/responses/Error" },
          403: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/metrics/estimate": {
      get: {
        tags: ["metrics"],
        summary: "Retorna estimativa de tempo para geração e explicação",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Estimativas de latência",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: true,
                },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/metrics/summary": {
      get: {
        tags: ["metrics"],
        summary: "Resumo operacional de IA para usuarios autenticados",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [
          {
            in: "query",
            name: "windowHours",
            required: false,
            schema: { type: "number" },
          },
        ],
        responses: {
          200: {
            description: "Resumo de latencia/saude por provider",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: true,
                },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/metrics/ai": {
      get: {
        tags: ["metrics"],
        summary: "Painel operacional de IA (admin)",
        parameters: [
          {
            in: "header",
            name: "x-admin-secret",
            required: true,
            schema: { type: "string" },
          },
          {
            in: "query",
            name: "windowHours",
            required: false,
            schema: { type: "number" },
          },
        ],
        responses: {
          200: {
            description: "Resumo operacional de IA",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: true,
                },
              },
            },
          },
          403: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
          503: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1/openapi": {
      get: {
        tags: ["docs"],
        summary: "Retorna contrato OpenAPI v1",
        responses: {
          200: {
            description: "OpenAPI JSON",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: true,
                },
              },
            },
          },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
      cookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "auth_token",
      },
    },
    responses: {
      Error: {
        description: "Erro padrao",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorResponse" },
          },
        },
      },
    },
    schemas: {
      ErrorResponse: {
        type: "object",
        properties: {
          error: { type: "string" },
          limitReached: { type: "boolean" },
          keyType: { type: "string" },
          usedToday: { type: "number" },
          dailyLimit: { type: "number" },
        },
        required: ["error"],
        additionalProperties: true,
      },
      AppState: {
        type: "object",
        properties: {
          cards: { type: "array", items: { type: "object", additionalProperties: true } },
          archived: { type: "array", items: { type: "object", additionalProperties: true } },
        },
        additionalProperties: true,
      },
      ActivateStatus: {
        type: "object",
        properties: {
          hasKey: { type: "boolean" },
          type: { type: "string" },
          limit: { type: ["number", "null"] },
          usedToday: { type: "number" },
          expiresAt: { type: ["string", "null"] },
          expired: { type: "boolean" },
          srsConfig: {
            type: "object",
            properties: {
              intervals: {
                type: "object",
                properties: {
                  fail: { type: "number" },
                  hard: { type: "number" },
                  good: { type: "number" },
                  easy: { type: "number" },
                },
                additionalProperties: true,
              },
              masteredThreshold: { type: "number" },
              matureInterval: { type: "number" },
            },
            additionalProperties: true,
          },
        },
        required: ["hasKey", "type", "limit", "usedToday", "expired"],
        additionalProperties: true,
      },
      GeneratedCard: {
        type: "object",
        properties: {
          frente: { type: "string" },
          verso_resposta: { type: "string" },
          verso_fundamentacao: { type: "string" },
        },
        required: ["frente", "verso_resposta", "verso_fundamentacao"],
        additionalProperties: true,
      },
    },
  },
};

export async function onRequestGet(context) {
  const trace = createRequestTrace(context);
  const origin = new URL(context.request.url).origin;

  const spec = {
    ...OPENAPI_SPEC,
    servers: [{ url: origin }],
  };

  return trackedJson(context, trace, spec, 200, {
    headers: {
      "Content-Type": "application/vnd.oai.openapi+json; charset=utf-8",
    },
  });
}
