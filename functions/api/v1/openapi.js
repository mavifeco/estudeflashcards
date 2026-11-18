// OpenAPI spec endpoint:
// - GET: retorna o contrato OpenAPI v1 em JSON descrevendo as rotas públicas, autenticadas e administrativas.
// - Uso: útil para documentação automatizada e ferramentas de cliente.
import { createRequestTrace, trackedJson } from "../observability.js";

const OPENAPI_SPEC = {
  openapi: "3.1.0",
  info: {
    title: "EstudeFlashcards API",
    version: "1.1.0",
    description: "Contrato oficial v1 da API, compatível com as rotas atuais.",
  },
  paths: {
    "/api/auth/login": {
      post: {
        tags: ["auth"],
        summary: "Autentica usuário via Google OAuth ou chave dev",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  credential: { type: "string" },
                  loginMethod: { type: "string", enum: ["google", "access_key"] },
                },
                required: ["credential"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Login efetuado (sessão gravada em cookie HttpOnly)",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    user: { $ref: "#/components/schemas/UserProfile" },
                  },
                  required: ["user"],
                  additionalProperties: true,
                },
              },
            },
          },
          400: { $ref: "#/components/responses/Error" },
          401: { $ref: "#/components/responses/Error" },
          403: { $ref: "#/components/responses/Error" },
          404: { $ref: "#/components/responses/Error" },
          409: { $ref: "#/components/responses/Error" },
          429: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
          503: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/auth/me": {
      get: {
        tags: ["auth"],
        summary: "Valida sessão atual via cookie HttpOnly e aplica sliding refresh",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Sessão ativa",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    user: { $ref: "#/components/schemas/UserProfile" },
                  },
                  required: ["user"],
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
    "/api/auth/logout": {
      post: {
        tags: ["auth"],
        summary: "Encerra sessão, limpa cookie HttpOnly e revoga o JWT atual",
        responses: {
          200: {
            description: "Logout concluído",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    message: { type: "string" },
                  },
                  required: ["success"],
                  additionalProperties: true,
                },
              },
            },
          },
        },
      },
    },
    "/api/account": {
      delete: {
        tags: ["account"],
        summary: "Exclui permanentemente a conta do usuário e todos os seus dados (LGPD)",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  confirm: { type: "string", enum: ["EXCLUIR"] },
                },
                required: ["confirm"],
              },
            },
          },
        },
        responses: {
          200: {
            description: "Conta e dados excluídos",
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
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/sync": {
      get: {
        tags: ["sync"],
        summary: "Retorna estado completo ou incremental (?since) do usuário",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [
          {
            in: "query",
            name: "since",
            required: false,
            schema: { type: "string" },
            description: "Timestamp ISO-8601 para sincronização incremental por delta",
          },
        ],
        responses: {
          200: {
            description: "Estado do app (full ou delta)",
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
        summary: "Persiste deltas ou estado completo do usuário",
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
                    updatedAt: { type: "string" },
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
        summary: "Consulta status da chave e entitlements do usuário",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Status de ativação",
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
        summary: "Vincula atomicamente uma chave de ativação ao usuário",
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
          410: { $ref: "#/components/responses/Error" },
          429: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
      delete: {
        tags: ["activation"],
        summary: "Invalida permanentemente a chave atual do usuário",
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
        summary: "Gera flashcards via IA (JSON ou SSE streaming)",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  payload: { type: "string", maxLength: 12000 },
                  subject: { type: "string", maxLength: 120 },
                  subcats: {
                    type: "array",
                    items: { type: "string" },
                  },
                  sourceType: { type: "string", enum: ["raw_input", "explanation_bundle"] },
                  studyMode: {
                    type: "string",
                    enum: ["padrao", "lei_seca", "jurisprudencia", "caderno_erros", "cebraspe"],
                  },
                  stream: { type: "boolean" },
                },
                required: ["payload"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Array de cards gerados ou stream SSE (text/event-stream)",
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
          403: { $ref: "#/components/responses/Error" },
          429: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
          502: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/flags": {
      get: {
        tags: ["flags"],
        summary: "Retorna flags resolvidas por tipo de chave e overrides do usuário",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: "Flags do usuário",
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
        summary: "Define ou remove override de flag por usuário (admin dev + segredo)",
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
                  remove: { type: "boolean" },
                },
                required: ["userId", "flagName"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Override salvo ou removido",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    userId: { type: "string" },
                    flagName: { type: "string" },
                    enabled: { type: "boolean" },
                    removed: { type: "boolean" },
                  },
                  required: ["success", "userId", "flagName"],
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
    "/api/entitlements": {
      get: {
        tags: ["entitlements"],
        summary: "Retorna entitlements resolvidos do usuário",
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
        summary: "Define ou remove override de entitlement por usuário (admin dev + segredo)",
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
    "/api/admin/users": {
      get: {
        tags: ["admin"],
        summary: "Lista e busca usuários com plano, validade, consumo hoje e cards (admin dev)",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [
          {
            in: "query",
            name: "q",
            required: false,
            schema: { type: "string" },
          },
        ],
        responses: {
          200: {
            description: "Lista de usuários",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    users: {
                      type: "array",
                      items: { type: "object", additionalProperties: true },
                    },
                  },
                  additionalProperties: true,
                },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          403: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
      post: {
        tags: ["admin"],
        summary: "Cria ou revoga chaves de ativação (admin dev)",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  action: { type: "string", enum: ["create_key", "revoke_key"] },
                  keyType: { type: "string", enum: ["test", "paid"] },
                  expiresInDays: { type: "number" },
                  key: { type: "string" },
                },
                required: ["action"],
                additionalProperties: true,
              },
            },
          },
        },
        responses: {
          200: {
            description: "Operação executada",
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
    "/api/admin/housekeeping": {
      post: {
        tags: ["admin"],
        summary: "Executa limpeza de contadores, métricas antigas, eventos e tokens expirados",
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        parameters: [
          {
            in: "header",
            name: "x-admin-secret",
            required: false,
            schema: { type: "string" },
          },
        ],
        responses: {
          200: {
            description: "Contagem de registros removidos",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    purged: { type: "object", additionalProperties: { type: "number" } },
                    timestamp: { type: "string" },
                  },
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
    "/api/metrics/estimate": {
      get: {
        tags: ["metrics"],
        summary: "Retorna estimativa de tempo de latência (p50/p90/avg)",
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
        summary: "Resumo operacional de IA para usuários dev/test",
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
            description: "Resumo de latência/saúde por provider",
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
          403: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/metrics/reset": {
      post: {
        tags: ["metrics"],
        summary: "Remove métricas recentes do usuário dev autenticado",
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
            description: "Métricas removidas",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ok: { type: "boolean" },
                  },
                  additionalProperties: true,
                },
              },
            },
          },
          401: { $ref: "#/components/responses/Error" },
          403: { $ref: "#/components/responses/Error" },
          500: { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/metrics/ai": {
      get: {
        tags: ["metrics"],
        summary: "Painel operacional completo de IA (admin)",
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
    "/api/metrics/export": {
      get: {
        tags: ["metrics"],
        summary: "Exporta métricas brutas de IA em CSV (admin)",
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
          {
            in: "query",
            name: "provider",
            required: false,
            schema: { type: "string" },
          },
          {
            in: "query",
            name: "limit",
            required: false,
            schema: { type: "number" },
          },
        ],
        responses: {
          200: {
            description: "Arquivo CSV com métricas de requisições",
            content: {
              "text/csv": {
                schema: { type: "string" },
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
        description: "Erro padrão",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorResponse" },
          },
        },
      },
    },
    schemas: {
      UserProfile: {
        type: "object",
        properties: {
          id: { type: "string" },
          email: { type: "string" },
          name: { type: "string" },
          google_id: { type: "string" },
        },
        required: ["id", "email", "name"],
        additionalProperties: true,
      },
      ErrorResponse: {
        type: "object",
        properties: {
          error: { type: "string" },
          limitReached: { type: "boolean" },
          keyType: { type: "string" },
          usedToday: { type: "number" },
          dailyLimit: { type: ["number", "null"] },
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
          tipo: { type: "string", enum: ["basic", "cloze", "certo_errado"] },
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
