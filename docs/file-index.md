# Índice de Arquivos (baseado em cabeçalhos)

Gerado em: 2026-04-12

Este indexador lista arquivos com base no cabeçalho presente em cada módulo e descreve a função exata e a lógica de funcionamento.

---
## src (selecionados)
- Função exata: Componente raiz React — gerencia UI pós-login, estado global, modais e integra hooks de estado.
- Lógica de funcionamento:
  - Lazy-load de `LoginScreen` e composição de componentes (ModalBase, FlashCard, CardFormModal).
  - Importa hooks (`useCards`, `usePersist`, `useStats`, `useStudy`, `useWindowWidth`) e utilitários de `utils/appCore`.
  - Orquestra persistência, sincronização e handlers de revisão (SRS).
- Nome: `src/main.jsx`
- Função exata: Entrada da aplicação — monta React DOM, injeta `GoogleOAuthProvider`, importa estilos principais.
- Nome: `src/LoginScreen.jsx`
- Função exata: Tela de login/landing com fluxo OAuth; fornece CTAs, hero e cards de demonstração.
- Nome: `src/mockAuth.js`
- Função exata: Mock de fetch para desenvolvimento: retorna respostas simuladas para `/api/auth/login`, `/api/generate` e `/api/explain`.
- Nome: `src/utils/appCore.js`
- Função exata: Utilitários de domínio (SRS, cálculo de próxima revisão, parse de cards, store local, helpers de data e theme).
- `src/hooks/useStudy.js`: Monta fila de estudo (focus queue) priorizando erros e filtros por matéria/subcategoria.
- `src/hooks/useWindowWidth.js`: Hook utilitário com debounce para largura da janela.
- `src/.gitignore`: Regras de ignore específicas da pasta `src` (node_modules, .env, dist).

---
Observações:
- Esta seção cobre os arquivos textuais presentes em `src`. Arquivos binários (ex: `hero.png`) não foram modificados.
- Se quiser que eu adicione cabeçalhos inline/more detalhados em arquivos específicos (ex: `App.jsx` ou hooks), diga quais e eu aplico.


## functions/api (selecionados)

### functions/api/activate.js
- Nome: `functions/api/activate.js`
- Função exata: Endpoints de ativação de chaves (GET/POST/DELETE) — consulta status, vincula e invalida chaves de ativação para o usuário autenticado.
- Lógica de funcionamento:
  - `onRequestGet`: lê `activation_keys` e `generation_log` para devolver tipo da chave, limite diário, uso do dia e data de expiração (paid/test têm 365 dias).
  - `onRequestPost`: valida formato da chave, verifica conflitos, vincula a chave ao usuário, atualiza `activated_at`, e registra eventos analíticos (trackEvent/trackEventOnce).
  - `onRequestDelete`: marca a chave como `deleted` e desvincula do usuário.

### functions/api/explain.js
- Nome: `functions/api/explain.js`
- Função exata: Endpoint SSE POST que recebe dispositivos legais e produz explicações estruturadas via pipeline multi-provider de IA.
- Lógica de funcionamento:
  - Orquestra chamadas a provedores (Groq/OpenRouter, Mistral, Gemini, DeepSeek) com failover e parsing robusto de JSON retornado.
  - Implementa prompts sofisticados, regras de granularidade e fusão das respostas.
  - Captura métricas via `recordAiRequestMetric` e avalia rate-limit antes de executar.

### functions/api/entitlements.js
- Nome: `functions/api/entitlements.js`
- Função exata: Endpoint para inspeção e administração de entitlements — GET retorna snapshot; POST aplica/removem overrides (admin).
- Lógica de funcionamento:
  - `onRequestGet`: invoca `resolveUserEntitlements` do `_lib/entitlements` para retornar enforced vs simulated e diferenças.
  - `onRequestPost`: protegido por `x-admin-secret` (ENTITLEMENTS_ADMIN_SECRET); aceita `userId`, `entitlementKey` e `entitlementValue` ou `remove=true` para manipular overrides.

### functions/api/flags.js
- Nome: `functions/api/flags.js`
- Função exata: API para resolução de feature flags por usuário (GET) e administração de overrides (POST).
- Lógica de funcionamento:
  - Resolve flags padrão por `keyType` e aplica overrides armazenados em `user_feature_flags`.
  - POST exige cabeçalho `x-admin-secret` (FEATURE_FLAGS_ADMIN_SECRET) e persiste overrides com `INSERT ... ON CONFLICT`.

### functions/api/generate.js
- Nome: `functions/api/generate.js`
- Função exata: Endpoint POST para geração de flashcards via IA (DeepSeek por padrão), com regras de prompt, limites diários e rate-limiting.
- Lógica de funcionamento:
  - Valida autenticação e limites diários (activation_keys + generation_log).
  - Avalia rate-limit via `_lib/rate-limit.evaluateRateLimit` e pode bloquear (mode=enforce) ou apenas monitorar.
  - Faz chamada ao provider DeepSeek, parseia JSON, persiste contagem diária e grava métricas via `recordAiRequestMetric`.

