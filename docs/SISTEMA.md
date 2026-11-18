# EstudeFlashcards — Documentação do Sistema

> Documento-mestre e vivo. Reflete o **código real** (o código vence qualquer README antigo).
> Mantido conforme `.agents/skills/documentador-sistema/SKILL.md`. Nunca registrar segredos aqui.

**Última atualização:** 2026-11-17

---

## 1. Visão geral e objetivo do produto

**EstudeFlashcards** é um SPA (PWA) de estudo com **flashcards e repetição espaçada (SRS)**, voltado a **Concursos Públicos e Exame de Ordem (OAB) multidisciplinares** (Direito, Jurisprudência STF/STJ, Língua Portuguesa, Raciocínio Lógico/Exatas, Tecnologia da Informação, Contabilidade, Administração Pública, Economia e demais disciplinas de editais). O usuário cola material de estudo (lei seca, questão comentada, informativo/súmula, resumo de aula) e uma IA gera cards atômicos (`frente`, `verso_resposta`, `verso_fundamentacao`, `tipo`) em 5 modos (`padrao`, `lei_seca`, `jurisprudencia`, `caderno_erros`, `cebraspe`). O aplicativo suporta cards **básicos**, **Cloze** (`{{c1::...}}`) e **Certo ou Errado** (estilo Cebraspe), baralho inicial curado gratuito (`STARTER_DECK`, 10 cards), criação/edição manual, modo foco, estatísticas (heatmap de 140 dias, streak, retenção 30d, sanguessugas, meta diária) e agenda semanal.

Modelo de acesso (por **chave de ativação**, sem billing — o Stripe foi removido):

| Plano | Origem | Gerações IA/dia | Rate limit (req/60 s) | Observações |
|---|---|---|---|---|
| `free` | sem chave (ou chave `paid`/`test` expirada) | 3 | 20 | padrão |
| `paid` | chave `paid` | 30 | 80 | validade explícita (`expires_at`) ou 365 dias após ativação |
| `test` | chave `test` | 50 | 120 | validade explícita (`expires_at`) ou 365 dias; acesso beta |
| `dev` | chave `dev` | ilimitado (`null`) | 300 | beta + `AdminModal` (usuários/chaves/housekeeping) + painel de logs |

Criação manual e revisão espaçada são ilimitadas em todos os planos (texto em `ActivationScreen.jsx`).

---

## 2. Stack e arquitetura

Versões reais de `package.json` (semver declarado):

| Camada | Tecnologia | Versão |
|---|---|---|
| UI | `react`, `react-dom` | `^19.2.4` |
| Build | `vite`, `@vitejs/plugin-react` | `^8.0.0`, `^6.0.0` |
| Minificador | `oxc` (padrão do Vite 8; `esbuild` removido) | — |
| Estado | `zustand` | `^5.0.14` |
| Login | `@react-oauth/google` | `^0.13.4` |
| Matemática | `katex` (+ `katex/dist/katex.min.css`) | `^0.19.1` |
| Testes | `vitest` | `^5.0.5` |
| Lint | `eslint`, `@eslint/js`, plugins react/hooks/refresh | `^9.39.4`, `^9.39.4`, `^7.37.5`/`^7.0.1`/`^0.5.2` |

- **Frontend:** React 19 + Vite 8, Zustand 5, **IndexedDB local (`estudeflashcards_db`) + fila outbox para sync delta offline-first**, mobile-first (tap targets ≥ 44 px, `env(safe-area-inset-bottom)`, gestos touch com trava de eixo), design system StageShow (`src/design-system.css` + `src/index.css`), KaTeX com rolagem horizontal inercial. PWA (`public/sw.js`, `public/manifest.json` com ícones PNG 192/512/maskable, `public/register-sw.js`, toast `PwaUpdateToast`) e headers de segurança/CSP em `public/_headers`.
- **Backend:** **Cloudflare Pages Functions** (roteamento por arquivo em `functions/`), runtime Workers (Web Crypto, `ReadableStream`). SSE para geração de cards em tempo real.
- **Banco:** **Cloudflare D1** (SQLite), binding `env.DB`. DDL versionado em `migrations/0001_initial_schema.sql` + `migrations/0002_security_hardening.sql` + `migrations/0003_relational_structure.sql` (13 tabelas). Vários handlers também mantêm `ensure*Schema` idempotente em runtime memoizado por isolate.
- **IA:** OpenRouter `deepseek/deepseek-v4-flash` (primário, `provider: { data_collection: "deny" }`, `max_tokens: 4096`) → DeepSeek direto `deepseek-chat` (fallback 1, `max_tokens: 4096`) → OpenRouter `tencent/hy3:free` (fallback 2 **restrito exclusivamente a usuários `free`**). `AI_TIMEOUT_MS = 25000` por tentativa (stream e não-stream).
- **Auth:** Google OAuth (`flow: 'implicit'`, access token validado em `tokeninfo` + `userinfo` com checagem de `email_verified` e `aud`/`azp` quando `GOOGLE_CLIENT_ID`/`VITE_GOOGLE_CLIENT_ID` está configurado) → JWT HS256 próprio (**7 dias**, com `jti` e revogação em `revoked_tokens`) em cookie `HttpOnly; Secure; SameSite=Lax`; o frontend não recebe nem armazena o token. `GET /api/auth/me` (sliding refresh quando restarem < 5 dias; limpa cookie em 404), `POST /api/auth/logout` (revoga `jti`) e `DELETE /api/account` (exclusão LGPD).
- **Observabilidade & Manutenção:** logs JSON por request (`X-Request-Id`), Sentry por envelope HTTP manual (opcional), métricas de IA em D1 (stream e não-stream) e limpeza via `functions/_lib/housekeeping-runner.js` (`POST /api/admin/housekeeping` + execução oportunista máx. 1×/12h no login/sync).
- **Hospedagem:** Cloudflare Pages (assets de `dist/` + Functions); configuração real em `wrangler.toml` (projeto `estudeflashcards`, binding D1 `DB` → `cards_db`, `pages_build_output_dir = "dist"`, `RATE_LIMIT_MODE = "enforce"`) e template em `wrangler.toml.example`.

```
Browser (React SPA) ──fetch /api/*──► Pages Functions ──► D1 (relacional: cards, review_logs, user_settings...)
        │  IndexedDB + Outbox (localDb.js)     │──► OpenRouter / DeepSeek (SSE Streaming, data_collection: deny)
        └─ Google OAuth (implicit)             └──► Google tokeninfo/userinfo, Sentry
```

---

## 3. Estrutura de pastas e arquivos

```
index.html, vite.config.js, eslint.config.js, package.json, .env.example, wrangler.toml, wrangler.toml.example
AGENTS.md, README.md, README-DEV.md          regras do agente e docs legados (ver §12)
docs/                  SISTEMA.md (documento-mestre vivo), HANDOVER_AGENTE.md (guia para novos agentes),
                       analytics-funnel.md, planejamento-melhorias.md, .sistema-sync.json
models.json, prompt_temp.txt                 scratch local, ignorados pelo git
migrations/        0001_initial_schema.sql (9 tabelas base), 0002_security_hardening.sql (revoked_tokens),
                   0003_relational_structure.sql (cards, review_logs, user_settings, índices e expires_at/tokens IA)
tests/             appCore.test.js, cardImportExport.test.js, security.test.js, stats.test.js, syncMerge.test.js (Vitest, 86 testes)
public/            favicon.svg, icons.svg, manifest.json, sw.js (efc-v5), register-sw.js, _headers, icons/*.png,
                   termos.html, privacidade.html
src/
  main.jsx         entrada; GoogleOAuthProvider (VITE_GOOGLE_CLIENT_ID); KaTeX CSS; limpa legados (user_editais, user_resumos,
                   authToken, activatedKey); setupMockAuth em DEV
  App.jsx          raiz pós-login: /api/auth/me, orquestração de hooks/modais/abas, streak, starter deck, import, reset de stats, consentimento, notificações
  LoginScreen.jsx  landing multidisciplinar + login Google + card demo mobile/desktop + "Acesso dev" oculto (DEV/?dev=1/5× ©)
  mockAuth.js      intercepta fetch em DEV: /api/auth/*, /api/sync (v2 delta/full), /api/activate, /api/generate (studyMode),
                   /api/account, /api/admin/users, /api/admin/housekeeping
  api/client.js    apiClient (timeout 30 s, retry 3× backoff 1s/2s/4s) — usado por ActivationScreen/ContaModal
  store/useAppStore.js   Zustand global (auth, plano, tema, navegação, showAdmin, initialSyncDone, sync, stats, flags/telemetria)
  hooks/           useCards, useCloudSync, useGeneration, usePersist, usePwaUpdate, useStats, useStudy, useWindowWidth
  utils/           appCore.js (SRS SM-2 evoluído, Cloze, Leech, STARTER_DECK, datas, filas, tema, safeHtml+KaTeX),
                   localDb.js (IndexedDB + outbox + migração flashcards-v1), syncMerge.js (LWW, tombstones, applyServerDelta),
                   srsConfig.js, analytics.js, cardImportExport.js (CSV/Anki/pacote JSON até 10 MB/15k), haptics.js, speech.js
  components/      FlashCard, CardFormModal, ArchivedCard, ModalBase, Icons
    account/       ActivationScreen, ContaModal
    layout/        Header, NavTabs
    tabs/          CardsTab, StudyTab
    stats/         StatsView, StatsRetentionKpis, StatsHeatmap, StatsWeeklySchedule
    study/         FocusMode
    ui/            AdminModal, ArchiveModal, DevLogPanel, SmartFilter, BalancaIcon, PwaUpdateToast
functions/
  _lib/            ai-metrics.js, entitlements.js (PLAN_LIMITS/ENTITLEMENTS_BY_PLAN/expires_at), housekeeping-runner.js,
                   rate-limit.js, security.js (timingSafeEqual, verifyAdminSecret, isDevUser, verifySameOrigin, requireDevAdmin)
  api/             account.js (DELETE LGPD), activate, analytics, entitlements, flags, generate, observability, sync (v2 relacional)
    admin/         housekeeping.js, users.js (GET ?q=, POST create_key/revoke_key)
    auth/          login.js, logout.js, me.js, jwt-utils.js
    metrics/       ai, estimate, export, reset, summary
    v1/openapi.js  contrato OpenAPI 3.1 (JSON, 17 endpoints)
scripts/           generate_keys.mjs (CSPRNG), generate_icons.mjs, metrics-queries.sql (+ *.py e check_auth.cjs, scratch ignorado)
.agents/           hooks.json (hook Stop), scripts/docs-sync.mjs, skills/documentador-sistema/SKILL.md
docs/              SISTEMA.md (este), planejamento-melhorias.md, analytics-funnel.md, file-index.md (antigo),
                   .sistema-sync.json (hashes do docs-sync)
```

Arquivos `_lib/*`, `functions/api/analytics.js` e `functions/api/observability.js` não são rotas (exportam só helpers); os demais exportam `onRequestGet/Post/Delete`.

---

## 4. Fluxos principais

