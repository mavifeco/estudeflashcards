// README-DEV.md - file purpose: .md code
# README-DEV

## Script de Geração de Chaves

O script `generate_keys.mjs` (removido) era um manual de geração de chaves de acesso ao sistema. Ele criava chaves no formato `XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX` usando caracteres seguros (sem I, O, 0, 1). O script aceitava os parâmetros `--type` (dev, test, paid, free) e `--count` para definir quantas chaves gerar. Embora o script tenha sido excluído, as instruções de uso foram migradas para a documentação interna e podem ser encontradas no histórico de commits ou no próprio arquivo (agora removido).

--- 


Manual tecnico-operacional completo do projeto.

Objetivo deste documento:
1. Ser o guia unico de desenvolvimento e operacao.
2. Registrar tudo que foi implementado e como usar.
3. Servir de checklist para manutencao, testes e release.

Regra obrigatoria:
1. Atualizar este arquivo a cada entrega relevante.
2. Atualizar o README comercial quando a entrega adicionar valor de produto.

## 1) Visao Geral da Arquitetura

Frontend:
1. React + Vite.
2. Tela unica principal em src/App.jsx com hooks customizados.

Backend:
1. Cloudflare Functions.
2. Persistencia em D1.
3. Auth por Google OAuth + JWT (cookie HttpOnly e fallback Bearer).

IA:
1. Geração de cards em /api/generate.
2. Explicação de Lei Seca em /api/explain (SSE + pipeline multi-modelo).
3. Diagrama visual do pipeline em docs/explain-pipeline-diagram.html.

## 1.1) Diagrama de Chamadas do Explain

Arquivo recomendado para manter o diagrama técnico:
1. docs/explain-pipeline-diagram.html

Motivo:
1. Mantém o README-DEV legível (sem bloco gigante de HTML/CSS inline).
2. Permite evoluir visualmente o fluxo sem poluir documentação textual.
3. Facilita revisão de arquitetura em PRs.

## 2) Fluxo de Acesso por Tipo de Usuario

Tipos:
1. free: usuario sem chave.
2. paid: usuario com chave paid.
3. test: usuario com chave de teste nao comercial.
4. dev: uso interno.

Origem do tipo:
1. Tabela activation_keys em D1.
2. Se chave paid/test expirar, usuario volta a free para efeitos de acesso.

## 3) Endpoints Oficiais

Auth e conta:
1. POST /api/auth/login
2. GET|POST|DELETE /api/activate

Estudo:
1. POST /api/generate
2. POST /api/explain
3. GET|POST /api/sync

Governanca e docs:
1. GET|POST /api/flags
2. GET|POST /api/entitlements
3. GET /api/v1/openapi

Billing:
1. GET /api/billing/status
2. POST /api/billing/checkout
3. POST /api/billing/webhook

## 4) Implementacoes Ja Entregues

### 4.1 Observabilidade Basica

Objetivo:
1. Rastrear cada request com request_id.
2. Padronizar logs em JSON.
3. Captura passiva de excecoes com Sentry.

Arquivos:
1. functions/api/observability.js
2. functions/api/sync.js
3. functions/api/activate.js
4. functions/api/auth/login.js
5. functions/api/generate.js
6. functions/api/explain.js

Como validar:
1. Fazer request para qualquer endpoint.
2. Confirmar header X-Request-Id na resposta.
3. Confirmar log estruturado no runtime.

### 4.2 Analytics de Funil (tracking)

Objetivo:
1. Medir ativacao.
2. Medir primeira sessao.
3. Medir geração de card.
4. Medir conversao para pago.

Arquivos:
1. functions/api/analytics.js
2. functions/api/activate.js
3. functions/api/generate.js
4. functions/api/sync.js
5. docs/analytics-funnel.md

Eventos coletados:
1. activation_success
2. first_session
3. card_generation
4. paid_conversion

Consulta pronta:
1. Usar SQL em docs/analytics-funnel.md

### 4.3 Contrato OpenAPI v1

Objetivo:
1. Contrato estavel para web e Android futuro.
2. Compatibilidade com rotas atuais.

Arquivo:
1. functions/api/v1/openapi.js