### functions/api/observability.js
- Nome: `functions/api/observability.js`
- Função exata: Helpers de instrumentação — cria traços de requisição, logging estruturado, captura de exceções (Sentry envelope) e `trackedJson` para respostas instrumentadas.
- Lógica de funcionamento:
  - `createRequestTrace` cria objeto trace com `requestId` e timestamps.
  - `logRequest` grava JSON com latência e dados relevantes; `captureException` manda envelope ao Sentry se `SENTRY_DSN` configurado.
  - `trackedJson` registra logs e erros e retorna `Response` com `X-Request-Id`.

### functions/api/sync.js
- Nome: `functions/api/sync.js`
- Função exata: Endpoints GET/POST para sincronizar estado completo do usuário (persistência simples em `app_state`).
- Lógica de funcionamento:
  - GET: retorna `app_state` por chave `state-${userId}` (JSON único).
  - POST: valida JSON e persiste via `INSERT OR REPLACE` em `app_state` (limite de payload 5MB).

### functions/api/analytics.js
- Nome: `functions/api/analytics.js`
- Função exata: Persiste eventos analíticos com suporte a `once_key` e consentimento via cookie.
- Lógica de funcionamento:
  - `trackEvent` e `trackEventOnce` gravam em `analytics_events` usando `INSERT OR IGNORE`; `trackEventOnce` usa índice único em `once_key`.
  - Respeita cookie `analytics_consent=granted` para gravação.

### functions/api/billing/webhook.js
- Nome: `functions/api/billing/webhook.js`
- Função exata: Recebe webhooks do Stripe, valida assinatura e atualiza `billing_events` / `billing_subscriptions`.
- Lógica de funcionamento:
  - Verifica `STRIPE_WEBHOOK_SECRET` (ou permite inseguro se configurado), parseia payload, normaliza evento via `_lib/billing.normalizeStripeEvent`, grava evento e aplica `upsertSubscription` quando vinculado a `userId`.

### functions/api/billing/status.js
- Nome: `functions/api/billing/status.js`
- Função exata: Endpoint GET que retorna se billing está configurado e o estado da assinatura do usuário (modo sombra).

### functions/api/billing/checkout.js
- Nome: `functions/api/billing/checkout.js`
- Função exata: Cria sessão de Checkout no Stripe e registra intenção de assinatura (shadow mode suportado).
- Lógica de funcionamento:
  - Chama API Stripe (`/v1/checkout/sessions`) com `STRIPE_SECRET_KEY`, persiste `upsertSubscription` com status `checkout_started`.

### functions/api/v1/openapi.js
- Nome: `functions/api/v1/openapi.js`
- Função exata: Endpoint que serve o contrato OpenAPI v1 em JSON para documentação das rotas.

### functions/api/metrics/summary.js
- Nome: `functions/api/metrics/summary.js`
- Função exata: Endpoint GET que retorna resumo operacional das métricas de IA para usuários autenticados (p50/p90, successRate, providers, erros recentes).
  - Usa `getAiOperationsSummary` do `_lib/ai-metrics`.

### functions/api/metrics/export.js
- Nome: `functions/api/metrics/export.js`
- Função exata: Endpoint admin que exporta métricas `ai_request_metrics` em CSV, filtrável por janela e provider.
- Autenticação via header `x-admin-secret` comparado com `AI_METRICS_ADMIN_SECRET` ou `FEATURE_FLAGS_ADMIN_SECRET`.

### functions/api/metrics/estimate.js
- Nome: `functions/api/metrics/estimate.js`
- Função exata: Endpoint GET que retorna estimativas de latência/tempo (p50/p90/avg) por endpoint usando `_lib/ai-metrics`.

### functions/api/metrics/ai.js
- Nome: `functions/api/metrics/ai.js`
- Função exata: Painel operacional de IA para administradores (acesso via `x-admin-secret`) — devolve `getAiOperationsSummary`.


## functions/_lib/ai-metrics.js
- Nome: `functions/_lib/ai-metrics.js`
- Função exata: Coleta, persiste e sumariza métricas de requisições a provedores de IA (latência, providers usados, status/erros).
- Lógica de funcionamento:
  - `ensureAiMetricsSchema(context)`: cria a tabela `ai_request_metrics` e índices úteis (`created_at`, `endpoint+created_at`, `provider_final`).
  - `recordAiRequestMetric(context, metric)`: grava um registro com metadados da chamada (id, endpoint, status, user_id, key_type, mode, request_id, duration_ms, provider_final, providers_json, error_code, error_message, created_at). Quando disponível, offloads a gravação usando `context.waitUntil` para não bloquear a resposta.
  - `fetchRecentMetrics(context, windowHours)`: consulta métricas recentes usando `datetime('now', '-N hours')` para janelas de tempo.
  - `getAiEstimateSummary(context, {windowHours})` e `getAiOperationsSummary(context, {windowHours})`: consolidam por endpoint (generate/explain) e por provider, calculando p50/p90/avg, taxas de sucesso/erro e lista de erros recentes.
  - Utilitários: funções para calcular percentis, normalizar nomes de providers e agregar estatísticas por endpoint/provider.