### 4.1 Login (Google)
1. `LoginScreen` usa `useGoogleLogin({ flow: 'implicit' })` → `codeResponse.access_token`.
2. `POST /api/auth/login {credential, loginMethod:'google'}` → `validateGoogleToken()` consulta em paralelo `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=...` e `https://www.googleapis.com/oauth2/v3/userinfo`; exige e-mails coincidentes, `email_verified` verdadeiro em ambos e, quando `GOOGLE_CLIENT_ID` ou `VITE_GOOGLE_CLIENT_ID` está configurado (e não contém `"dummy"`), valida `aud`/`azp`.
3. Busca `users` por `google_id = ? OR email = ? LIMIT 1`; se não existe, cria `user-<uuid>` (`crypto.randomUUID()`), e se existir sem `google_id`, atualiza. Dispara `maybeRunOpportunisticHousekeeping(context)`.
4. Assina JWT (`sub`, `email`, `jti` = UUID aleatório, `iat`, `exp` = +`604800` s / **7 dias**) e responde **somente** `{user{id,email,name,google_id}}` + `Set-Cookie: auth_token=<jwt>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=604800`. O token **não** vai no corpo da resposta.
5. `App` guarda apenas `user` em `user_profile` (`localStorage`) e valida a sessão em `GET /api/auth/me`. Quando o JWT tem menos de **5 dias** restantes (`SLIDING_REFRESH_THRESHOLD_SECONDS = 5 * 86400`), `GET /api/auth/me` emite novo cookie com +7 dias (sliding session); se o usuário não existir mais no banco (`404`), limpa o cookie órfão (`Max-Age=0`). Nenhum token fica acessível ao JavaScript.

### 4.2 Login dev por chave de acesso
`loginMethod:'access_key'` (bloco "Acesso dev" no rodapé do `LoginScreen`, exibido somente quando `import.meta.env.DEV`, `?dev=1` na URL ou após 5 cliques no texto `©`): a `credential` é comparada com `context.env.DEV_ACCESS_KEY` usando `timingSafeEqual` (SHA-256 + XOR); exige `keyRow.type === 'dev'` **já vinculada** (`used_by`) e usuário existente. Emite o JWT (7 dias) desse usuário e define o cookie `HttpOnly; SameSite=Lax`. O endpoint tem rate limit por IP (10 req/60 s, bloqueio duro).
Erros: 503 sem `DEV_ACCESS_KEY`; 429 rate limit; 401 chave divergente; 404 chave/usuário inexistente; 403 tipo ≠ `dev`; 409 chave dev sem `used_by`.
Em DEV, `setupMockAuth()` intercepta a rota.

### 4.3 Carga inicial (após autenticar) — `useCloudSync.js`
`App` consulta `GET /api/auth/me` (401 ⇒ desloga). Em seguida `useCloudSync` executa:
1. **Hidratação instantânea local (`localDb.js`):** carrega estado do IndexedDB `estudeflashcards_db` (com migração automática única de `localStorage["flashcards-v1"]`) e aplica imediatamente na UI.
2. **Sync v2 / incremental (`GET /api/sync`):** se já existir `sync_cursor` (ou `_updatedAt`) e cards locais, chama `GET /api/sync?since=...` e aplica `applyServerDelta(local, delta)`; caso contrário, chama `GET /api/sync` (full sync v2) e executa `mergeAppState(local, cloud)` — reenviando em delta eventuais cards locais ausentes quando a outbox estiver vazia. Atualiza `sync_cursor` e, no `finally`, sinaliza `setInitialSyncDone(true)` no Zustand (desbloqueando envios do `usePersist`).
3. `GET /api/activate` → `keyType`, `genLimit`, `planLimits`, `genUsedToday`, `genExpiresAt`; abre `ActivationScreen` apenas se `(!hasKey || type === 'free')` **e** não existir `localStorage["activation_skipped"]`.
4. `GET /api/flags` → `featureFlags`.
5. `GET /api/metrics/estimate` a cada 60 s → `aiEstimate`.
6. `GET /api/metrics/summary?windowHours=24` a cada 60 s, **somente** se `canAccessBeta` → `aiOpsSummary`.
Falhas de rede são silenciosas (app funciona offline).

### 4.4 Ativação de chave
`ActivationScreen`/`ContaModal` → `POST /api/activate {key}` (normaliza `trim().toUpperCase()`; regex `^[A-Z0-9]{5}(-[A-Z0-9]{5}){5}$`) → usa `resolveUserEntitlements` + `computeKeyExpiration` (`expires_at` explícito ou fallback `activated_at + 365 dias`) e vincula **atomicamente** com `UPDATE activation_keys SET used_by = ?, activated_at = ? WHERE key = ? AND (used_by IS NULL OR used_by = '')`, checando `meta.changes` (evita race condition). Rate limit por usuário (10/60 s) e por IP (30/60 s), com bloqueio duro. Se a conta já tem chave expirada ou `deleted`/`free`, ela é desvinculada (`used_by = NULL`) antes da nova associação. Chaves `deleted`/`expired` ou vencidas por `expires_at` são rejeitadas com **410**. `free` padroniza `hasKey: false`; `dev` retorna `limit: null` (ilimitado).
`ActivationScreen.onSkip` grava `localStorage.setItem("activation_skipped", "1")`. Em `ContaModal`, `onActivated` limpa `genExpiresAt`/`activatedKey` quando vierem nulos. "Excluir chave" (`DELETE /api/activate`, 2 `confirm`s) marca `type='deleted'`, `used_by = NULL`, `activated_at = NULL`.

### 4.5 Geração de cards por IA e Streaming SSE
`useGeneration.handleGenerate` → `POST /api/generate {payload, subject, subcats, sourceType:'raw_input', studyMode, stream:true}` (com `AbortController` exposto em `cancelGeneration`; timeout 90 s no cliente; `credentials:'include'`).
Ordem exata no servidor: auth → `resolveUserEntitlements` (verifica `can_access_generate !== false`, `dailyLimit`, `allowFreeFallback = keyType === 'free'`) → rate limit → **pré-reserva atômica** de cota → parse do body (`studyMode` validado contra `padrao|lei_seca|jurisprudencia|caderno_erros|cebraspe`) → validação de tipos/tamanho → chamada IA.
1. **Pré-reserva atômica:** `INSERT INTO generation_log ... ON CONFLICT DO UPDATE SET count = count + 1 WHERE count < ?` (`dev` não consome cota).
2. **Streaming:** conecta upstream (`OpenRouter` com `provider: { data_collection: "deny" }`, `max_tokens: 4096`) e emite `data: {"type":"card","card":{frente,verso_resposta,verso_fundamentacao,tipo}}`; ao final `data: {"type":"done","total":N,"provider":...}` ou `{"type":"error",...}`. Registra métrica real (`recordAiRequestMetric`) com `providerFinal`, `model`, `promptTokens`, `completionTokens` tanto no **SSE** quanto no **não-stream** (sem mascarar `HY3` como `DeepSeek`).
3. **Resiliência/estorno:** `refundQuota()` em timeout, erro upstream, JSON inválido, 0 cards válidos, 400 de validação/tamanho e exceções. No cliente (fluxo JSON), `genUsedToday` só é incrementado após confirmar `>= 1` card válido. Cards gerados recebem `cardType` (`cloze` se `hasCloze`, `certo_errado` se `studyMode === 'cebraspe'` ou `tipo === 'certo_errado'`, senão `basic`) e `updatedAt`, sendo persistidos com delta `{ upserts }`.

### 4.6 Estudo / SRS
`StudyTab` (filtros de matéria/submatéria, modos `due` ["A Revisar"], `flagged` ["Sinalizados"], `all`; quantidade 10/20/50/`all`; empty state dedicado para coleção vazia com botão do Baralho Inicial) → `buildQueue` → `setFocusQueue` → `FocusMode`.
- **Teclado:** `Espaço`/`f` vira o card; **`1`–`4`** avaliam (`fail`/`hard`/`good`/`easy`) após virar; `z`/`Z` desfaz; **`e`/`E`** (ou botão **Editar**) abre `CardFormModal` por cima (`ModalBase` em `zIndex: 1100`); teclas são ignoradas se outro `[role="dialog"]` estiver aberto ou se foco estiver em input/textarea/select/contenteditable.
- **Gestos touch:** swipe para cima vira; swipe horizontal com trava de eixo (`|dx| > |dy| * 1.5 && |dx| > 65`) no verso avalia (`esquerda = fail`, `direita = easy`) com feedback visual.
- **Certo/Errado e Cloze:** cards `certo_errado` oferecem pré-julgamento `[✓ CERTO]` / `[✕ ERRADO]` antes de virar com comparação automática no verso; cards `cloze` ocultam lacunas na frente (`[...]`) e revelam no verso via `safeHtml`.
- **Reaprendizagem intradiária na sessão:** cards avaliados com `fail` retornam ao final da fila atual até **2 vezes** (`MAX_SESSION_REINFORCE = 2`) com selo `"↻ Reforço da sessão"`; `Desfazer (Z)` remove a reinserção da fila e reverte o snapshot + `undoReviewLogIds`.
- **TTS, háptico e simulado:** `speakText` (`pt-BR`), `triggerHaptic`, timer 30 s/60 s por card com virada automática.
- **Agenda manual/SRS:** `StatsWeeklySchedule` grava `revisoes`; dia SRS usa `_srsSession` interceptado por `App.handleRevisoesChange`.

### 4.7 Persistência e sincronização inteligente
- **Camada local (`src/utils/localDb.js`):** IndexedDB `estudeflashcards_db` (stores `cards`, `outbox`, `meta` com `app_settings`, `sync_cursor`, `legacy_migrated`), com fallback automático em `Map` para ambientes sem `indexedDB` (Vitest/Node) e migração automática única de `localStorage["flashcards-v1"]`.
- **Fila delta (`src/hooks/usePersist.js`):** `persist(overrides, delta)` acumula mutações, debounce **800 ms**, calcula diff contra `getLastKnownLocalSnapshot()`, grava localmente, enfileira na `outbox` e executa `flushOutbox()` (fila sequencial única, retry 3× apenas em 5xx/rede; nunca em 400/401/403/413). **Só envia à nuvem quando `initialSyncDone === true`**; atualiza `dataRef.current._updatedAt` e `sync_cursor` com o `updatedAt` retornado pelo servidor.
- **Servidor (`functions/api/sync.js`):** na 1ª requisição do usuário, `ensureUserMigrated` migra o blob legado `app_state` para tabelas relacionais (`cards`, `review_logs`, `user_settings`) em batches de até 40 statements. `GET` aceita `?since=` (delta incremental) ou full sync v2. `POST` aceita `mode: "delta"` (LWW comparando `updatedAt`/`deleted_at`, tombstones `deleted_at`, `review_logs` append-only idempotente, `undoReviewLogIds` e `user_settings` com propagação de `statsResetAt`) e snapshot completo legado.
- **Merge cliente (`src/utils/syncMerge.js`):** `mergeAppState` e `applyServerDelta` aplicam tombstones (`deletedCardIds`), exclusão mútua entre `cards` e `archived`, `mergeRevisoes` por `r.id`, preservam revisões do mesmo dia no `reviewHistory`, respeitam `statsResetAt` para não ressuscitar histórico zerado e fundem `streak`/`statsActivityByDay`/`dailyGoal` (sem piso artificial de 20).

### 4.8 Estatísticas
`useStats(cards, materias, subcatMap)` deriva: `dueAll`, `todayReviewed`, `newCards`, `learning` (`!isNewCard && !isMastered`), `mastered`, `mature`, **`leeches`** (`isLeech`), `mStats` (inclui submatérias presentes nos cards mesmo se ausentes de `subcatMap`; `errRate` = `null` se sem revisões), `last7`, `last7Detailed`, `retentionRate` (30 d na escala **0–100**; `null` se < 5 revisões), `maxDay`.
`StatsView` compõe `StatsRetentionKpis` (Total, A Revisar, Dominados, Maduros, badge `leeches`, meta, donut, retenção 0–100%), `StatsHeatmap` (**140 dias** — 20 semanas — com toque no mobile), `StatsWeeklySchedule` (atrasados/novos entram em hoje via `isDue`; cores adaptadas para light/dark/amoled), nota de `* Acerto` e botão **"Zerar estatísticas"** (`onResetStats`).

