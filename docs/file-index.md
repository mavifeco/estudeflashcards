# Índice de Arquivos (baseado em cabeçalhos)

Gerado em: 2026-04-12

Este indexador lista arquivos com base no cabeçalho presente em cada módulo e descreve a função exata e a lógica de funcionamento.

---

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