Uso:
1. GET /api/v1/openapi

### 4.4 Feature Flags por Chave + Override

Objetivo:
1. Rollout gradual seguro por perfil.
2. Override por usuario para testes controlados.

Arquivos:
1. functions/api/flags.js
2. src/App.jsx
3. functions/api/v1/openapi.js

Resolucao de flags:
1. Aplica defaults por keyType.
2. Aplica overrides por usuario.

Flag ja integrada no frontend:
1. can_access_beta
2. Controla selo Beta e painel beta de logs.

### 4.5 Compliance inicial (Termos, Privacidade e Consentimento)

Objetivo:
1. Estabelecer base minima de conformidade para operacao comercial.
2. Tornar analytics dependente de consentimento explicito do usuario.

Arquivos:
1. public/termos.html
2. public/privacidade.html
3. src/App.jsx
4. src/LoginScreen.jsx
5. functions/api/analytics.js

Implementado:
1. Pagina publica de Termos de Uso.
2. Pagina publica de Politica de Privacidade.
3. Banner de consentimento no app com botoes Aceitar/Recusar.
4. Persistencia de consentimento via cookie analytics_consent e localStorage.
5. Analytics do backend so grava eventos quando analytics_consent=granted.

Como validar:
1. Limpar cookie/localStorage de consentimento e recarregar app.
2. Confirmar exibicao do banner.
3. Clicar em Recusar e confirmar que banner some.
4. Clicar em Aceitar e confirmar que banner some.
5. Verificar acesso a /termos.html e /privacidade.html.
6. Validar que eventos analytics so sao processados quando consentimento for granted.

### 4.6 Billing em modo sombra (Stripe)

Objetivo:
1. Integrar cobranca sem bloquear usuarios.
2. Validar fluxo de checkout e webhook com seguranca.
3. Registrar status de assinatura para futura ativacao comercial.

Arquivos:
1. functions/_lib/billing.js
2. functions/api/billing/status.js
3. functions/api/billing/checkout.js
4. functions/api/billing/webhook.js
5. functions/api/v1/openapi.js

Comportamento do modo sombra:
1. Checkout e webhook funcionam normalmente.
2. Status de assinatura e eventos sao gravados no D1.
3. Nenhum bloqueio de acesso e aplicado automaticamente.

Tabelas criadas automaticamente:
1. billing_subscriptions
2. billing_events

Variaveis de ambiente de billing:
1. STRIPE_SECRET_KEY (obrigatoria para checkout)
2. STRIPE_WEBHOOK_SECRET (obrigatoria para webhook seguro)
3. BILLING_SHADOW_MODE (default ativo; use 0 para desligar)
4. BILLING_ALLOW_INSECURE_WEBHOOK (opcional, apenas dev)

### 4.7 Entitlements por plano (modo sombra)

Objetivo:
1. Resolver beneficios por plano sem bloquear usuarios.
2. Comparar plano enforced (chave) vs plano simulado (billing ativo).
3. Permitir override por usuario para testes controlados.

Arquivos:
1. functions/_lib/entitlements.js
2. functions/api/entitlements.js
3. functions/api/v1/openapi.js

Comportamento:
1. enforcedPlan usa plano atual por chave.
2. simulatedPlan usa billing ativo quando aplicavel.
3. Nenhum bloqueio automatico e aplicado (modo sombra).

Tabela criada automaticamente:
1. user_entitlement_overrides

Variaveis de ambiente:
1. ENTITLEMENTS_SHADOW_MODE (default ativo)
2. ENTITLEMENTS_ADMIN_SECRET (obrigatoria para POST admin)

### 4.8 Rate limit por IP + usuario (monitoramento)

Objetivo:
1. Medir excesso de uso por endpoint sem bloquear usuarios na fase inicial.
2. Preparar ativacao gradual de bloqueio em modo enforce.
3. Garantir bypass total para keyType dev.

Arquivos:
1. functions/_lib/rate-limit.js
2. functions/api/generate.js
3. functions/api/explain.js

Comportamento:
1. Chave de controle por endpoint + usuario + IP em janelas de tempo.
2. Modo default: monitor (nao bloqueia; apenas sinaliza excesso em headers/log).
3. Modo enforce: retorna 429 quando excede.
4. Usuario dev: bypass sempre ativo (sem bloqueio e sem amarras).