### 4.9 Backup e Importação / Exportação
`ContaModal`:
- Backup JSON `{version:"1.9", exportedAt, cards, archived}` → `backup-flashcards-<YYYY-MM-DD>.json`.
- CSV RFC 4180 com BOM UTF-8 e neutralização contra CSV injection (`neutralizeCsvFormula`); reimportação remove `'` residual (`unneutralizeCsvFormula`).
- Anki TSV (`exportCardsToAnki`): escapa `\r?\n` como `<br>` em frente, verso **e** fundamentação (`citation`).
- Pacote de baralho JSON por disciplina (`exportDeckPackage`/`parseDeckPackage`).
- Importação `.csv`/`.tsv`/`.txt` (`parseCardsFromText`): suporta diretivas do Anki moderno (`#separator:`, `#html:`, `#deck:`, `#notetype column:`, `#deck column:`, `#tags column:`, `#guid column:`, `#columns:`), hierarquia `Materia::Submateria`, conversão HTML→Markdown (`<br>`, `<div>`/`<p>`, `<b>`/`<strong>`, `<i>`/`<em>`, `<mark>`→`==`), TSV sem `inQuotes` destrutivo para aspas soltas, IDs únicos via `crypto.randomUUID()` e detecção automática de `cardType: "cloze"`. Limites: **10 MB**, **15.000 cards** e **5.000 caracteres** por campo.

### 4.10 Logout
Frontend (`App.handleLogout`): `POST /api/auth/logout` → servidor revoga o `jti` do JWT em `revoked_tokens` e limpa cookie (`Max-Age=0`). Cliente limpa `clearAllLocalDb()` (IndexedDB), `user_profile`, `keyType`, `genExpiresAt`, `activatedKey`, `activation_skipped`, `flashcards-v1`, e zera o Zustand store (`user`, `initialSyncDone`, `showAdmin`, `showConta`, cards/stats).

### 4.11 Exclusão definitiva de conta (LGPD — `DELETE /api/account`)
`ContaModal` exige digitar `"EXCLUIR"` → `DELETE /api/account { confirm: "EXCLUIR" }`. O servidor valida sessão e `verifySameOrigin`, revoga o JWT atual, marca chaves do usuário como `'deleted'` (sem `used_by`/`activated_at`/`expires_at`), remove registros em `cards`, `review_logs`, `user_settings`, `app_state`, `generation_log`, `ai_request_metrics`, `analytics_events`, `user_entitlement_overrides`, `user_feature_flags` e `users`, anonimiza `revoked_tokens.user_id = NULL` e limpa o cookie. Cliente executa `onAccountDeleted` (`handleLogout`).

### 4.12 Limpeza Automática (*Housekeeping*)
`functions/_lib/housekeeping-runner.js` centraliza `runHousekeeping(db)` (usado por `POST /api/admin/housekeeping`) e `maybeRunOpportunisticHousekeeping(context)` (disparado em background no login e sync no máximo 1× a cada 12h por isolate). Purga: `rate_limit_counters` (`window_start < 24h`), `ai_request_metrics` (`> 60d`), `analytics_events` (`> 90d`), `revoked_tokens` expirados e registros soft-deleted (`deleted_at < 90d`) em `cards` e `review_logs`. `POST /api/admin/housekeeping` aceita segredo admin (`HOUSEKEEPING_ADMIN_SECRET` ‖ `ADMIN_SECRET`) **ou** usuário logado com chave `dev`.

### 4.13 Painel Administrativo (`AdminModal` + `/api/admin/users`)
Acessível pelo `ContaModal` somente para usuários `dev`:
- `GET /api/admin/users?q=`: lista até 50 usuários com chave, tipo, `activatedAt`, `expiresAt`, `usedToday` e `cardsCount` (restrito a `isDevUser`).
- `POST /api/admin/users`: restrito a `isDevUser` + `verifySameOrigin`. Suporta `action: "create_key"` (`paid` ou `test`, validade configurável 1–3650 dias, UI com 7/15/30/365 dias, alphabet CSPRNG sem `I,O,0,1`) e `action: "revoke_key"` (marca `type='expired', used_by=NULL`; bloqueia chaves `dev`). Também aciona `POST /api/admin/housekeeping`.

### 4.14 Consentimento, tema e notificações (dentro de `App.jsx`)
- Banner fixo de privacidade enquanto `analyticsConsent === 'unknown'` (elevado no mobile acima da `NavTabs`).
- `toggleDark` cicla `light → dark → amoled` aplicando `data-theme`.
- Lembrete: `useEffect` depende apenas de `[user, dataRef]` (lê `dataRef.current.cards`), **não** pede permissão no mount (exige `Notification.permission === 'granted'`), só notifica quando `document.visibilityState === 'hidden'` e há cards devidos (`isDue` local).
- `handleResetStats` (2 `confirm`s): zera histórico SRS (`reviewHistory`, `interval=0`, `repetitions=0`, `lapses=0`, `nextReview=null`, `easeFactor=2.5`) + `statsActivityByDay={}`, `statsLastGoalEdit=null`, `streak={count:0,lastDate:null}` e grava `statsResetAt` via `persist` com `{ upserts, settingsChanged: true, statsResetAt }` (servidor também marca `review_logs` anteriores com `deleted_at`).
- Meta diária: `1–300`; `handleDailyGoalChange` permite 1 ajuste/dia no fluxo de stats, enquanto `ContaModal` ajusta via `persist({ dailyGoal }, { settingsChanged: true })`.

---

## 5. Frontend

### 5.1 Store (`src/store/useAppStore.js`, Zustand)
| Grupo | Chaves (estado ← origem) |
|---|---|
| Auth | `user` ← `localStorage.user_profile`, `checkingAuth` (init `true`) — sem token no estado; sessão via cookie `HttpOnly` |
| Plano | `keyType` ← `localStorage.keyType`, `genUsedToday`, `genLimit`, `planLimits`, `genExpiresAt` ← localStorage, `activatedKey` (**somente memória**), `showActivation` |
| Tema | `dark` ← `theme_preference` ou `prefers-color-scheme` (`light`/`dark`/`amoled`) |
| Navegação/modais | `activeTab` (`cards`/`estudar`/`stats`), `showArchive`, `showConta`, `showAdmin`, `showManualCreate`, `editingCard` |
| Sync | `syncStatus` (`synced`/`syncing`/`error`/`offline`), `lastSyncAt`, `initialSyncDone` |
| Stats | `streak {count,lastDate}`, `dailyGoal` (20), `lastFails`, `statsActivityByDay`, `statsLastGoalEdit`, `revisoes` |
| Legado | `caderno` (sem UI; reenviado intacto no sync para não apagar dados antigos) |
| Telemetria/dev | `featureFlags`, `analyticsConsent`, `aiEstimate`, `aiOpsSummary`, `devLogs` |

### 5.2 Hooks
- `useCards(initialCards, initialArchived, persist)` → `{cards, archived, archiveCard, archiveCards, restoreCard, deleteArchived, deleteCards, clearArchive, updateCard, changeMateria, changeMateriaBatch, handleRate, revertCard, setCards, setArchived}`. Usa refs sincronizadas e retorna `newCards` de forma síncrona em `handleRate`/`revertCard`, carimba `updatedAt` em todas as mutações, e envia `delta` (`{ upserts, deletedIds, reviewLogs, undoReviewLogIds }`) ao `persist`.
- `useCloudSync({...})`: §4.3; hidrata `localDb.js`, sincroniza com `/api/sync` (`?since=` ou full), libera `initialSyncDone(true)` no `finally` e respeita `activation_skipped`.
- `useStudy(cards, persist)` → `{studyMateria, setStudyMateria, studySub, setStudySub, studyFilter, setStudyFilter, focusQueue, setFocusQueue, studyPool, studyDue, studyNew, studyLeeches, handleSessionEnd}`. Suporta submatérias/hierarquia `::` e envia `{ settingsChanged: true }` em `handleSessionEnd`.
- `useGeneration(cards, setCards, persist, derivedMaterias, derivedSubcatMap, setGenUsedToday, setDevLogs)` → campos de formulário, `studyMode`/`setStudyMode`, `loading`, `status`, `streamingCards`, `handleGenerate`, `cancelGeneration` (`AbortController`). Aceita SSE (`front.length > 5 && back.length > 3`) e JSON (`front.length > 10 && back.length > 5`), só incrementa `genUsedToday` após cards válidos, define `cardType` e `updatedAt` e envia `delta: { upserts }`.
- `usePersist(initialData)` → `{persist, dataRef, triggerManualSync, flushOutbox}` (debounce 800 ms). Aguarda `initialSyncDone === true`, persiste em `localDb.js` (`IndexedDB` + `outbox`) e envia deltas em fila sequencial única.
- `useStats` (§4.8), `useWindowWidth` (breakpoint mobile `< 768 px`), `usePwaUpdate` → `{showReload, updateApp, dismissUpdate}`.

### 5.3 Utilitários
- `utils/appCore.js`: `SK="flashcards-v1"`, `RATINGS`, `FILTER_OPTIONS`, `FONT_SIZES`, `CARD_FIXED_H=300`, `HDR_H=46`, `FTR_H=50`, `store`, datas locais (`todayLocal`/`yesterdayLocal`/`addDaysLocal`/`pastDateLocal`), `isDue`, `mkId` (`crypto.randomUUID()`), `isMastered`, `isMature`, `isLeech`, `hasCloze`, `safeHtml`, `calculateSrsSchedule`, `calculateNextReview`, `getNextDays`, `errRate`, `shuffleArray`, `buildQueue`, `STARTER_DECK` (10 cards curados), `mkC`, `focusFontSize`.
- `safeHtml(text, optionsOrApplyBold=true)`: aceita booleano legado ou `{ applyBold, clozeMode, activeCloze }`. Protege preços com `$` (ex.: `"De R$ 100 a R$ 500"`) antes de extrair `$$...$$` / `$...$` (KaTeX), converte `==destaque==` e `<mark>` em `<mark class="fc-mark">` (com escape XSS), processa Cloze `{{c1::resposta::dica}}` (`<span class="fc-cloze-blank">[...|dica]</span>` em `front` e `<strong class="fc-cloze-reveal">resposta</strong>` em `back`) e `\n`→`<br/>`.
- `utils/cardImportExport.js`: `neutralizeCsvFormula`, `escapeCsvField`, `exportCardsToCsv`, `exportCardsToAnki`, `exportDeckPackage`, `parseDeckPackage`, `parseCardsFromText`, `downloadFile`. Limites: **10 MB**, **15.000 cards**, 5.000 chars/campo. Suporta diretivas Anki (`#separator:`, `#html:`, `#deck:`, `#notetype column:`, `#deck column:`, `#tags column:`, `#guid column:`, `#columns:`), hierarquia `::`, conversão HTML→Markdown, remoção de `'` CSV ao reimportar, TSV sem `inQuotes` destrutivo e `cardType: "cloze"`.
- `utils/localDb.js`: `loadLocalState`, `saveLocalStateSnapshot`, `enqueueOutboxMutation`, `getOutboxMutations`, `removeOutboxMutations`, `getLocalMeta`, `setLocalMeta`, `getLastKnownLocalSnapshot`, `clearAllLocalDb` (§4.7).
- `utils/syncMerge.js`: `mergeAppState`, `applyServerDelta`, `mergeSingleCard`, `mergeRevisoes` (§4.7).
- `utils/srsConfig.js`: store Zustand `useSrsConfig` alinhado e conectado diretamente a `appCore.js` (`intervals {fail:1,hard:1,good:2,easy:4}`, `secondIntervals {hard:2,good:5,easy:8}`, `masteredThreshold:3`, `masteredMinInterval:14`, `masteredMinEase:2.0`, `matureInterval:21`, `maxInterval:365`, `leechThreshold:6`).
- `utils/speech.js`, `utils/haptics.js`, `utils/analytics.js`.