---

## functions/_lib/billing.js
- Nome: `functions/_lib/billing.js`
- Função exata: Utilitários de billing — gerenciar tabelas `billing_subscriptions` e `billing_events`, normalizar eventos de webhook (Stripe), verificar assinaturas (timing-safe) e fornecer helpers de upsert/consulta de assinaturas.
- Lógica de funcionamento:
  - `ensureBillingSchema(context)`: cria tabelas `billing_subscriptions` e `billing_events` e índices importantes (`provider_customer_id`, `provider_subscription_id`, `event_type, created_at`).
  - `getUserSubscription(context, userId)`: retorna a linha de assinatura normalizada para um usuário.
  - `upsertSubscription(context, {...})`: insere ou atualiza o registro de assinatura do usuário (INSERT ... ON CONFLICT DO UPDATE).
  - `saveBillingEvent(context, {provider, eventId, eventType, userId, payload})`: grava eventos recebidos (idempotente via INSERT OR IGNORE) com payload serializado de forma segura.
  - `findUserIdByBillingRefs(context, {customerId, subscriptionId})`: busca `user_id` por referências do provedor.
  - `normalizeStripeEvent(event)`: mapeia payloads Stripe para um objeto normalizado (eventType, eventId, userId, planCode, status, datas convertidas).
  - `verifyStripeSignature({payload, signatureHeader, secret})`: valida assinatura HMAC-SHA256 no estilo Stripe com comparação timing-safe.

---

## functions/_lib/entitlements.js
- Nome: `functions/_lib/entitlements.js`
- Função exata: Centraliza regras de permissões e limites por plano e resolve as permissões por usuário combinando chaves de ativação, informações de billing e overrides manuais.
- Lógica de funcionamento:
  - Define `ENTITLEMENTS_BY_PLAN` com valores por plano (`free`, `paid`, `test`, `dev`) — flags e limites diários.
  - `ensureEntitlementsSchema(context)`: cria a tabela `user_entitlement_overrides` quando necessário.
  - `getUserKeyPlan(context, userId)`: consulta `activation_keys` para determinar o `keyPlan` (enforced).
  - `getUserEntitlementOverrides(context, userId)`: carrega overrides por usuário e faz parsing de tipos (`true`/`false`/`null`/numérico/string).
  - `resolveUserEntitlements(context, userId)`: combina `keyPlan`, `billing` (via `getUserSubscription`) e `overrides` para produzir:
    - `entitlementsEnforced` (baseado na chave) e `entitlementsSimulated` (baseado na assinatura quando ativa)
    - `differences` entre enforced e simulated
    - `shadowMode` (controlado por `ENTITLEMENTS_SHADOW_MODE`) para testar sem aplicar alterações.
  - `setEntitlementOverride` / `removeEntitlementOverride`: APIs para gravar/remover overrides por usuário (INSERT ON CONFLICT DO UPDATE / DELETE).

---

Observações:
- Este índice deve ser mantido conforme novos arquivos recebem cabeçalhos semelhantes. Você pediu que eu vá adicionando aos poucos — atualmente incluí `ai-metrics`, `billing` e `entitlements`.
- Sugestão futura: gerar automaticamente este arquivo a partir de um script que leia os 3 primeiros comentários de cada módulo e atualize o índice.

---

## functions/_lib/rate-limit.js
- Nome: `functions/_lib/rate-limit.js`
- Função exata: Implementa contadores de rate limiting por escopo (`user`/`ip`) e endpoint; avalia limites e retorna cabeçalhos e telemetria para uso em handlers.
- Lógica de funcionamento:
  - `ensureRateLimitSchema(context)`: cria a tabela `rate_limit_counters` com PRIMARY KEY (`scope`, `scope_id`, `endpoint`, `window_start`).
  - `bumpCounter(context, {scope, scopeId, endpoint, windowStart})`: insere ou atualiza (incrementa) o contador para a janela atual usando `INSERT ... ON CONFLICT ... DO UPDATE` e retorna o novo valor.
  - `getRateLimitMode(context)`: lê `RATE_LIMIT_MODE` (valores `monitor` ou `enforce`).
  - `evaluateRateLimit(context, {...})`: fluxo principal — normaliza `keyType`, calcula janela (`windowStart`) baseado em `windowSeconds`, aplica bypass para `dev`, incrementa contadores para usuário e IP (quando aplicáveis), compõe cabeçalhos `X-RateLimit-*` e retorna estrutura com `exceeded`, `shouldBlock`, `headers` e `telemetry` com dados de contagem/limites.
  - Utilitários: `parsePositiveInt`, `normalizeKeyType`, `getClientIp` (lê `CF-Connecting-IP`, `X-Forwarded-For`, `X-Real-IP`).
  - Configuração via ambiente: `RATE_LIMIT_MODE`; `evaluateRateLimit` consulta chaves passadas (`envWindowKey`, `envIpLimitKey`) para valores por ambiente.
  - Uso esperado: chamadores devem verificar `shouldBlock` e responder apropriamente (por exemplo 429) quando `mode` é `enforce`.

---