Tabela criada automaticamente:
1. rate_limit_counters

### 4.9 Painel de metricas operacionais de IA

Objetivo:
1. Medir latencia real de generate/explain para operacao comercial.
2. Expor estimativa de tempo para o usuario no frontend.
3. Expor painel tecnico de saude por provider para administracao.

Arquivos:
1. functions/_lib/ai-metrics.js
2. functions/api/metrics/estimate.js
3. functions/api/metrics/ai.js
4. src/App.jsx
5. functions/api/v1/openapi.js

Implementado:
1. Persistencia de metricas por request em ai_request_metrics.
2. Sumario de latencia p50/p90 por endpoint.
3. Sumario de sucesso/erro por provider.
4. Endpoint autenticado de estimativa: GET /api/metrics/estimate.
5. Endpoint autenticado de resumo operacional: GET /api/metrics/summary.
6. Endpoint admin operacional: GET /api/metrics/ai (x-admin-secret).
7. Painel visual no frontend (beta/dev) com latencia, saude por provider e buckets de erro.
6. Exibicao no frontend de tempo estimado para gerar e explicar.

Tabela criada automaticamente:
1. ai_request_metrics

### 4.10 Confiabilidade do pipeline multi-IA (T15)

Objetivo:
1. Reduzir erros sem abrir mao de multi-IA com backups.
2. Remover classificacao automatica de ramo por IA.
3. Priorizar providers mais estaveis para operacao comercial.

Arquivos:
1. functions/api/explain.js
2. src/App.jsx

Implementado:
1. Disciplina/tipo de direito agora e obrigatoria no backend de explain.
2. Classificacao automatica por IA removida do pipeline.
3. Orquestracao de failover ajustada: Groq e Mistral priorizados; OpenRouter mantido como backup intermediario.
4. Timeout por provider refinado para reduzir travamentos.
5. Registro de tentativas e erros por provider para auditoria operacional.

## 5) Variaveis de Ambiente

Obrigatorias de base:
1. JWT_SECRET
2. FEATURE_FLAGS_ADMIN_SECRET
3. ENTITLEMENTS_ADMIN_SECRET

Opcionais:
1. SENTRY_DSN

Billing:
1. STRIPE_SECRET_KEY
2. STRIPE_WEBHOOK_SECRET
3. BILLING_SHADOW_MODE
4. BILLING_ALLOW_INSECURE_WEBHOOK

Entitlements:
1. ENTITLEMENTS_SHADOW_MODE

Rate limit:
1. RATE_LIMIT_MODE (monitor ou enforce; default monitor)
2. RATE_LIMIT_GENERATE_WINDOW_SECONDS
3. RATE_LIMIT_GENERATE_IP_LIMIT
4. RATE_LIMIT_EXPLAIN_WINDOW_SECONDS
5. RATE_LIMIT_EXPLAIN_IP_LIMIT

Metricas IA:
1. AI_METRICS_ADMIN_SECRET (segredo para endpoint admin /api/metrics/ai)

Seguranca:
1. Nunca versionar .env real.
2. Manter .env.example atualizado.
3. Rotacionar chaves em caso de exposicao.

## 6) Testes Automatizados Disponiveis

### 6.1 Teste de flags em um comando

Comando:
1. npm run test:flags

Arquivo do teste:
1. scripts/flags-smoke.mjs

### 6.2 Teste de billing em um comando

Comando:
1. npm run test:billing

Arquivo do teste:
1. scripts/billing-smoke.mjs

### 6.3 Teste de entitlements em um comando

Comando:
1. npm run test:entitlements

Arquivo do teste:
1. scripts/entitlements-smoke.mjs

O que valida:
1. GET /api/entitlements sem auth retorna 401.
2. GET autenticado retorna 200.
3. Plano enforced e simulado resolvidos corretamente.
4. POST admin com secret invalido retorna 403.
5. POST admin aplica override.
6. POST admin remove override.

### 6.4 Teste de rate limit em um comando

Comando:
1. npm run test:ratelimit