### 5.4 Componentes e props principais
| Componente | Props relevantes / comportamento |
|---|---|
| `App` | Sem props. Orquestra hooks, `AdminModal`, `handleLoadStarterDeck`, `handleLogout` e §4.14; `lazy(LoginScreen)`; `maxWidth: 1480px`; botão "voltar ao topo" |
| `LoginScreen` | `{onLoginSuccess({user}), C}` — landing multidisciplinar, `FloatingCard` acessível (visível mobile/desktop), CTA restaurado, "Acesso dev" oculto (`DEV`, `?dev=1` ou 5× `©`) |
| `CardsTab` | Geração (`studyMode` selector, contador `X / 12.000`, botão Cancelar, `ramoOptions` + `derivedMaterias`), busca textual na coleção, filtros (`filterMateria`, `filterSub`, `filterPerf`, `filterTag` + reset completo), empty state com Baralho Inicial, paginação 40 cards, ações em massa com barra acima da `NavTabs` no mobile |
| `StudyTab` | `{studyPool, studyDue, studyFilter, setStudyFilter, studyMateria, setStudyMateria, derivedMaterias, studySub, setStudySub, derivedSubcatMap, C, isMobile, setFocusQueue, flaggedCnt, totalCardsCount, onLoadStarterDeck, onGoToCards}`; Bento Deck + empty state dedicado para conta sem cards |
| `FocusMode` | `{queue, onClose, onRate, onUndoRating, onSessionEnd, onFlag, onEditCard, cards, C, dark, isMobile}`; atalhos `1-4`, `E`/Editar, `Z`, `F`/`Espaço`; `Certo/Errado`; Cloze; reforço intradiário até 2×; trava de eixo no swipe; altura `dvh`; `zIndex: 1000` |
| `FlashCard` | flip 3D, áudio TTS, badges (`Cloze`, `C/E`, `Sanguessuga`, `#tags`), flag, citação com quebra de linha, sem aninhamento de botões, checkbox |
| `CardFormModal` | `card?` + `cardType` (`basic`/`cloze`/`certo_errado`), campo `citation`, barra (`**`, `*`, `$fx$`, `==`, `[...]`, listas), tags e `updatedAt` |
| `ModalBase` | `{ title, labelId, onClose, C, maxWidth, children, footer }`; focus trap, `Esc` e overlay em `zIndex: 1100` (acima de `FocusMode` e `NavTabs`) |
| `ContaModal` | plano/cota/validade, ativar/excluir chave, meta diária (`1–300`, chama `persist`), notificação (`/icons/icon-192.png`), exportar/importar, botão Painel Admin (`dev`), exclusão de conta LGPD (`EXCLUIR`), logout, sync manual |
| `AdminModal` | `{ isOpen, onClose, C, isMobile }`; busca usuários (`GET /api/admin/users`), cria chaves `test`/`paid` (7/15/30/365d) com cópia 1-clique, revoga chaves e dispara `housekeeping` |
| `ActivationScreen` | `{onActivated(type,limit,expiresAt,key), onSkip, C}`; `onSkip` grava `activation_skipped=1` |
| `Header` | `{isMobile, C, canAccessBeta, archived, setShowArchive, setShowConta, dark, toggleDark, syncStatus, onManualSync, dailyGoal, todayReviewed}`; título `EstudeFlashcards` / `Concursos & OAB` |
| `StatsView` | `{..., onResetStats}`; nota `* Acerto`, badge `leeches` e botão `"Zerar estatísticas"` |
| `StatsHeatmap` / `StatsRetentionKpis` / `StatsWeeklySchedule` | SVG 140 dias (com toque mobile) / KPIs+donut+retenção `0–100%` (tap targets ≥ 36–44px) / projeção 7 dias com `isDue` + cores por tema |
| `ArchiveModal`/`ArchivedCard` | `{archived, onClear, onRestore, onDelete, isMobile, C}` |
| `PwaUpdateToast` / `DevLogPanel` | toast SW (`zIndex: 9999`) / logs dev (`keyType === 'dev'`, `zIndex: 900`) |

### 5.5 Estado persistido no cliente (`IndexedDB` + `localStorage`)
- **IndexedDB (`estudeflashcards_db`):** object stores `cards` (cards ativos e arquivados com `status`), `outbox` (fila delta pendente) e `meta` (`app_settings`, `sync_cursor`, `legacy_migrated`). Substitui `localStorage["flashcards-v1"]`, migrando e limpando a chave antiga automaticamente na inicialização.
- **`localStorage`:** `user_profile`, `keyType`, `genExpiresAt`, `theme_preference`, `analytics_consent`, `activation_skipped`. **Não** são persistidos `authToken` nem `activatedKey`.
- Card: `{id, front, back, citation, materia, submateria, tags[]?, cardType?, createdAt, repetitions, interval, easeFactor, lapses?, nextReview, reviewHistory[≤50 {date,key}], flagged, updatedAt?, archivedAt?}`.

### 5.6 PWA / Service Worker
`public/sw.js`, cache **`efc-v5`**: precache `/`, `/favicon.svg`, `/icons.svg`; requisições cross-origin (ex.: Google Fonts, GSI) e `/api/*` nunca passam pelo SW; navegação network-first (só grava no cache quando `res.ok`, fallback `/`); estáticos cache-first (só same-origin e `res.ok`, fallback offline em `.catch()`). Registro em `public/register-sw.js`; `public/_headers` aplica CSP e headers de segurança (`X-Frame-Options: DENY`, `nosniff`, HSTS, `Referrer-Policy`, `Permissions-Policy`).

---

## 6. Backend

Convenções: respostas via `trackedJson(context, trace, body, status, {headers, extra, error})` → JSON UTF-8, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Request-Id`; log JSON (`logRequest`) e Sentry (`captureException`) quando há `error`. Auth do usuário: cookie `auth_token` (o servidor ainda aceita `Authorization: Bearer <jwt>` como fallback, mas o frontend não envia mais esse header). `getAuthContextFromRequest`/`getUserIdFromRequest` valida assinatura, `exp`, `iat` (não futuro > 300 s e ≤ 30 dias `MAX_TOKEN_AGE_SECONDS`) e revogação via `revoked_tokens` (falha **fechado** se a tabela existir e o DB falhar; tolera `no such table`).

| Método & rota | Auth | Entrada | Saída | Erros |
|---|---|---|---|---|
| `POST /api/auth/login` | pública (rate limit IP 10/60 s) | `{credential, loginMethod:'google'\|'access_key'}` | `{user{id,email,name,google_id}}` + cookie `HttpOnly; SameSite=Lax` (**7 dias**) | 429; 500; 503; 400; 401; 403; 404; 409 |
| `GET /api/auth/me` | usuário | — | `{user{id,email,name,google_id}}` + sliding refresh (`< 5d` restantes → novo cookie 7d) | 401 `{user:null}`; 404 `{user:null}` (limpa cookie); 500 |
| `POST /api/auth/logout` | pública | — | `{success:true, message}` + `Set-Cookie: auth_token=; Max-Age=0`; revoga o `jti` em `revoked_tokens` | — |
| `DELETE /api/account` | usuário (`verifySameOrigin`) | `{ confirm: "EXCLUIR" }` | `{success:true, message}` + revoga JWT + apaga dados do usuário em todas as tabelas + limpa cookie | 401; 403; 400; 500 |
| `GET /api/sync` | usuário | `?since=<iso>` opcional | v2 incremental `{version:2, fullSync:false, upsertedCards, deletedCardIds, settings, updatedAt}` **ou** full `{version:2, fullSync:true, cards, archived, deletedCardIds, ...settings, _updatedAt}`; registra `first_session` (once) | 401; 500 |
| `POST /api/sync` | usuário | `{mode:'delta', upserts, deletedIds, reviewLogs, undoReviewLogIds, settings}` ou snapshot completo (≤ 5.242.880 chars) | `{success:true, updatedAt}` (LWW por `updatedAt`, tombstones `deleted_at`, `user_settings`) | 401; 413; 400; 500 |
| `GET /api/activate` | usuário | — | `{hasKey,type,limit,planLimits,usedToday,expiresAt,expired}` via `resolveUserEntitlements`; `free` ⇒ `hasKey:false`; `dev` ⇒ `limit:null` | 401; 500 |
| `POST /api/activate` | usuário (rate limit user 10/60 s + IP 30/60 s) | `{key}` | `{success,type,limit,expiresAt}` ou `{…,alreadyLinked:true}` (vínculo atômico) | 429; 401; 400; 404; 410; 409; 500 |
| `DELETE /api/activate` | usuário | — | `{success:true}` (`type='deleted'`, `used_by`/`activated_at` nulos) | 401; 404; 500 |
| `POST /api/generate` | usuário (entitlements + rate limit por plano) | `{payload≤12000, subject, subcats, sourceType, studyMode?:'padrao'\|'lei_seca'\|'jurisprudencia'\|'caderno_erros'\|'cebraspe', stream?}` | array `[{frente,verso_resposta,verso_fundamentacao,tipo}]` **ou** SSE `card`\|`done`\|`error` + `X-RateLimit-*` | 401; 403; 429; 400; 502; 500 |
| `GET /api/admin/users` | usuário `dev` | `?q=` opcional | `{users:[{id,email,name,key,keyType,activatedAt,expiresAt,usedToday,cardsCount,createdAt,updatedAt}], total}` (até 50) | 401; 403; 500 |
| `POST /api/admin/users` | usuário `dev` (`verifySameOrigin`) | `{action:'create_key', keyType:'paid'\|'test', expiresInDays}` ou `{action:'revoke_key', key?, userId?}` | `201 {success,key,type,expiresAt}` ou `200 {success,revoked}` | 401; 403; 400; 404; 500 |
| `POST /api/admin/housekeeping` | admin secret (`HOUSEKEEPING_ADMIN_SECRET`‖`ADMIN_SECRET`) **ou** usuário `dev` | — | `{success:true, purged:{rateLimitCounters, aiMetrics, analyticsEvents, revokedTokens, deletedCards, deletedReviewLogs}, timestamp}` | 401; 500 |
| `GET /api/flags` | usuário | — | `{hasKey,keyType,flags,defaultsFromKeyType,overrideCount}` | 401; 500 |
| `POST /api/flags` | usuário `dev` + `x-admin-secret` = `FEATURE_FLAGS_ADMIN_SECRET` | `{userId, flagName(^[a-z0-9_]{3,64}$), enabled}` | `{success,userId,flagName,enabled}` (upsert) | 401; 403; 503; 400; 500 |
| `GET /api/entitlements` | usuário | — | `{userId,shadowMode,keyPlan,enforcedPlan,simulatedPlan,entitlementsEnforced,entitlementsSimulated,overrides,differences}` | 401; 500 |
| `POST /api/entitlements` | usuário `dev` + `x-admin-secret` = `ENTITLEMENTS_ADMIN_SECRET` | `{userId, entitlementKey, entitlementValue}` ou `{…, remove:true}` | `{success,removed,userId,entitlementKey,entitlementValue?,snapshot}` | 401; 403; 503; 400; 500 |
| `GET /api/metrics/estimate` | usuário | — | `{generatedAt, windowHours:24, endpoints:{generate:{p50Ms,p90Ms,avgMs}}}` (cache 60 s, `LIMIT 200`, sem contagens globais) | 401; 500 |
| `GET /api/metrics/summary?windowHours=` | usuário `dev` ou `test` | `windowHours` sanitizado (1–720) | `{generatedAt,windowHours,endpoints,providers,errorBuckets}` | 401; 403; 500 |
| `POST /api/metrics/reset?windowHours=` | usuário `dev` | `windowHours` sanitizado (1–720, padrão 24) | `{ok:true, windowHours}`; apaga métricas do próprio usuário e limpa cache `estimate` | 401; 403; 500 |
| `GET /api/metrics/ai?windowHours=` | admin (`AI_METRICS_ADMIN_SECRET`‖`FEATURE_FLAGS_ADMIN_SECRET`) | — | resumo completo + `recentErrors` (20) | 503; 403; 500 |
| `GET /api/metrics/export?windowHours=&provider=&limit=` | admin (idem) | `windowHours` 1–720; `provider`; `limit` 1–5000 | CSV `ai_metrics_<epoch>.csv` (inclui `model`, `prompt_tokens`, `completion_tokens`; neutralização CSV) | 503; 403; 500 |
| `GET /api/v1/openapi` | pública | — | contrato OpenAPI 3.1 (JSON, documenta todos os 17 paths acima) | — |

### Libs compartilhadas
- `functions/api/auth/jwt-utils.js`: `MAX_TOKEN_AGE_SECONDS` (30d), `SESSION_TTL_SECONDS` (7d), `SLIDING_REFRESH_THRESHOLD_SECONDS` (5d), `signJWT`, `verifyJWT`, `getTokenFromRequest`, `isTokenRevoked`, `getAuthContextFromRequest`, `getUserIdFromRequest`, `revokeJWT`, `buildAuthCookie(token, maxAge=SESSION_TTL_SECONDS)` (`SameSite=Lax`), `buildLogoutCookie`.
- `functions/_lib/security.js`: `timingSafeEqual`, `verifyAdminSecret`, `isDevUser`, `verifySameOrigin`, `requireDevAdmin`.
- `functions/_lib/housekeeping-runner.js`: `runHousekeeping(db)`, `maybeRunOpportunisticHousekeeping(context)`.
- `functions/api/observability.js`: `createRequestTrace`, `setTraceUserId`, `withRequestIdHeader`, `logRequest`, `captureException`, `trackedJson`.
- `functions/api/analytics.js`: `trackEvent`, `trackEventOnce` (cookie `analytics_consent=granted`, `INSERT OR IGNORE`).
- `functions/_lib/rate-limit.js`: `getRateLimitMode` (padrão `enforce`), `evaluateRateLimit` (§8.4).
- `functions/_lib/entitlements.js`: `PLAN_LIMITS`, `ENTITLEMENTS_BY_PLAN`, `computeKeyExpiration`, `getUserActivationKey`, `getActivationKeyByCode`, `resolveUserEntitlements`, `setEntitlementOverride`, `removeEntitlementOverride` (§8.5).
- `functions/_lib/ai-metrics.js`: `ensureAiMetricsSchema`, `recordAiRequestMetric` (com `model`, `promptTokens`, `completionTokens`), `getAiEstimateSummary` (cache 60 s), `getAiOperationsSummary`, `resetAiEstimateCache`, `sanitizeWindowHours`.

---

## 7. Modelo de dados (D1)

DDL completo em `migrations/0001_initial_schema.sql` + `migrations/0002_security_hardening.sql` + `migrations/0003_relational_structure.sql` (13 tabelas):

| Tabela | Colunas principais | Índices |
|---|---|---|
| `users` | `id TEXT PK`, `email TEXT UNIQUE`, `name TEXT`, `google_id TEXT UNIQUE`, `created_at`, `updated_at` | `idx_users_email`, `idx_users_google_id` |
| `activation_keys` | `key TEXT PK`, `type TEXT NOT NULL`, `used_by TEXT`, `activated_at TEXT`, `expires_at TEXT` (0003), `created_at` | `idx_activation_keys_used_by`, `idx_activation_keys_type` |
| `generation_log` | `user_id TEXT`, `log_date TEXT`, `count INTEGER`, **PK `(user_id, log_date)`** | `idx_generation_log_user_date` |
| `app_state` | `id TEXT PK` (`state-<userId>`), `data TEXT NOT NULL`, `updated_at` (**legado/migração**) | — |
| `cards` (0003) | `user_id`, `id`, `front`, `back`, `citation`, `materia`, `submateria`, `tags_json`, `card_type`, `flagged`, `status` (`active\|archived`), `repetitions`, `interval`, `ease_factor`, `lapses`, `next_review`, `archived_at`, `created_at`, `updated_at`, `deleted_at`, `review_history_json`, **PK `(user_id, id)`** | `idx_cards_user_updated`, `idx_cards_user_status` |
| `review_logs` (0003) | `id TEXT PK`, `user_id`, `card_id`, `rating`, `study_day`, `reviewed_at`, `interval_before`, `interval_after`, `ease_after`, `deleted_at` | `idx_review_logs_user_reviewed`, `idx_review_logs_user_day`, `idx_review_logs_card` |
| `user_settings` (0003) | `user_id TEXT PK`, `daily_goal`, `stats_last_goal_edit`, `dark_theme`, `streak_count`, `streak_last_date`, `last_fails_json`, `activity_by_day_json`, `revisoes_json`, `caderno_json`, `stats_reset_at`, `migrated_from_blob`, `updated_at` | — |
| `ai_request_metrics` | `id TEXT PK`, `endpoint`, `status`, `user_id`, `key_type`, `mode`, `request_id`, `duration_ms`, `provider_final`, `providers_json`, `error_code`, `error_message`, `model`, `prompt_tokens`, `completion_tokens` (0003), `created_at` | `idx_ai_metrics_*` / `idx_ai_request_metrics_*` |
| `rate_limit_counters` | `scope`, `scope_id`, `endpoint`, `window_start INTEGER`, `request_count`, `updated_at`, **PK `(scope, scope_id, endpoint, window_start)`** | `idx_rate_limit_window_start` (0003) |
| `user_entitlement_overrides` | `user_id`, `entitlement_key`, `entitlement_value`, `updated_at`, **PK `(user_id, entitlement_key)`** | — |
| `user_feature_flags` | `user_id`, `flag_name`, `enabled`, `updated_at`, **PK `(user_id, flag_name)`** | — |
| `analytics_events` | `id TEXT PK`, `user_id`, `event_name`, `event_ts`, `once_key`, `metadata` | `idx_analytics_user_event*`, **`UNIQUE idx_analytics_once_key`** (corrigido na 0003) |
| `revoked_tokens` | `jti TEXT PK`, `user_id`, `expires_at INTEGER`, `revoked_at` | `idx_revoked_tokens_expires`, `idx_revoked_tokens_user` |

Em ambientes sem a `0003` aplicada ainda no D1 remoto, `sync.js`, `ai-metrics.js`, `rate-limit.js`, `entitlements.js` e `admin/users.js` criam/toleram colunas e tabelas ausentes com fallbacks seguros (`PRAGMA table_info` / `try-catch`). Sem a `0002`, `isTokenRevoked` loga `no such table` e tolera, mas falha fechado (`true`) para qualquer outro erro de DB. Chaves podem ser geradas por `scripts/generate_keys.mjs` ou pelo painel `AdminModal` (`POST /api/admin/users`).

---

## 8. Regras de negócio

### 8.1 Planos, limites e expiração
- Limite diário centralizado em `PLAN_LIMITS` (`functions/_lib/entitlements.js`): `dev:null`, `test:50`, `paid:30`, `free:3`. Servido por `GET /api/activate` (`planLimits`) e aplicado diretamente por `resolveUserEntitlements` em `activate.js` e `generate.js`.
- `paid`/`test` expiram em `expires_at` quando preenchido ou 365 dias após `activated_at`; expirada ⇒ tratada como `free` (`hasKey:false`, `type:'free'`, `limit:3`). Chaves com tipo `deleted`/`expired` não podem ser reativadas (410) e contam como `free` no `GET /api/activate`.
- Contagem diária no fuso `America/Sao_Paulo` (`Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo'})`) com pré-reserva atômica; `dev` não é contado; falha/0 cards acionam estorno.
- Uma conta só pode ter **uma** chave; uma chave só pode pertencer a **uma** conta (vínculo atômico no `POST /api/activate`).
- Limite de entrada da IA: 12.000 caracteres por chamada; `/api/sync`: 5 MB medidos em `String.length` (não bytes).

### 8.2 SRS (SM-2 evoluído) — `calculateSrsSchedule(card, qualityKey, options)`
Entradas: `repetitions` (padrão 0), `interval` (padrão 0), `lapses` (padrão 0), `easeFactor` (padrão 2.5; ignora valores `< 1.3`). Avaliações desconhecidas retornam `invalid: true` sem alterar `reviewHistory` ou `nextReview`. Considera dias reais de atraso (`overdueDays`) em revisões vencidas (`currentReps >= 1`).

| Avaliação | `easeFactor` | `repetitions` | Intervalo (`reps 0` / `reps 1` / `reps >= 2`) |
|---|---|---|---|
| `fail` | `max(1.3, ease - 0.2)` | `0` (`lapses + 1`, `requeueInSession: true`) | `1` |
| `hard` | `max(1.3, ease - 0.15)` | `0→0`, `1→2`, `≥2→reps+1` | `1` / `base 2 (+0.25×atraso × 1.2)` / `max(int+1, round((int + 0.25×atraso)*1.2))` |
| `good` | se `< 2.5`, recupera `+0.05` até `2.5` | `0→1`, `1→2`, `≥2→reps+1` | `2` / `base 5 (+0.5×atraso × ease)` / `max(int+2, round((int + 0.5×atraso)*ease))` |
| `easy` | `min(3.0, ease + 0.15)` | `0→1`, `1→2`, `≥2→reps+1` | `4` / `base 8 (+atraso × ease × 1.3)` / `max(int+3, round((int + atraso)*ease*1.3))` |

Teto: `interval = min(maxInterval, interval)` (padrão `365`) e compressão pré-edital opcional via `options.examDate` (se `daysUntilExam >= 1`, limita `interval <= daysUntilExam`). Retorno: `{repetitions, interval, easeFactor, lapses, days, requeueInSession}`.
`calculateNextReview` acrescenta `nextReview = addDaysLocal(days, todayStr)` e `reviewHistory = [...antigo, {date: todayStr, key}].slice(-50)`.
`getNextDays(card, key, options)` = `days` (prévia dos botões).
Classificação: `isDue` (sem `nextReview` ou `<= hoje`); `isMastered` (`repetitions >= 3 && interval >= 14 && easeFactor >= 2.0`); `isMature` (`interval >= 21`); `isLeech` (`lapses >= 6` ou `>= 6` `"fail"` no histórico); `errRate = (fail+hard)/histórico`.
Fila (`buildQueue`): separa revisões vencidas (agrupadas em buckets por `errRate*10 + min(overdueDays,60)*0.5`, piores/mais atrasadas primeiro) de cards inéditos (nunca misturados no bucket 0).
Retenção 30 d: % de `good|easy` nas revisões dos últimos 30 dias (`0–100`); `null` se < 5 revisões.