Arquivo do teste:
1. scripts/ratelimit-smoke.mjs

O que valida:
1. Monitor: excesso detectado sem bloqueio.
2. Enforce: excesso gera bloqueio.
3. Dev: bypass ativo e sem bloqueio.

### 6.5 Build de seguranca

### 6.6 Teste de metricas em um comando

Comando:
1. npm run test:metrics

Arquivo do teste:
1. scripts/metrics-smoke.mjs

O que valida:
1. GET /api/metrics/estimate sem auth retorna 401.
2. GET /api/metrics/estimate autenticado retorna 200.
3. GET /api/metrics/summary sem auth retorna 401.
4. GET /api/metrics/summary autenticado retorna 200.
5. GET /api/metrics/ai sem secret retorna 403.
6. GET /api/metrics/ai com secret invalido retorna 403.
7. GET /api/metrics/ai com secret valido retorna 200.

### 6.7 Build de seguranca

Comando:
1. npm run build

Objetivo:
1. Garantir que frontend compila apos mudancas.

## 7) Runbook Rapido de Operacao

Subir ambiente local:
1. npm install
2. npm run dev

Validar rapidamente antes de commit:
1. npm run build
2. npm run test:flags
3. npm run test:billing
4. npm run test:entitlements
5. npm run test:ratelimit
6. npm run test:metrics

Validar contrato API:
1. abrir /api/v1/openapi

Validar metricas operacionais:
1. GET /api/metrics/estimate autenticado deve retornar p50/p90 para generate/explain.
2. GET /api/metrics/summary autenticado deve retornar providers e errorBuckets.
3. GET /api/metrics/ai com x-admin-secret deve retornar resumo por provider.

## 8) Feature Flags e Entitlements na Pratica

GET /api/flags:
1. Retorna keyType, flags resolvidas e contagem de overrides.

POST /api/flags:
1. Exige x-admin-secret.
2. Body: userId, flagName, enabled.

GET /api/entitlements:
1. Retorna enforcedPlan, simulatedPlan e diferencas.

POST /api/entitlements:
1. Exige x-admin-secret.
2. Body: userId, entitlementKey, entitlementValue.
3. Para remover override, usar remove=true.

## 9) Troubleshooting

Erro 401 em /api/flags ou /api/entitlements:
1. Usuario nao autenticado.

Erro 403 em POST admin:
1. x-admin-secret invalido.

Erro 503 em billing checkout/webhook:
1. STRIPE_SECRET_KEY ou STRIPE_WEBHOOK_SECRET ausente.

Selo Beta nao aparece:
1. Conferir GET /api/flags e flags.can_access_beta.
2. Conferir keyType.
3. Recarregar app apos alterar flag.

## 10) Checklist de Release

Antes do commit:
1. Build passa.
2. test:flags passa.
3. test:billing passa.
4. test:entitlements passa.
5. Sem segredos em arquivos versionados.
6. README-DEV atualizado.
7. README comercial atualizado quando houver valor novo de produto.

Antes de deploy:
1. Variaveis de ambiente revisadas.
2. OpenAPI acessivel e coerente.
3. Flags e entitlements sensiveis desligados por padrao.

Pos deploy:
1. Validar X-Request-Id nas respostas.
2. Validar eventos de analytics chegando.
3. Validar rotas criticas de login, generate, explain, sync, flags, entitlements e billing.

## 11) Historico Curto (estado atual)

Ja concluido:
1. Topico 1: Observabilidade.
2. Topico 2: Metricas de funil.
3. Topico 3: OpenAPI v1.
4. Topico 4: Feature flags por chave + integracao inicial no frontend.
5. Topico 5: Compliance inicial (Termos, Privacidade e consentimento de analytics).
6. Topico 6: Billing em modo sombra (checkout, webhook e persistencia).
7. Topico 7: Entitlements por plano (enforced x simulado + override admin).
8. Topico 8: Rate limit por IP + usuario em modo monitoramento com bypass dev.
9. Topico 10: Painel de metricas operacionais de IA + estimativa de tempo no frontend.
10. Topico 15: Confiabilidade do pipeline multi-IA com disciplina obrigatoria no explain.