### 8.3 Streak e meta diária
Meta padrão 20; faixa **1–300** unificada entre `App` e `ContaModal` (ambos persistem via `persist`). `statsLastGoalEdit` restringe a 1 alteração/dia em `App.handleDailyGoalChange`. Streak (`handleRateWithStreak`): se `lastDate` não é hoje nem ontem → `count = 0`; quando `todayCount >= dailyGoal` e `lastDate !== hoje` → `count = (lastDate === ontem ? count+1 : 1)` e `lastDate = hoje`.
`statsActivityByDay[today]` incrementa a cada avaliação e decrementa no desfazer (`Math.max(0, …)`).
Reset (2 confirmações) grava `statsResetAt` e libera nova edição da meta.

### 8.4 Rate limit (`evaluateRateLimit`) — `generate`, `auth/login` e `activate`
- Modo: `RATE_LIMIT_MODE` (**`enforce` por padrão** no código e em `wrangler.toml`; somente `"monitor"` desativa bloqueio duro em `generate`). **`login` e `activate` bloqueiam sempre que `exceeded` for verdadeiro**.
- Janela: `RATE_LIMIT_*_WINDOW_SECONDS` (padrão 60); `windowStart = floor(nowMs/(janela*1000))*(janela*1000)` (epoch **ms**).
- Limites de usuário em `generate`: `free 20 / paid 80 / test 120 / dev 300`; IP: `RATE_LIMIT_GENERATE_IP_LIMIT` (padrão 200).
- `login`: IP 10/60 s (`RATE_LIMIT_LOGIN_IP_LIMIT`). `activate`: usuário 10/60 s; IP 30/60 s (`RATE_LIMIT_ACTIVATE_IP_LIMIT`).
- Incremento atômico `INSERT … ON CONFLICT DO UPDATE RETURNING request_count`. Headers `X-RateLimit-*` + `Retry-After` em 429.
- IP confiável: `CF-Connecting-IP` → `X-Real-IP` → `unknown` (`X-Forwarded-For` ignorado).
- **Ordem em `generate`:** auth → entitlements → rate limit → pré-reserva de cota → parse/validação.

### 8.5 Entitlements e feature flags
- `ENTITLEMENTS_BY_PLAN` (`functions/_lib/entitlements.js`): `can_access_generate` (todos `true`), `can_access_beta` (`test`,`dev`), `can_access_priority_models` (`paid`,`test`,`dev`), `can_manage_flags` (`dev`), `generate_daily_limit` (= `PLAN_LIMITS`).
- `resolveUserEntitlements` é fonte única aplicada em `/api/activate`, `/api/generate`, `/api/flags` e `/api/entitlements` (considera `expires_at` / fallback 365d e overrides em `user_entitlement_overrides`).
- `GET/POST /api/flags` consome a base de `ENTITLEMENTS_BY_PLAN` para o plano resolvido e aplica `user_feature_flags`.
- Front: `canAccessBeta = featureFlags.can_access_beta` (se booleano) senão `keyType === 'dev' || 'test'`; usado no selo Beta e em `GET /api/metrics/summary`.

### 8.6 Geração por IA e streaming
- Entrada validada antes da IA: `payload` string não vazia ≤ 12.000 chars; `subject` string ≤ 120 chars; `subcats` array de strings (≤ 20 itens, 80 chars cada); `studyMode` opcional em `padrao | lei_seca | jurisprudencia | caderno_erros | cebraspe`.
- Prompt `PROMPT_GERAL` multidisciplinar (Direito, Jurisprudência STF/STJ como fonte primária, Português, Exatas/RLM, TI, Contabilidade, Administração, Economia) + diretrizes de `STUDY_MODE_INSTRUCTIONS[studyMode]` e `max_tokens: 4096`.
- User prompt: `ORIGEM DO CONTEÚDO`, `MODO DE ESTUDO`, `MATÉRIA`, `SUBCATEGORIAS`, `CONTEÚDO`.
- OpenRouter envia `provider: { data_collection: "deny" }`; fallback gratuito `tencent/hy3:free` é permitido **apenas quando `keyType === "free"`**.
- Parser & normalização: aliases (`frente|pergunta|front`, `verso_resposta|verso|resposta|back`, `verso_fundamentacao|fundamentacao|base_legal|fonte`, `tipo|type|cardType`), normaliza `tipo` (`basic|cloze|certo_errado`), deduplica por assinatura de frente/verso e propaga `tipo` também no SSE.
- Métricas (`recordAiRequestMetric`): gravadas em **SSE e não-stream** com `providerFinal`, `model`, `promptTokens` e `completionTokens` reais.

### 8.7 Privacidade / consentimento
Analytics do servidor grava apenas com cookie `analytics_consent=granted`. Eventos: `activation_success`, `first_session` (once), `card_generation`, `card_generation_stream`, `paid_conversion` (once). Funil SQL em `docs/analytics-funnel.md`. Termos/privacidade atualizados em `public/termos.html` / `public/privacidade.html` (descrevem OpenRouter com `data_collection: "deny"`, DeepSeek, `tencent/hy3:free` restrito ao plano gratuito, dados técnicos e cookies/analytics).

### 8.8 Renderização matemática (KaTeX) e Cloze / Destaque
`$$display$$` e `$inline$` (regex impede captura de preços como `"R$ 100 a R$ 500"`) processados antes do escape HTML, renderizados com `katex.renderToString({throwOnError:false})` em `.katex-inline-wrapper` / `.katex-display-wrapper`. Suporta `==destaque==` e `<mark>` como `<mark class="fc-mark">`, além de Cloze `{{c1::resposta::dica}}` (`.fc-cloze-blank` / `.fc-cloze-reveal` em `src/design-system.css`).

### 8.9 Diretrizes móveis
- Alvos de toque ≥ 44×44 px, barra inferior `NavTabs` (`zIndex: 850`), `ModalBase` em `zIndex: 1100` (acima de `FocusMode` `1000` e `NavTabs`), `consentBanner` e barra de ações em massa elevados no mobile com `env(safe-area-inset-bottom)`.
- Tipografia fluida com `clamp()`, `maxWidth: 1480px`, paginação de 40 cards e esqueleto animado.

---

## 9. Integrações externas

- **Google OAuth** — `@react-oauth/google` (`flow:'implicit'`); validação via `https://www.googleapis.com/oauth2/v3/tokeninfo` + `https://www.googleapis.com/oauth2/v3/userinfo` (e-mail coincidente, `email_verified` verdadeiro e `aud`/`azp` quando `GOOGLE_CLIENT_ID`/`VITE_GOOGLE_CLIENT_ID` configurado).
- **OpenRouter** — `https://openrouter.ai/api/v1/chat/completions`, modelos `deepseek/deepseek-v4-flash` (primário) e `tencent/hy3:free` (fallback 2 exclusivo para `free`), com `provider: { data_collection: "deny" }`, `max_tokens: 4096`, timeout 25 s.
- **DeepSeek** — `https://api.deepseek.com/chat/completions`, modelo `deepseek-chat` (fallback 1), `max_tokens: 4096`, timeout 25 s.
- **Sentry** — opcional (`SENTRY_DSN`); envelope manual via `waitUntil`.
- **Analytics** próprio em D1; **Notification API**, **Web Speech API** e **Vibration API** no navegador.

---

## 10. Variáveis de ambiente (nomes apenas)

| Variável | Obrigatória? | Efeito |
|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Sim (build/front) | `clientId` do `GoogleOAuthProvider` e fallback de validação de `aud`/`azp` no backend |
| `GOOGLE_CLIENT_ID` | Opcional (servidor) | Client ID OAuth esperado em `validateGoogleToken` (`aud`/`azp`, fallback para `VITE_GOOGLE_CLIENT_ID`) |
| `VITE_DEV_ACCESS_KEY` | Opcional (DEV) | Chave aceita pelo mock de login (`mockAuth.js`) |
| `JWT_SECRET` | **Sim** (servidor) | Assina/verifica JWT; ausente ⇒ login 500 e rotas autenticadas 401 |
| `DEV_ACCESS_KEY` | Para acesso dev | Chave de login dev em `POST /api/auth/login` |
| `DB` (binding D1) | **Sim** | Banco D1 |
| `OPENROUTER_API_KEY` | Recomendada | Primário e fallback 2 (`free`) |
| `DEEPSEEK_API_KEY` | Recomendada | Fallback 1 |
| `FEATURE_FLAGS_ADMIN_SECRET` | Para admin de flags | `POST /api/flags` + fallback `GET /api/metrics/ai`/`export` |
| `ENTITLEMENTS_ADMIN_SECRET` | Para admin de entitlements | `POST /api/entitlements` |
| `AI_METRICS_ADMIN_SECRET` | Opcional | `GET /api/metrics/ai` e `/export` |
| `HOUSEKEEPING_ADMIN_SECRET` | Opcional | `POST /api/admin/housekeeping` (precedência 1) |
| `ADMIN_SECRET` | Opcional | Housekeeping (precedência 2) |
| `ENTITLEMENTS_SHADOW_MODE` | Opcional | `"0"` desliga `shadowMode` |
| `RATE_LIMIT_MODE` | Opcional | `enforce` (**padrão** no código e `wrangler.toml`) ou `monitor` |
| `RATE_LIMIT_*_WINDOW_SECONDS` / `*_IP_LIMIT` | Opcional | Janela e limites por IP de `generate` (60/200), `login` (60/10), `activate` (60/30) |
| `SENTRY_DSN` | Opcional | Habilita envio de erros |
| `ENVIRONMENT` | Opcional | `[vars]` do `wrangler.toml` (`"production"`) |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY` | **Não usadas** | Listadas em `.env.example`, sem uso no código |

Segredos locais ficam em `.env`/`.dev.vars` (ignorados pelo git). Nunca documentar valores.

---

## 11. Build, execução local, deploy e scripts

- `npm run dev` (Vite; em DEV `setupMockAuth()` intercepta `/api/auth/*`, `/api/sync`, `/api/activate`, `/api/generate`, `/api/account`, `/api/admin/users`, `/api/admin/housekeeping`).
- `npm run build` → `dist/` (`assets/[hash].js`, chunks `vendor-react`, `vendor-auth`, `vendor-misc`; `chunkSizeWarningLimit: 500`).
- `npm run lint` (`eslint .`), `npm test` (`vitest run` — **5 arquivos / 86 testes**), `npm run preview`.
- Functions rodam no Cloudflare Pages; migrations em `migrations/0001_initial_schema.sql`, `0002_security_hardening.sql` e `0003_relational_structure.sql` (pendente de aplicação no D1 remoto); configuração real em `wrangler.toml`.
- Deploy: `npm run build`, `npx wrangler d1 migrations apply cards_db --remote` (necessário para aplicar a `0003_relational_structure.sql`) e `npx wrangler pages deploy dist --project-name estudeflashcards --branch main`.
- Produção: `https://estudeflashcards.pages.dev` (último deploy registrado de 2026-11-08 `b0dd1650`, pré-Wave 1).
- `node scripts/generate_keys.mjs`, `node scripts/generate_icons.mjs`, `scripts/metrics-queries.sql`, `node .agents/scripts/docs-sync.mjs --check|--mark`.

---

## 12. Descobertas e pontos de atenção

**Segurança**
1. *(Resolvido)* Chave dev fixa removida do código e migrada para `DEV_ACCESS_KEY`; comparação em tempo constante (`timingSafeEqual`); `mockAuth.js` desacoplado de segredos reais.
2. *(Resolvido)* O JWT não é devolvido no corpo do login e o frontend não lê/grava token algum; sessão via cookie `HttpOnly` com `jti` e revogação em `revoked_tokens`.
3. *(Resolvido)* `POST /api/auth/logout` limpa o cookie (`Max-Age=0`) e revoga o token no servidor.
4. *(Resolvido 2026-11-17)* `validateGoogleToken` (`functions/api/auth/login.js`) agora consulta em paralelo `tokeninfo` e `userinfo`, exige `email_verified` estritamente verdadeiro em ambos e valida `aud`/`azp` contra `GOOGLE_CLIENT_ID || VITE_GOOGLE_CLIENT_ID` quando configurado; erros continuam neutros sem vazar detalhes.
5. *(Resolvido)* `POST /api/flags`/`entitlements` exigem usuário com chave `dev` + segredo administrativo (`timingSafeEqual`). `GET /api/metrics/ai`/`export` exigem segredo administrativo (`timingSafeEqual`).
6. *(Resolvido 2026-11-17)* `GET /api/metrics/summary` agora restringe acesso a `dev`/`test`; `POST /api/metrics/reset` exige usuário `dev`; `GET /api/metrics/estimate` tem cache de 60 s, query com `LIMIT 200` e retorna apenas percentis (`p50Ms`/`p90Ms`/`avgMs`) sem contagens globais. `ai-metrics.js`, `metrics/export.js` e `metrics/reset.js` agora comparam `created_at` com `cutoffIso` ISO e sanitizam `windowHours` (`sanitizeWindowHours`).
7. *(Resolvido)* Chaves `deleted`/`expired` não podem ser reativadas (410) e são apresentadas como `free` no `GET /api/activate`.
8. *(Parcialmente resolvido 2026-11-17)* `isTokenRevoked` (`jwt-utils.js`) agora **falha fechado (`true`)** em erros inesperados de D1 (mantendo tolerância explícita apenas para `no such table`); `GET /api/auth/me` agora limpa o cookie órfão quando retorna `404`; `validateGoogleToken` exige `email_verified` estritamente verdadeiro. `POST /api/auth/logout` ainda retorna `200` mesmo se `revokeJWT` falhar (logando erro) para não bloquear a saída do usuário.
9. *(Resolvido 2026-11-17)* Bloco `"Acesso dev"` no `LoginScreen.jsx` foi novamente ocultado para visitantes comuns (exibido somente quando `import.meta.env.DEV`, `?dev=1` na URL ou após 5 cliques em `©`), sem menções nas mensagens de erro do Google OAuth.
10. A CSP de `public/_headers` permite Google OAuth/GSI e fontes, mas usa `style-src 'unsafe-inline'` (necessário para estilos inline do React). Validar em produção após deploy.
11. `POST /api/admin/housekeeping` aceita `Authorization: Bearer <segredo>` além de `x-admin-secret` por compatibilidade; o mesmo header pode transportar JWT de usuário em outras rotas, então os dois fluxos não devem ser confundidos.

**Consistência / pontos em aberto**
12. *(Resolvido 2026-11-17)* `resolveUserEntitlements` agora é a fonte única aplicada em `activate.js` e `generate.js` (honrando `user_entitlement_overrides`, `PLAN_LIMITS` e `expires_at`).
13. *(Resolvido 2026-11-17)* Arquitetura de sincronização migrada para **IndexedDB (`localDb.js`) + outbox delta sequencial (`usePersist.js`) + D1 relacional v2 (`cards`, `review_logs`, `user_settings` em `sync.js`)**. Corrigidos: atualização de `_updatedAt` e cursor `sync_cursor`, trava `initialSyncDone === true` antes de enviar POSTs, `updatedAt` em todas as mutações (`useCards`/`useGeneration`), tombstones (`deletedCardIds`/`deleted_at`), exclusão mútua `cards`/`archived`, `mergeRevisoes` por `id`, preservação de revisões no mesmo dia, remoção do piso artificial `20` em `dailyGoal` e respeito a `statsResetAt`.
14. *(Resolvido 2026-11-17)* JWT ampliado para **7 dias** (`604800 s`) com `SameSite=Lax` e **sliding refresh** automático em `GET /api/auth/me` quando faltarem menos de 5 dias.
15. *(Resolvido 2026-11-17)* `rate_limit_counters` ganhou índice `idx_rate_limit_window_start` (`0003`); limpeza extraída para `housekeeping-runner.js` e executada oportunisticamente em background no máximo 1×/12h por isolate no login e sync (continua sem Cron Trigger externo no `wrangler.toml`).
16. *(Resolvido)* `srsConfig` foi alinhado aos novos defaults (`{fail:1,hard:1,good:2,easy:4}`, `secondIntervals`, `masteredMinInterval: 14`, `masteredMinEase: 2.0`, `leechThreshold: 6`) e conectado diretamente ao motor em `appCore.js`.
17. *(Resolvido 2026-11-17)* Meta diária unificada na faixa `1–300` entre `App` e `ContaModal`, ambos chamando `persist`. Os botões `+/-` em `StatsRetentionKpis` continuam usando `App.handleDailyGoalChange` (limite de 1 alteração/dia via `statsLastGoalEdit`).
18. *(Resolvido na migration 0003)* `migrations/0003_relational_structure.sql` recria `idx_analytics_once_key` como `UNIQUE` e adiciona `idx_rate_limit_window_start`. **Atenção:** aplicar `wrangler d1 migrations apply cards_db --remote` antes do deploy para ativar as tabelas/índices da `0003` em produção.
19. *(Resolvido)* `.agents/hooks.json` aponta para `.agents/scripts/docs-sync.mjs` e monitora `src/`, `functions/`, `public/`, `scripts/`, `migrations/`, `tests/`.
20. `src/api/client.js` duplica a lógica de retry/timeout de `usePersist`/`useCloudSync` e é usado apenas por `ActivationScreen`/`ContaModal`; o caminho principal de fetch não passa por ele.
21. `mockAuth.js` mantém comportamento DEV que autentica `DEV_USER` sem expiração de cookie quando `user_profile` está vazio.
22. *(Resolvido 2026-11-17)* `useEffect` de notificações (`App.jsx`) agora depende de `[user, dataRef]`, lê `dataRef.current.cards`, usa `isDue` local, não pede permissão no mount e só notifica quando `document.visibilityState === "hidden"`; `ContaModal.jsx` referencia `/icons/icon-192.png`.
23. *(Resolvido 2026-11-17)* `App.jsx` agora limpa `genExpiresAt` e `activatedKey` no estado e `localStorage` quando vêm nulos; exclusão definitiva de conta (`DELETE /api/account`) implementada com limpeza completa de dados. A chave completa continua não sendo persistida em disco após reload (segurança).
24. *(Resolvido 2026-11-17)* `generate.js` agora envia `provider: { data_collection: "deny" }` ao OpenRouter, `max_tokens: 4096`, restringe `tencent/hy3:free` exclusivamente a `keyType === "free"`, grava `recordAiRequestMetric` tanto no SSE quanto no JSON com `providerFinal`, `model`, `promptTokens` e `completionTokens` reais; `useGeneration.js` só incrementa `genUsedToday` após confirmar cards válidos no JSON. A ordem no servidor continua avaliando rate limit → pré-reserva atômica de cota → validação de body (com estorno em 400/erro).
25. *(Resolvido 2026-11-17)* `activate.js` retorna `limit: null` para `dev` via `resolveUserEntitlements`, `hasKey: false` para `free`, vincula chaves atomicamente (`WHERE used_by IS NULL OR used_by = ''` + `meta.changes`), e `ActivationScreen.onSkip` grava `activation_skipped=1`.
26. *(Resolvido 2026-11-17)* `safeHtml` corrigido para não capturar preços (`R$ ...`) como KaTeX e suporta `==destaque==`/`<mark>` e Cloze; `calculateSrsSchedule` rejeita `qualityKey` inválida sem corromper histórico; `cardImportExport.js` suporta diretivas Anki, HTML→Markdown, `citation` multi-linha no export Anki, TSV sem `inQuotes`, desneutralização CSV e limites 10 MB / 15.000 cards.
27. *(Resolvido na maior parte em 2026-11-17)* Corrigidos `StatsRetentionKpis` (`retentionRate` na escala `0–100`), `StatsView` (botão `"Zerar estatísticas"` + badge leeches), `StatsHeatmap` (140 dias + toque mobile), `StatsWeeklySchedule` (`isDue` + cores), `CardFormModal` (`citation`, `cardType`, `[...]`, `==`), `CardsTab` (busca, `studyMode`, reset de `filterTag`, barra massa elevada), `StudyTab` (empty state), `FlashCard`/`FocusMode` (sem botões aninhados), `ModalBase` (`zIndex: 1100` acima de `FocusMode` `1000` e `NavTabs` `850`), CSS tokens, `public/sw.js` (`efc-v5`) e `public/privacidade.html`/`termos.html`. **Pontos residuais abertos:**
    - `StudyTab.jsx`: mantém `studyPerf` no `SmartFilter` (com badge visual), porém `iniciar()` e as contagens `studyDue`/`flaggedCnt`/`studyPool` ainda não filtram por desempenho;
    - `StatsRetentionKpis.jsx:65`: o tooltip de "Dominados" exibe `"≥ 3× Fácil"`, enquanto `isMastered` exige `repetitions >= 3 && interval >= 14 && easeFactor >= 2.0`;
    - `ArchiveModal.jsx:11`: usa `zIndex: 500`, ficando abaixo da barra inferior `NavTabs` no mobile (`zIndex: 850`).

**Divergências em documentos antigos (o código vence)**
- `README-DEV.md`: cita billing/Stripe (`functions/_lib/billing.js`, `api/billing/*`, variáveis `STRIPE_*`/`BILLING_*`) — **removido**; cita scripts `npm run test:flags|billing|entitlements|ratelimit|metrics` e `scripts/*-smoke.mjs` — **inexistentes**; diz que a IA prioriza Groq/Mistral — o código usa OpenRouter → DeepSeek → OpenRouter HY3 (somente `free`).
- `docs/file-index.md`: desatualizado (usar este documento). `docs/analytics-funnel.md` continua válido como consulta SQL do funil.
- `.env.example`: mantém `GEMINI/GROQ/MISTRAL_API_KEY` sem uso e não lista `GOOGLE_CLIENT_ID` (opcional) nem `VITE_DEV_ACCESS_KEY`.
- *(Resolvido 2026-11-17)* `functions/api/v1/openapi.js` agora documenta todos os 17 endpoints ativos (incluindo `auth/me`, `auth/logout`, `account`, `admin/users`, `admin/housekeeping`, `metrics/reset`, `metrics/export`).
- `models.json` e `prompt_temp.txt` são artefatos locais (ignorados pelo git), não fazem parte do runtime.

---

## 13. Histórico de mudanças

| Data | Mudança | Arquivos |
|---|---|---|
| 2026-11-17 | Correção de produção: `public/sw.js` (`efc-v5`) agora ignora requisições cross-origin (`url.origin !== self.location.origin`), evitando bloqueio CSP `connect-src` no Google Fonts; `src/LoginScreen.jsx` encapsula `useGoogleLogin` em `GoogleOAuthBridge` montado apenas quando `VITE_GOOGLE_CLIENT_ID` é válido, evitando crash `Uncaught _.xd` do GSI quando o build não recebe a variável. | `public/sw.js`, `src/LoginScreen.jsx`, `docs/SISTEMA.md` |
| 2026-11-17 | Reestruturação completa (Wave 1 + correção `ModalBase` na Wave 2): migração para armazenamento local offline-first em IndexedDB + outbox delta (`localDb.js`, `usePersist.js`, `useCloudSync.js`, `syncMerge.js`) e schema relacional D1 v2 (`migrations/0003_relational_structure.sql`, `functions/api/sync.js`); sessão JWT 7d com sliding refresh (`jwt-utils.js`, `me.js`), validação Google `tokeninfo + userinfo` com `aud`/`azp` (`login.js`) e exclusão LGPD (`account.js`); entitlement único + validade `expires_at` + vínculo atômico (`entitlements.js`, `activate.js`) e painel admin dev (`admin/users.js`, `AdminModal.jsx`, `housekeeping-runner.js`); IA multidisciplinar com 5 `studyMode`s, `data_collection: "deny"`, HY3 restrito a `free`, `max_tokens: 4096` e métricas completas no SSE/JSON (`generate.js`, `ai-metrics.js`, `metrics/*`); SM-2 evoluído, Cloze, Certo/Errado, Leech, `STARTER_DECK`, import/export Anki 10 MB/15k (`appCore.js`, `srsConfig.js`, `cardImportExport.js`, `useCards.js`, `useStudy.js`, `useStats.js`); novos fluxos e correções de UI/UX/PWA/LGPD (`App.jsx`, `LoginScreen.jsx`, `Header.jsx`, `CardsTab.jsx`, `StudyTab.jsx`, `CardFormModal.jsx`, `FlashCard.jsx`, `FocusMode.jsx`, `ModalBase.jsx`, `ContaModal.jsx`, `Stats*`, `design-system.css`, `index.css`, `sw.js`, `privacidade.html`, `termos.html`, `openapi.js`, `wrangler.toml`, `tests/*.test.js` com 86 testes). | `migrations/0003_relational_structure.sql`, `src/**`, `functions/**`, `public/**`, `tests/**`, `wrangler.toml`, `wrangler.toml.example`, `docs/SISTEMA.md` |
| 2026-11-17 | Auditoria técnica completa do código (sem alterações de código-fonte): registrados na §12 novos bugs/comportamentos reais verificados — cota `dev` (`null ?? 1`) em `/api/activate`, ausência de métricas no SSE e atribuição de fallback no `generate.js`, vazamento/sem `LIMIT` em `metrics/estimate`, comparação ISO `T` vs `datetime('now')` e `NaN` em `reset.js`, `resolveUserEntitlements` não aplicado em `generate`/`activate`, `idx_analytics_once_key` não-único quebrando `trackEventOnce`, falha de atualização de `_updatedAt` no `usePersist.js` e bugs de merge/resets em `sync.js`/`syncMerge.js`/`useCards.js`, falhas no `safeHtml` (`R$`) e import/export Anki, bugs de UI/Stats (`StatsRetentionKpis` `retentionRate * 100`, `onResetStats` não renderizado, heatmap 140d vs 90d, `App.jsx` notificações `[user, cards]` + UTC, `CardFormModal` sem `citation` e `<mark>` escapado, sobreposição da barra em massa/`consentBanner`, tokens CSS ausentes, `sw.js` e `privacidade.html` desatualizados). | `docs/SISTEMA.md` |
| 2026-11-08 | Correção do login Google em produção: build estava com `VITE_GOOGLE_CLIENT_ID` fictício (`invalid_client`); documentado o requisito de client ID real + origem autorizada. Bloco "Acesso dev" passou a ser exibido em qualquer ambiente (antes só em DEV) e o login Google agora falha com mensagem amigável, sem popup quando a credencial é inválida. | `src/LoginScreen.jsx`, `.env` (não versionado), `docs/SISTEMA.md` |
| 2026-11-08 | Correções de segurança e usabilidade: login Google validado com feedback genérico (erro 401 neutro, sem vazar upstream); acesso dev por chave mantido e documentado; `me.js` e `generate.js` com mensagens de erro genéricas no cliente; registro de erro detalhado no log. | `functions/api/auth/login.js`, `functions/api/auth/me.js`, `functions/api/generate.js`, `docs/SISTEMA.md` |
| 2026-11-07 | Deploy de produção no Cloudflare Pages (`https://estudeflashcards.pages.dev`, branch `main`, source `480dfd2`) com assets, `_headers` e bundle de Functions; migrations `0001`/`0002` aplicadas no D1 remoto `cards_db` (tabela `revoked_tokens` confirmada). `wrangler.toml` real versionado e template alinhado ao banco real. | `wrangler.toml`, `wrangler.toml.example`, `docs/SISTEMA.md` |
| 2026-11-07 | Hardening de segurança: JWT com `jti`/revogação (`revoked_tokens`), login sem token no corpo e cookie-only no frontend; rate limit duro em login/ativação e limites para `dev` (sem bypass); comparação de segredos em tempo constante; escrita admin exigindo usuário `dev` + segredo; rejeição de chaves `deleted`/`expired`; validação de entrada da geração; housekeeping sem `DEV_ACCESS_KEY` e com purge em ms + tokens revogados; neutralização de CSV injection e limites de importação; CSP/headers, registro de SW externo e ícones PWA PNG; migrations 0002; testes de segurança (45 no total); hook docs-sync corrigido. | `functions/_lib/security.js`, `functions/api/auth/jwt-utils.js`, `functions/api/auth/login.js`, `functions/api/auth/logout.js`, `functions/api/activate.js`, `functions/api/generate.js`, `functions/api/admin/housekeeping.js`, `functions/api/flags.js`, `functions/api/entitlements.js`, `functions/api/metrics/ai.js`, `functions/api/metrics/export.js`, `functions/api/v1/openapi.js`, `functions/_lib/rate-limit.js`, `src/store/useAppStore.js`, `src/hooks/usePersist.js`, `src/hooks/useCloudSync.js`, `src/hooks/useGeneration.js`, `src/App.jsx`, `src/LoginScreen.jsx`, `src/main.jsx`, `src/mockAuth.js`, `src/components/account/ContaModal.jsx`, `src/utils/cardImportExport.js`, `public/_headers`, `public/register-sw.js`, `public/manifest.json`, `public/icons/*`, `index.html`, `scripts/generate_icons.mjs`, `scripts/generate_keys.mjs`, `migrations/0002_security_hardening.sql`, `.env.example`, `.agents/hooks.json`, `.agents/scripts/docs-sync.mjs`, `tests/security.test.js`, `tests/cardImportExport.test.js`, `docs/SISTEMA.md` |
| 2026-11-02 | Refinamento Visual StageShow Craft: anéis perimétricos de contorno (`0 0 0 1px`), sombras multicamadas em light/dark/amoled; transições táteis spring (`.btn-press`); StudyTab com Bento Deck e controles segmentados de quantidade; FocusMode com spotlight central e cards de avaliação translúcidos; Header e NavTabs com efeito vidro fosco e feedback tátil. | `src/design-system.css`, `src/index.css`, `src/utils/appCore.js`, `src/components/tabs/StudyTab.jsx`, `src/components/study/FocusMode.jsx`, `src/components/FlashCard.jsx`, `src/components/layout/Header.jsx`, `src/components/layout/NavTabs.jsx`, `docs/SISTEMA.md` |
| 2026-10-24 | Auditoria completa do documento contra o código: versões exatas da stack; árvore corrigida (`.agents/scripts/docs-sync.mjs`, `dist`, `models.json`, `prompt_temp.txt`); fluxo de geração com ordem exata (rate limit → cota → validação) e timeout real de 25 s; tabela de endpoints com payloads/erros reais (`/api/sync` com merge por `_updatedAt` e `updatedAt` na resposta, `/api/auth/logout` com `message`, housekeeping com `HOUSEKEEPING_ADMIN_SECRET`/`ADMIN_SECRET`); DDL completo das 9 tabelas com colunas/índices e divergência entre migration e runtime; mecânica exata do SM-2 e do rate limit (janela em ms, headers, `>` limite); store/hooks/componentes com props e atalhos (`z`, `f`, timer 30/60 s); novas descobertas (§12 itens 7, 19–25: chaves `deleted` reativáveis, `srsConfig` morto, meta diária divergente, índices duplicados, hook `docs-sync` quebrado, `mockAuth` sem expiração). | `docs/SISTEMA.md` |
| 2026-10-24 | Correção de bug em Estatísticas (byKey/fail) + Pacote 2.0: TTS, vibração háptica, gestos touch, modo simulado, barra de formatação/tags, filtro por tags, meta diária no Header, pacote de baralho por disciplina, união de tags no syncMerge, suite com 31 testes. | `src/utils/haptics.js`, `src/utils/speech.js`, `src/components/study/FocusMode.jsx`, `src/components/FlashCard.jsx`, `src/components/CardFormModal.jsx`, `src/components/tabs/CardsTab.jsx`, `src/components/layout/Header.jsx`, `src/components/account/ContaModal.jsx`, `src/components/stats/StatsView.jsx`, `src/hooks/useStats.js`, `src/utils/cardImportExport.js`, `src/utils/syncMerge.js`, `src/App.jsx`, `tests/stats.test.js`, `tests/cardImportExport.test.js`, `docs/SISTEMA.md` |
| 2026-10-24 | Ações em massa, importação/exportação CSV e Anki, atualização PWA, migrations D1 e testes com Vitest. | `src/components/tabs/CardsTab.jsx`, `src/components/FlashCard.jsx`, `src/hooks/useCards.js`, `src/utils/cardImportExport.js`, `src/components/account/ContaModal.jsx`, `src/hooks/usePwaUpdate.js`, `src/components/ui/PwaUpdateToast.jsx`, `public/sw.js`, `src/App.jsx`, `migrations/0001_initial_schema.sql`, `wrangler.toml.example`, `package.json`, `tests/*.test.js`, `docs/planejamento-melhorias.md` |
| 2026-10-24 | Logout com cookie HttpOnly, renovação de chave expirada, timeout de 25 s por provedor, desfazer avaliação (`Z`/`revertCard`), status de sincronização no Header. | `functions/api/auth/logout.js`, `functions/api/activate.js`, `functions/api/generate.js`, `src/hooks/useGeneration.js`, `src/hooks/usePersist.js`, `src/hooks/useCards.js`, `src/store/useAppStore.js`, `src/components/study/FocusMode.jsx`, `src/components/layout/Header.jsx`, `src/components/Icons.jsx`, `src/App.jsx`, `src/index.css` |
| 2026-10-24 | Remoção da chave dev fixa → `DEV_ACCESS_KEY`; ajuste do `mockAuth.js`. | `functions/api/auth/login.js`, `src/mockAuth.js`, `.env.example` |
| 2026-10-24 | SRS progressivo (SM-2 com `easeFactor`); rótulos "A Revisar"/"Pendentes". | `src/utils/appCore.js`, `src/components/tabs/StudyTab.jsx`, `src/components/stats/StatsView.jsx`, `eslint.config.js` |
| 2026-10-24 | Criação da primeira versão do documento. | `docs/SISTEMA.md` |
