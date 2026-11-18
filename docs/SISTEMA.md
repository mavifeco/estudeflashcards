# EstudeFlashcards — Documentação do Sistema

> Documento-mestre e vivo. Reflete o **código real** (o código vence qualquer README antigo).
> Mantido conforme `.agents/skills/documentador-sistema/SKILL.md`. Nunca registrar segredos aqui.

**Última atualização:** 2026-11-17

---

## 1. Visão geral e objetivo do produto

**EstudeFlashcards** é um SPA (PWA) de estudo com **flashcards e repetição espaçada (SRS)**, voltado a concurseiros (conteúdo jurídico, mas o prompt também aceita contabilidade/economia). O usuário cola material de estudo (lei seca, questão comentada, doutrina…) e uma IA gera cards atômicos (`frente`, `verso_resposta`, `verso_fundamentacao`). O usuário também pode criar/editar cards manualmente, estudar em "modo foco", acompanhar estatísticas (heatmap, streak, meta diária, retenção) e agendar revisões.

Modelo de acesso (por **chave de ativação**, sem billing — o Stripe foi removido):

| Plano | Origem | Gerações IA/dia | Rate limit (req/60 s) | Observações |
|---|---|---|---|---|
| `free` | sem chave (ou chave `paid`/`test` expirada) | 3 | 20 | padrão |
| `paid` | chave `paid` | 30 | 80 | validade 365 dias após ativação |
| `test` | chave `test` | 50 | 120 | validade 365 dias; acesso beta |
| `dev` | chave `dev` | ilimitado (`null`) | 300 | beta + painel de logs + funções administrativas (exigem segredo adicional) |

Criação manual de cards é ilimitada em todos os planos (texto em `ActivationScreen.jsx`).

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

- **Frontend:** React 19 + Vite 8, Zustand 5, mobile-first (tap targets ≥ 44 px, `env(safe-area-inset-bottom)`, gestos touch), design system com princípios StageShow (anéis perimétricos de contorno `0 0 0 1px`, elevação em camadas, superfícies escalonadas para dark/AMOLED, transições spring táteis `.btn-press`, bento decks responsivos e controles segmentados), estilos em `src/design-system.css` + `src/index.css`, KaTeX com rolagem horizontal inercial. PWA (`public/sw.js`, `public/manifest.json` com ícones PNG 192/512/maskable, `public/register-sw.js`, toast de atualização `PwaUpdateToast`) e headers de segurança/CSP em `public/_headers`.
- **Backend:** **Cloudflare Pages Functions** (roteamento por arquivo em `functions/`), runtime Workers (Web Crypto, `ReadableStream`). SSE para geração de cards em tempo real.
- **Banco:** **Cloudflare D1** (SQLite), binding `env.DB`. DDL versionado em `migrations/0001_initial_schema.sql` + `migrations/0002_security_hardening.sql` (10 tabelas). Vários handlers também criam tabelas em runtime (`CREATE TABLE IF NOT EXISTS`) memoizadas por isolate.
- **IA:** OpenRouter `deepseek/deepseek-v4-flash` (primário) → DeepSeek direto `deepseek-chat` (fallback 1) → OpenRouter `tencent/hy3:free` (fallback 2). `AI_TIMEOUT_MS = 25000` por tentativa (stream e não-stream).
- **Auth:** Google OAuth (`flow: 'implicit'`, access token validado em `https://www.googleapis.com/oauth2/v1/userinfo`) → JWT HS256 próprio (24 h, com `jti` e revogação em `revoked_tokens`) em cookie `HttpOnly`; o frontend não recebe nem armazena o token. `GET /api/auth/me` + `POST /api/auth/logout` (revoga o `jti` no servidor).
- **Observabilidade & Manutenção:** logs JSON por request (`X-Request-Id`), Sentry por envelope HTTP manual (opcional), métricas de IA em D1 e rotina `POST /api/admin/housekeeping`.
- **Hospedagem:** Cloudflare Pages (assets de `dist/` + Functions); configuração real em `wrangler.toml` (projeto `estudeflashcards`, binding D1 `DB` → `cards_db`, `pages_build_output_dir = "dist"`) e template em `wrangler.toml.example`.

```
Browser (React SPA) ──fetch /api/*──► Pages Functions ──► D1 (DB)
        │  localStorage (cache/offline)        │──► OpenRouter / DeepSeek (SSE Streaming)
        └─ Google OAuth (implicit)             └──► Google userinfo, Sentry
```

---

## 3. Estrutura de pastas e arquivos

```
index.html, vite.config.js, eslint.config.js, package.json, .env.example, wrangler.toml, wrangler.toml.example
AGENTS.md, README.md, README-DEV.md          regras do agente e docs legados (ver §12)
docs/                  SISTEMA.md (documento-mestre vivo), HANDOVER_AGENTE.md (guia para novos agentes),
                       analytics-funnel.md, planejamento-melhorias.md, .sistema-sync.json
models.json, prompt_temp.txt                 scratch local, ignorados pelo git
migrations/        0001_initial_schema.sql (DDL base, 9 tabelas) + 0002_security_hardening.sql (revoked_tokens)
tests/             appCore.test.js, cardImportExport.test.js, security.test.js, stats.test.js, syncMerge.test.js (Vitest, 45 testes)
public/            favicon.svg, icons.svg, manifest.json, sw.js, register-sw.js, _headers, icons/*.png,
                   termos.html, privacidade.html
src/
  main.jsx         entrada; GoogleOAuthProvider (VITE_GOOGLE_CLIENT_ID); KaTeX CSS; limpa legados (user_editais, user_resumos,
                   authToken, activatedKey); setupMockAuth em DEV
  App.jsx          raiz pós-login: /api/auth/me, orquestração de hooks/modais/abas, streak, import, reset de stats, consentimento, notificações
  LoginScreen.jsx  landing + login Google + "Acesso dev" (sempre visível; dispatch lazy)
  mockAuth.js      intercepta fetch em DEV: /api/auth/login, /api/auth/me, /api/auth/logout, /api/generate (JSON e SSE); não devolve token
  api/client.js    apiClient (timeout 30 s, retry 3× backoff 1s/2s/4s) — usado por ActivationScreen/ContaModal
  store/useAppStore.js   Zustand global (auth, plano, tema, navegação, sync, stats, flags/telemetria)
  hooks/           useCards, useCloudSync, useGeneration, usePersist, usePwaUpdate, useStats, useStudy, useWindowWidth
  utils/           appCore.js (SRS SM-2, datas, filas, tema, safeHtml+KaTeX), syncMerge.js, srsConfig.js,
                   analytics.js (consentimento), cardImportExport.js (CSV/Anki/pacote JSON), haptics.js, speech.js
  components/      FlashCard, CardFormModal, ArchivedCard, ModalBase, Icons
    account/       ActivationScreen, ContaModal
    layout/        Header, NavTabs
    tabs/          CardsTab, StudyTab
    stats/         StatsView, StatsRetentionKpis, StatsHeatmap, StatsWeeklySchedule
    study/         FocusMode
    ui/            ArchiveModal, DevLogPanel, SmartFilter, BalancaIcon, PwaUpdateToast
functions/
  _lib/            ai-metrics.js, entitlements.js (PLAN_LIMITS/ENTITLEMENTS_BY_PLAN), rate-limit.js,
                   security.js (timingSafeEqual, verifyAdminSecret, isDevUser, requireDevAdmin)
  api/             activate, analytics, entitlements, flags, generate, observability, sync
    admin/         housekeeping.js
    auth/          login.js, logout.js, me.js, jwt-utils.js
    metrics/       ai, estimate, export, reset, summary
    v1/openapi.js  contrato OpenAPI 3.1 (JSON)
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
2. `POST /api/auth/login {credential, loginMethod:'google'}` → `validateGoogleToken()` chama `oauth2/v1/userinfo`; rejeita token inválido, sem e-mail ou `verified_email === false`.
3. Busca `users` por `google_id = ? OR email = ? LIMIT 1`; se não existe, cria `user-<uuid>` (`crypto.randomUUID()`).
4. Assina JWT (`sub`, `email`, `jti` = UUID aleatório, `iat`, `exp` = +86400 s) e responde **somente** `{user{id,email,name,google_id}}` + `Set-Cookie: auth_token=<jwt>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400`. O token **não** vai no corpo da resposta.
5. `App` guarda apenas `user` em `user_profile` (localStorage) e valida a sessão em `GET /api/auth/me`; em 401 remove `user_profile`. Nenhum token fica acessível ao JavaScript.

### 4.2 Login dev por chave de acesso
`loginMethod:'access_key'` (bloco "Acesso dev" no rodapé do `LoginScreen`, visível em qualquer ambiente): a `credential` é comparada com `context.env.DEV_ACCESS_KEY` usando `timingSafeEqual` (SHA-256 + XOR, sem vazar tempo); exige `keyRow.type === 'dev'` **já vinculada** (`used_by`) e usuário existente. Emite o JWT desse usuário e define o cookie `HttpOnly` (sem token no corpo). O endpoint tem rate limit por IP (10 req/60 s, bloqueio duro).
Erros: 503 sem `DEV_ACCESS_KEY`; 429 rate limit; 401 chave divergente; 404 chave/usuário inexistente; 403 tipo ≠ `dev`; 409 chave dev sem `used_by`.
Em DEV, `setupMockAuth()` intercepta a rota e aceita `import.meta.env.VITE_DEV_ACCESS_KEY` (vazio ⇒ aceita qualquer chave); o mock não devolve token.

### 4.3 Carga inicial (após autenticar) — `useCloudSync.js`
`App` consulta `GET /api/auth/me` (401 ⇒ desloga). Em seguida `useCloudSync` executa, em efeitos separados:
1. `GET /api/sync` → `mergeAppState(local, cloud)` → aplica `cards`, `archived`, `streak`, `dark`, `dailyGoal`, `lastFails`, `statsActivityByDay`, `statsLastGoalEdit`, `revisoes`, `caderno` e regrava `localStorage[flashcards-v1]`.
2. `GET /api/activate` → `keyType`, `genLimit`, `planLimits`, `genUsedToday`, `genExpiresAt` (+ localStorage); abre `ActivationScreen` se `!hasKey` ou `type === 'free'`.
3. `GET /api/flags` → `featureFlags`.
4. `GET /api/metrics/estimate` a cada 60 s → `aiEstimate`.
5. `GET /api/metrics/summary?windowHours=24` a cada 60 s, **somente** se `canAccessBeta` → `aiOpsSummary`.
Falhas de rede são silenciosas (app funciona offline).

### 4.4 Ativação de chave
`ActivationScreen`/`ContaModal` → `POST /api/activate {key}` (normaliza `trim().toUpperCase()`; regex `^[A-Z0-9]{5}(-[A-Z0-9]{5}){5}$`) → vincula `used_by` e `activated_at`. Rate limit por usuário (10/60 s) e por IP (30/60 s), com bloqueio duro. Se a conta já tem chave expirada (> 365 d) ou do tipo `deleted`/`free`, ela é desvinculada (`used_by = NULL, type = 'expired'`) antes da nova associação, evitando 409. Chaves com tipo `deleted`/`expired` são rejeitadas com **410** e não podem ser reativadas. Eventos: `activation_success`; se `paid`, `paid_conversion` (once). O front grava apenas `keyType` e `genExpiresAt` em localStorage; `activatedKey` fica **somente em memória** (usada para exibir os últimos dígitos no `ContaModal`) e é limpa de qualquer resíduo antigo. "Excluir chave" (`DELETE /api/activate`, 2 `confirm`s) é **irreversível**: `type='deleted'`, `used_by`/`activated_at` nulos.

### 4.5 Geração de cards por IA e Streaming SSE
`useGeneration.handleGenerate` → `POST /api/generate {payload, subject, subcats, sourceType:'raw_input', stream:true}` (timeout 90 s no cliente; `credentials:'include'`, sem header `Authorization`).
Ordem exata no servidor: auth → rate limit → **pré-reserva atômica** de cota → parse do body → validação de tipos/tamanho → chamada IA.
1. **Pré-reserva atômica:** `INSERT INTO generation_log (user_id, log_date, count) VALUES (?, ?, 1) ON CONFLICT(user_id, log_date) DO UPDATE SET count = count + 1 WHERE count < ?`; `changes === 0` ⇒ 429 `{error, limitReached, keyType, usedToday, dailyLimit}`.
2. **Streaming:** conecta upstream com `stream:true`, varre tokens e emite `data: {"type":"card","card":{frente,verso_resposta,verso_fundamentacao}}` a cada objeto JSON balanceado; ao final `data: {"type":"done","total":N,"provider":"OpenRouter"|"DeepSeek"|"OpenRouter (HY3)"}` ou `{"type":"error","error":...}`. Headers: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache`, `Connection: keep-alive` + `X-RateLimit-*`.
3. **Resiliência/estorno:** `refundQuota()` (`UPDATE generation_log SET count = MAX(0, count - 1)`) em timeout, erro upstream, JSON inválido, 0 cards válidos, 400 de validação/tamanho e exceções.
4. **Validação de entrada:** `payload` deve ser string não vazia (≤ 12.000 chars), `subject` string (≤ 120 chars, padrão `"Geral"`) e `subcats` array de strings (até 20 itens, 80 chars cada). Corpo inválido ⇒ 400; erros internos ⇒ 500 genérico (sem vazar `err.message`).
5. **Não-stream:** resposta `200` com array `[{frente,verso_resposta,verso_fundamentacao}]`; `[]` explícito também é `200` (cliente mostra "Texto insuficiente").

### 4.6 Estudo / SRS
`StudyTab` (filtros matéria/sub/desempenho, modos `due` ["A Revisar"/badge "Pendentes"], `flagged` ["Sinalizados"], `all`; quantidade 10/20/50/`all`, padrão 20) → `buildQueue` → `setFocusQueue` → `FocusMode`.
- **Teclado:** `Espaço`/`f` vira o card; `z`/`Z` desfaz a última avaliação; `Enter`/`Espaço` nos botões alterna flag e citação.
- **Gestos touch:** swipe para cima vira; swipe esquerda no verso = `fail`; swipe direita no verso = `easy`.
- **TTS:** `speakText` (`src/utils/speech.js`, Web Speech API `pt-BR`) no `FocusMode` e em cada `FlashCard`.
- **Háptico:** `triggerHaptic` (`flip`, `tap`, `success`, `warning`/`hard`, `error`/`fail`, `celebrate`).
- **Modo simulado:** timer 30 s/60 s por card, com virada automática ao esgotar.
- **Desfazer:** `revertCard(cardSnapshot)` restaura o card e decrementa `statsActivityByDay[today]`; ao final `onSessionEnd(failIds)` grava `lastFails` com ids `fail`/`hard`.
- **Agenda manual/SRS:** `StatsWeeklySchedule` grava `revisoes[{id,texto,data,concluida,tipo:'manual'}]`; ao iniciar um dia SRS injeta um sinal `{_srsSession:true, cardIds:[...]}` em `revisoes` — `App.handleRevisoesChange` remove o sinal, persiste a lista limpa e monta `buildQueue` com esses cards.

### 4.7 Persistência e sincronização inteligente
`usePersist.persist(overrides)`: mescla em `dataRef.current`, **debounce 800 ms**, grava `localStorage[flashcards-v1]` e `POST /api/sync` com o estado inteiro (retry 3×, backoff exponencial 1/2/4 s; só em 5xx ou erro de rede; nunca em 401/403). Gerencia `syncStatus` (`synced`, `syncing`, `error`, `offline`), escuta `online`/`offline` e expõe `triggerManualSync` (usado pelo botão do `Header`).
- **Cliente (`syncMerge.js`):** `mergeAppState` = união de cards/archived por id (`mergeSingleCard` escolhe como base o card com `updatedAt`/última `reviewHistory.date`/`createdAt` mais recente, funde `tags` deduplicadas, une `reviewHistory` até 50 itens, mantém `repetitions`/`interval`/`easeFactor`/`nextReview` da base), heatmap por `Math.max` por dia, streak pelo `lastDate` mais recente (empate ⇒ maior `count`), `lastFails`/`revisoes` como união de conjuntos, `dailyGoal` = máximo, `dark` = local‖remote‖`light`, e carimba `_mergedAt`/`_updatedAt`.
- **Servidor (`functions/api/sync.js`):** se o estado salvo tem `_updatedAt` **maior** que o recebido, faz união card a card (base = histórico maior); sempre grava `_updatedAt = agora` e responde `{success:true, updatedAt}`.
- **Pacotes de baralho:** `exportDeckPackage`/`parseDeckPackage` (JSON `{version:"1.0", app:"EstudeFlashcards", name, exportedAt, totalCards, cards[]}`) para compartilhar baralho por disciplina.

### 4.8 Estatísticas
`useStats(cards, materias, subcatMap)` deriva: `dueAll`, `todayReviewed`, `newCards`, `learning` (≥1 revisão e `!isMastered`), `mastered`, `mature`, `mStats` (por matéria: `count`/`mastered`/`mature`/`due`/`errRate`, submatérias + linha "(Geral)"; `errRate` = `null` quando nenhum card foi respondido), `last7`, `last7Detailed` (`{ds,total,counts,byKey,label,isToday}`), `retentionRate` (30 d; `null` se < 5 revisões), `maxDay`.
`StatsView` compõe `StatsRetentionKpis` (Total, A Revisar, Dominados, Maduros, meta, donut), `StatsHeatmap` (90 dias) e `StatsWeeklySchedule`.

### 4.9 Backup e Importação / Exportação
`ContaModal`:
- Backup JSON `{version:"1.9", exportedAt, cards, archived}` → `backup-flashcards-<YYYY-MM-DD>.json`.
- CSV RFC 4180, colunas `Frente,Verso,Fundamentação,Matéria,Submatéria,Tags` (`exportCardsToCsv`) com BOM UTF-8. Campos iniciados por `=`, `+`, `-`, `@`, tab ou CR são prefixados com `'` (`neutralizeCsvFormula`) para impedir CSV injection em planilhas.
- Anki TSV `frente\tverso\tfundamentação\tmatéria\tsubmatéria\ttags`, quebras internas → `<br>` (`exportCardsToAnki`), arquivo `.txt`.
- Pacote de baralho por matéria (`exportDeckPackage`).
- Importação de `.csv`/`.tsv`/`.txt` (autodetecção de delimitador `,`/`;`/`\t`, mapeamento por cabeçalho — `frente|front|pergunta|questao`, `verso|back|resposta`, `fundamentacao|citation|fonte|lei`, `materia|subject|disciplina`, `submateria|subcat|assunto|tema`, `tags|tag|etiquetas|marcadores` — ou ordem posicional 0–5), pacote de baralho JSON e backup JSON; `App.handleImport` faz upsert por `id` (não apaga cards existentes). Limites de importação: **2 MB** por arquivo/texto, **5.000 cards** por operação e **5.000 caracteres** por campo (tags ≤ 50 itens de 80 chars).

### 4.10 Logout
Frontend: `POST /api/auth/logout` (`credentials:'include'`) → servidor revoga o `jti` do JWT em `revoked_tokens` e responde `{success:true, message}` + `Set-Cookie: auth_token=; Max-Age=0`. Cliente remove `user_profile`, `keyType`, `genExpiresAt`, `activation_skipped` e resíduos legados de `authToken`/`activatedKey`; zera no store `user`, `activatedKey`, `genExpiresAt`, `featureFlags`, `showConta`.

### 4.11 Limpeza Automática (*Housekeeping*)
`POST /api/admin/housekeeping` (autorizado por `x-admin-secret`/`Authorization: Bearer` igual a `HOUSEKEEPING_ADMIN_SECRET` ‖ `ADMIN_SECRET`, comparação em tempo constante, **ou** usuário logado com chave `dev`): apaga `rate_limit_counters` com `window_start < Date.now()-86400s` (epoch **ms**), `ai_request_metrics` com mais de 60 dias, `analytics_events` com mais de 90 dias e `revoked_tokens` já expirados (`expires_at < agora` em segundos). Resposta `{success, purged:{rateLimitCounters, aiMetrics, analyticsEvents, revokedTokens}, timestamp}`. `DEV_ACCESS_KEY` **não** é mais aceita como segredo administrativo. Não há agendamento (cron) no repositório.

### 4.12 Consentimento, tema e notificações (dentro de `App.jsx`)
- Banner fixo de privacidade enquanto `analyticsConsent === 'unknown'`; "Aceitar"/"Recusar" gravam localStorage + cookie `analytics_consent` (1 ano, `SameSite=Lax`).
- `toggleDark` cicla `light → dark → amoled`; aplica `document.documentElement[data-theme]` e persiste `dark`.
- Lembrete: se `Notification.permission === 'default'`, pede permissão; a cada 30 min (e 5 s após montar) notifica com `{tag:'study-reminder'}` se há cards devidos.
- `handleResetStats` (2 `confirm`s): zera `reviewHistory`, `interval=0`, `repetitions=0`, `nextReview=null`, `easeFactor=2.5` em todos os cards + `statsActivityByDay={}`, `statsLastGoalEdit=null`, `streak={count:0,lastDate:null}` (não apaga cards).
- Meta diária: `handleDailyGoalChange` limita a **1–300** e só permite **1 alteração por dia** (`statsLastGoalEdit === todayLocal()` bloqueia com `alert`).

---

## 5. Frontend

### 5.1 Store (`src/store/useAppStore.js`, Zustand)
| Grupo | Chaves (estado ← origem) |
|---|---|
| Auth | `user` ← `localStorage.user_profile`, `checkingAuth` (init `true`) — sem token no estado; sessão via cookie `HttpOnly` |
| Plano | `keyType` ← `localStorage.keyType`, `genUsedToday`, `genLimit`, `planLimits`, `genExpiresAt` ← localStorage, `activatedKey` (**somente memória**), `showActivation` |
| Tema | `dark` ← `theme_preference` ou `prefers-color-scheme` (`light`/`dark`/`amoled`) |
| Navegação/modais | `activeTab` (`cards`/`estudar`/`stats`), `showArchive`, `showConta`, `showManualCreate`, `editingCard` |
| Sync | `syncStatus` (`synced`/`syncing`/`error`/`offline`), `lastSyncAt` |
| Stats | `streak {count,lastDate}`, `dailyGoal` (20), `lastFails`, `statsActivityByDay`, `statsLastGoalEdit`, `revisoes` |
| Legado | `caderno` (sem UI; reenviado intacto no sync para não apagar dados antigos) |
| Telemetria/dev | `featureFlags`, `analyticsConsent`, `aiEstimate`, `aiOpsSummary`, `devLogs` |

### 5.2 Hooks
- `useCards(initialCards, initialArchived, persist)` → `{cards, archived, archiveCard, archiveCards, restoreCard, deleteArchived, deleteCards, clearArchive, updateCard, changeMateria, changeMateriaBatch, handleRate, revertCard, setCards, setArchived}`. `archiveCard` grava `archivedAt`; `restoreCard` remove `archivedAt`; `clearArchive` pede `confirm`.
- `useCloudSync({...})`: §4.3; todas as chamadas usam apenas `credentials:'include'`.
- `useStudy(cards, persist)` → `{studyMateria, setStudyMateria, studySub, setStudySub, studyFilter, setStudyFilter, focusQueue, setFocusQueue, studyPool, studyDue, handleSessionEnd}`.
- `useGeneration(cards, setCards, persist, derivedMaterias, derivedSubcatMap, setGenUsedToday, setDevLogs)` → campos de formulário, `loading`, `status {type:'loading'|'ok'|'err', msg|count}`, `streamingCards`, `handleGenerate`. Aceita SSE e JSON; no SSE aceita card se `front.length > 5 && back.length > 3`; no JSON se `front > 10 && back > 5`. Não lê token algum.
- `usePersist(initialData)` → `{persist, dataRef, triggerManualSync}` (debounce 800 ms). Sincroniza somente quando `user && !checkingAuth`, usando cookie.
- `useStats` (§4.8), `useWindowWidth` (breakpoint mobile `< 768 px`), `usePwaUpdate` → `{showReload, updateApp, dismissUpdate}` (observa `reg.waiting`, `updatefound`, `controllerchange` e envia `{type:'SKIP_WAITING'}`).

### 5.3 Utilitários
- `utils/appCore.js`: `SK="flashcards-v1"`, `RATINGS` (`fail`/0, `hard`/2, `good`/4, `easy`/5 + labels/cores), `FILTER_OPTIONS` (`novo`, `pendente`, `fail`, `hard`, `good`, `easy`), `FONT_SIZES`, `CARD_FIXED_H=300`, `HDR_H=46`, `FTR_H=50`, `store` (wrapper de localStorage que lança `QUOTA_EXCEEDED`), datas locais `todayLocal`/`yesterdayLocal`/`addDaysLocal(n)`/`pastDateLocal(n)` (`YYYY-MM-DD`), `isDue`, `mkId`, `isMastered`, `isMature`, `safeHtml`, `calculateSrsSchedule`, `calculateNextReview`, `getNextDays`, `errRate`, `shuffleArray`, `buildQueue`, `mkC`, `focusFontSize`.
- `safeHtml(text, applyBold=true)`: extrai `$$...$$` (display) e `$...$` (inline, exige `[^$\n]+`) para tokens, escapa `& < > " '`, converte `**negrito**`/`*itálico*` e `\n`→`<br/>`, e reinsere KaTeX (`throwOnError:false`) em `.katex-display-wrapper`/`.katex-inline-wrapper` com `overflow-x:auto`.
- `safeHtml` com `applyBold=false` remove os asteriscos (usado em contextos sem markdown).
- `utils/cardImportExport.js`: `neutralizeCsvFormula`, `escapeCsvField`, `exportCardsToCsv`, `exportCardsToAnki`, `exportDeckPackage`, `parseDeckPackage`, `parseCardsFromText` (internos `parseCsvLines`, `detectDelimiter`, `normalizeHeader`), `downloadFile` (BOM `\uFEFF`). Limites: 2 MB, 5.000 cards, 5.000 chars/campo. Cards importados nascem com `repetitions:0, interval:1, easeFactor:2.5, nextReview:today, reviewHistory:[]` e `id = card-<ts>-<rand>`.
- `utils/speech.js`: `cleanTextForSpeech`, `isTtsSupported`, `speakText(text,{lang='pt-BR',rate=1,pitch=1,onStart,onEnd,onError})`, `stopSpeech`, `isSpeaking`, `getCurrentUtterance`; escolhe voz `pt-BR` local quando disponível.
- `utils/haptics.js`: `triggerHaptic(type)` com padrões por tipo; retorna `false` sem suporte.
- `utils/syncMerge.js`: §4.7.
- `utils/srsConfig.js`: store Zustand `useSrsConfig` (`intervals {fail:1,hard:3,good:5,easy:7}`, `masteredThreshold:3`, `matureInterval:21`), `getInterval`, `getMasteredThreshold`, `getMatureInterval`, `initSrsConfig(cfg)`.
- `utils/analytics.js`: `readAnalyticsConsent()` (localStorage → cookie → `unknown`), `persistAnalyticsConsent(value)`.

### 5.4 Componentes e props principais
| Componente | Props relevantes / comportamento |
|---|---|
| `App` | Sem props. Orquestra tudo em §4.12; `lazy(LoginScreen)`; `maxWidth: 1480px`; botão "voltar ao topo" após 400 px de scroll |
| `LoginScreen` | `{onLoginSuccess({user}), C}` — landing, `FloatingCard`s, "Acesso dev" (sempre visível; login Google desabilitado com aviso se `VITE_GOOGLE_CLIENT_ID` for fictício/ausente) |
| `CardsTab` | 18 props (geração + filtros + ações em lote). Filtros `filterMateria`, `filterSub`, `filterPerf`, `filterTag`; `CARDS_PER_PAGE = 40` (botão "carregar mais", fatia `(page+1)*40`); modo seleção com `Set` de ids, mover/arquivar/excluir em lote |
| `StudyTab` | `{studyPool, studyDue, studyFilter, setStudyFilter, studyMateria, setStudyMateria, derivedMaterias, studySub, setStudySub, derivedSubcatMap, C, isMobile, setFocusQueue, flaggedCnt}`; layout Bento Deck com hierarquia proporcional ("one number gets to be big"), segmented pill controls de quantidade (`studyCount` 10/20/50/`all`) e botão CTA de alta definição com chanfro e transição tátil |
| `FocusMode` | `{queue, onClose, onRate, onUndoRating, onSessionEnd, onFlag, cards, C, dark, isMobile}`; palco de estudo com vinheta/spotlight radial, container 3D com anel de contorno perimétrico, botões de avaliação translúcidos estilo cards táteis; estados `idx`, `flipped`, `hasFlipped`, `results`, `history`, `done`, `animating`, `speaking`, `timedMode`, `timeLeft`, `dragX`, `focusFsIdx`, `focusCitation`; prévia de dias via `getNextDays` |
| `FlashCard` | flip 3D, áudio TTS, badge de `#tags`, flag, citação, checkbox de seleção |
| `CardFormModal` | `card?` → edição, senão criação; barra de formatação (Negrito, Itálico, `$fx$`, marca-texto, listas) e campo de tags |
| `ContaModal` | plano/cota, ativar/excluir chave, meta diária (passo ±5, clamp **5–200**), notificação, exportar baralho, backup/CSV/Anki, importar, logout, sync manual |
| `ActivationScreen` | `{onActivated(type,limit,expiresAt,key), onSkip, C}`; `onSkip` ⇒ `free`/3 |
| `Header` | `{isMobile, C, canAccessBeta, archived, setShowArchive, setShowConta, dark, toggleDark, syncStatus, onManualSync, dailyGoal, todayReviewed}` |
| `StatsView` | `{cards, streak, dailyGoal, C, materias, subcatMap, isMobile, statsActivityByDay, canEditDailyGoal, onDailyGoalChange, onResetStats, revisoes, onRevisoesChange}` |
| `StatsHeatmap` / `StatsRetentionKpis` / `StatsWeeklySchedule` | células SVG 90 dias / KPIs+donut / projeção 7 dias + agenda manual (`RATING_COLORS`) |
| `ArchiveModal`/`ArchivedCard` | `{archived, onClear, onRestore, onDelete, isMobile, C}` |
| `PwaUpdateToast` | `{C}` — lê `usePwaUpdate` |
| `DevLogPanel` | `{C, isMobile}` — visível com `devLogs` |

### 5.5 Estado persistido no cliente (`localStorage`)
`user_profile`, `keyType`, `genExpiresAt`, `theme_preference`, `analytics_consent`, `flashcards-v1` (JSON do estado inteiro), `activation_skipped` (apenas removido no logout). **Não** são persistidos `authToken` nem a chave completa `activatedKey` (esta vive só em memória). `main.jsx` remove `user_editais`, `user_resumos`, `authToken` e `activatedKey` (legados).
Estado sincronizado: `{cards, archived, streak, dark, dailyGoal, lastFails, statsActivityByDay, statsLastGoalEdit, revisoes, caderno, _updatedAt?}`.
Card: `{id, front, back, citation, materia, submateria, tags[]?, createdAt, repetitions, interval, easeFactor, nextReview, reviewHistory[≤50 {date,key}], flagged, updatedAt?, archivedAt?}`.

### 5.6 PWA / Service Worker
`public/sw.js`, cache `efc-v3`: precache `/`, `/favicon.svg`, `/icons.svg`; `/api/*` nunca passa pelo SW; navegação network-first (grava cópia no cache, fallback `/`); estáticos cache-first (só same-origin e `res.ok`). `message` com `{type:'SKIP_WAITING'}` ⇒ `skipWaiting()`; `activate` apaga caches antigos e faz `clients.claim()`. Registro em `public/register-sw.js` (script externo, compatível com CSP sem `'unsafe-inline'`) no evento `load`; em `localhost`/`127.0.0.1` desregistra SWs e apaga caches. Manifest com ícones PNG 192/512 + maskable 512, gerados por `scripts/generate_icons.mjs`. `public/_headers` aplica CSP e headers de segurança (HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`).

---

## 6. Backend

Convenções: respostas via `trackedJson(context, trace, body, status, {headers, extra, error})` → JSON UTF-8, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Request-Id`; log JSON (`logRequest`) e Sentry (`captureException`) quando há `error`. Auth do usuário: cookie `auth_token` (o servidor ainda aceita `Authorization: Bearer <jwt>` como fallback, mas o frontend não envia mais esse header). `getUserIdFromRequest` valida assinatura, `exp`, `iat` (≤ 7 dias, tolerância de 5 min) e revogação via `revoked_tokens`.

| Método & rota | Auth | Entrada | Saída | Erros |
|---|---|---|---|---|
| `POST /api/auth/login` | pública (rate limit IP 10/60 s) | `{credential, loginMethod:'google'\|'access_key'}` | `{user{id,email,name,google_id}}` + cookie `HttpOnly` (**sem token no corpo**) | 429 rate limit; 500 sem `JWT_SECRET`; 503 sem `DEV_ACCESS_KEY`; 400 sem `credential`/JSON inválido (google); 401 token Google inválido / chave dev divergente; 403 chave não-dev; 404 chave/usuário ausente; 409 chave dev sem vínculo; 500 genérico em falha interna |
| `GET /api/auth/me` | usuário | — | `{user{id,email,name,google_id}}` | 401 `{user:null}`; 404 `{user:null}`; 500 |
| `POST /api/auth/logout` | pública | — | `{success:true, message}` + `Set-Cookie: auth_token=; Max-Age=0`; revoga o `jti` em `revoked_tokens` | — |
| `GET /api/sync` | usuário | — | estado JSON ou `{cards:[],archived:[]}`; registra `first_session` (once) | 401; 500 |
| `POST /api/sync` | usuário | objeto JSON (texto ≤ 5.242.880 chars) | `{success:true, updatedAt}`; faz união card a card se o servidor tem `_updatedAt` maior | 401; 413; 400 JSON inválido/não-objeto/array; 500 |
| `GET /api/activate` | usuário | — | `{hasKey,type,limit,planLimits,usedToday,expiresAt,expired}`; preenche `activated_at` se nulo (paid/test); tipos `deleted`/`expired` retornam `type:'free'`, `hasKey:false` | 401; 500 |
| `POST /api/activate` | usuário (rate limit user 10/60 s + IP 30/60 s) | `{key}` | `{success,type,limit,expiresAt}` ou `{success,type,limit,alreadyLinked:true}` | 429 rate limit; 401; 400 ausente/formato/JSON inválido; 404 inexistente; **410 chave `deleted`/`expired`**; 409 já usada por outra conta ou conta com chave ativa; 500 genérico |
| `DELETE /api/activate` | usuário | — | `{success:true}` (`type='deleted'`, `used_by`/`activated_at` nulos) | 401; 404; 500 |
| `POST /api/generate` | usuário (rate limit por plano) | `{payload string≤12000, subject string, subcats string[], sourceType:'raw_input'\|'explanation_bundle', stream?:boolean}` | array `[{frente,verso_resposta,verso_fundamentacao}]` **ou** SSE `type:'card'\|'done'\|'error'` + `X-RateLimit-*` | 401; 429 (rate limit e/ou cota `{limitReached:true,…}`); 400 corpo inválido, tipos inválidos, texto >12k ou erro upstream; 502 JSON/envelope/cards inválidos; 500 genérico |
| `POST /api/admin/housekeeping` | admin secret (`HOUSEKEEPING_ADMIN_SECRET`‖`ADMIN_SECRET`, tempo constante) **ou** usuário com chave `dev` | — | `{success:true, purged:{rateLimitCounters, aiMetrics, analyticsEvents, revokedTokens}, timestamp}` | 401; 500 |
| `GET /api/flags` | usuário | — | `{hasKey,keyType,flags,defaultsFromKeyType,overrideCount}` | 401; 500 |
| `POST /api/flags` | usuário com chave `dev` + `x-admin-secret` = `FEATURE_FLAGS_ADMIN_SECRET` | `{userId, flagName(^[a-z0-9_]{3,64}$), enabled}` | `{success,userId,flagName,enabled}` (upsert) | 401; 403; 503 sem secret; 400; 500 |
| `GET /api/entitlements` | usuário | — | `{userId,shadowMode,keyPlan,enforcedPlan,simulatedPlan,entitlementsEnforced,entitlementsSimulated,overrides,differences}` | 401; 500 |
| `POST /api/entitlements` | usuário com chave `dev` + `x-admin-secret` = `ENTITLEMENTS_ADMIN_SECRET` | `{userId, entitlementKey(^[a-z0-9_]{3,80}$), entitlementValue}` ou `{…, remove:true}` | `{success,removed,userId,entitlementKey,entitlementValue?,snapshot}` | 401; 403; 503 sem secret; 400; 500 |
| `GET /api/metrics/estimate` | usuário | — | `{generatedAt, windowHours:24, endpoints:{generate:{endpoint,total,successCount,errorCount,successRate,p50Ms,p90Ms,avgMs}}}` | 401; 500 |
| `GET /api/metrics/summary?windowHours=` | usuário | — | `{generatedAt,windowHours,endpoints,providers[{provider,attempts,success,failed,errorRate,successRate}],errorBuckets[{errorCode,count}]}` | 401; 500 |
| `POST /api/metrics/reset?windowHours=` | usuário | `windowHours` 1–720 (padrão 24) | `{ok:true}`; apaga **as métricas do próprio usuário** | 401; 500 |
| `GET /api/metrics/ai?windowHours=` | admin (`AI_METRICS_ADMIN_SECRET`‖`FEATURE_FLAGS_ADMIN_SECRET`, tempo constante) | — | resumo completo + `recentErrors` (20) | 503 sem secret; 403; 500 |
| `GET /api/metrics/export?windowHours=&provider=&limit=` | admin (idem) | `windowHours` 1–720; `provider` `^[a-zA-Z0-9._:/-]{1,80}$`; `limit` 1–5000 (padrão 1000) | CSV `ai_metrics_<epoch>.csv` com colunas `id,created_at,endpoint,status,duration_ms,provider_final,providers_json,error_code,error_message,user_id,key_type`; células neutralizadas contra CSV injection | 503; 403; 500 |
| `GET /api/v1/openapi` | pública | — | contrato OpenAPI 3.1 (JSON) | — |

`GET /api/v1/openapi` documenta: auth/login, sync, activate (GET/POST/DELETE), generate, flags (GET/POST), entitlements (GET/POST), metrics/estimate, metrics/summary, metrics/ai e ele mesmo. **Não** documenta `auth/me`, `auth/logout`, `admin/housekeeping`, `metrics/reset` e `metrics/export`.

### Libs compartilhadas
- `functions/api/auth/jwt-utils.js`: `b64url`, `b64urlDecode`, `getKey`, `signJWT(payload, secret)`, `verifyJWT(token, secret)` (HMAC-SHA256; exige `exp`/`iat`, rejeita `iat` futuro > 300 s ou mais antigo que 7 dias), `getTokenFromRequest(request)`, `isTokenRevoked(context, payload)`, `getUserIdFromRequest(context)`, `revokeJWT(context, token)`, `buildAuthCookie(token, maxAge=86400)`, `buildLogoutCookie()`.
- `functions/_lib/security.js`: `timingSafeEqual(a, b)` (SHA-256 + XOR), `verifyAdminSecret(context, {headerNames, envKeys})`, `isDevUser(context, userId)`, `requireDevAdmin(context, {envKeys, headerNames, userId})`.
- `functions/api/observability.js`: `createRequestTrace`, `setTraceUserId`, `withRequestIdHeader`, `logRequest`, `captureException` (envelope Sentry via `waitUntil`), `trackedJson`.
- `functions/api/analytics.js`: `trackEvent`, `trackEventOnce`; gravam só com cookie `analytics_consent=granted`; `INSERT OR IGNORE`; falhas silenciosas.
- `functions/_lib/rate-limit.js`: `getRateLimitMode`, `evaluateRateLimit` (§8.4).
- `functions/_lib/entitlements.js`: `PLAN_LIMITS`, `ENTITLEMENTS_BY_PLAN`, `isEntitlementsShadowMode`, `resolveUserEntitlements`, `setEntitlementOverride`, `removeEntitlementOverride` (§8.5).
- `functions/_lib/ai-metrics.js`: `ensureAiMetricsSchema`, `recordAiRequestMetric`, `getAiEstimateSummary`, `getAiOperationsSummary` (percentil por interpolação linear).

---

## 7. Modelo de dados (D1)

DDL completo em `migrations/0001_initial_schema.sql` + `migrations/0002_security_hardening.sql` (`CREATE TABLE IF NOT EXISTS` + índices):

| Tabela | Colunas (tipo / restrição) | Índices |
|---|---|---|
| `users` | `id TEXT PK`, `email TEXT UNIQUE`, `name TEXT`, `google_id TEXT UNIQUE`, `created_at TEXT DEFAULT CURRENT_TIMESTAMP`, `updated_at TEXT DEFAULT CURRENT_TIMESTAMP` | `idx_users_email(email)`, `idx_users_google_id(google_id)` |
| `activation_keys` | `key TEXT PK`, `type TEXT NOT NULL` (`paid\|test\|dev\|expired\|deleted\|free`), `used_by TEXT`, `activated_at TEXT`, `created_at TEXT DEFAULT CURRENT_TIMESTAMP` | `idx_activation_keys_used_by`, `idx_activation_keys_type` |
| `generation_log` | `user_id TEXT NOT NULL`, `log_date TEXT NOT NULL` (`YYYY-MM-DD` America/Sao_Paulo), `count INTEGER NOT NULL DEFAULT 0`, **PK `(user_id, log_date)`** | `idx_generation_log_user_date` |
| `app_state` | `id TEXT PK` (`state-<userId>`), `data TEXT NOT NULL` (JSON), `updated_at TEXT DEFAULT CURRENT_TIMESTAMP` | — |
| `ai_request_metrics` | `id TEXT PK`, `endpoint TEXT NOT NULL`, `status TEXT NOT NULL`, `user_id TEXT`, `key_type TEXT`, `mode TEXT`, `request_id TEXT`, `duration_ms INTEGER NOT NULL`, `provider_final TEXT`, `providers_json TEXT`, `error_code TEXT`, `error_message TEXT`, `created_at TEXT NOT NULL` | migration: `idx_ai_metrics_user_created(user_id,created_at)`, `idx_ai_metrics_created(created_at)`; runtime: `idx_ai_request_metrics_created_at`, `idx_ai_request_metrics_endpoint_created_at(endpoint, created_at DESC)`, `idx_ai_request_metrics_provider_final` |
| `rate_limit_counters` | `scope TEXT` (`user`/`ip`), `scope_id TEXT`, `endpoint TEXT`, `window_start INTEGER` (epoch **ms**), `request_count INTEGER`, `updated_at TEXT`, **PK `(scope, scope_id, endpoint, window_start)`** | — |
| `user_entitlement_overrides` | `user_id TEXT`, `entitlement_key TEXT`, `entitlement_value TEXT`, `updated_at TEXT`, **PK `(user_id, entitlement_key)`** | — |
| `user_feature_flags` | `user_id TEXT`, `flag_name TEXT`, `enabled INTEGER NOT NULL DEFAULT 0`, `updated_at TEXT`, **PK `(user_id, flag_name)`** | — |
| `analytics_events` | `id TEXT PK`, `user_id TEXT NOT NULL`, `event_name TEXT NOT NULL`, `event_ts TEXT NOT NULL`, `once_key TEXT`, `metadata TEXT` (JSON) | migration: `idx_analytics_user_event(user_id,event_name)`, `idx_analytics_once_key(once_key)`; runtime: `idx_analytics_user_event_ts(user_id,event_name,event_ts)` **UNIQUE** `idx_analytics_once_key(once_key)` |
| `revoked_tokens` | `jti TEXT PK`, `user_id TEXT`, `expires_at INTEGER NOT NULL` (epoch **s**, igual a `exp`), `revoked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP` | `idx_revoked_tokens_expires(expires_at)`, `idx_revoked_tokens_user(user_id)` |

Criadas em runtime por `ensure*Schema` (memoizadas por isolate, resetam o cache em erro): `ai_request_metrics`, `rate_limit_counters`, `user_entitlement_overrides`, `user_feature_flags`, `analytics_events`. `users`, `activation_keys`, `generation_log`, `app_state` e `revoked_tokens` dependem das migrations aplicadas (`wrangler d1 migrations apply`). Sem a 0002, a revogação de logout falha aberta (erro logado; `getUserIdFromRequest` não bloqueia).

Sem FKs declaradas: os relacionamentos são lógicos — `activation_keys.used_by → users.id`, `generation_log.user_id → users.id`, `app_state.id = 'state-' + users.id`, `*_overrides`/`*_flags`/`analytics_events.user_id → users.id`.

Enumerações de fato:
- `activation_keys.type`: `free` (nunca gravado por este código), `paid`, `test`, `dev`, `expired` (desvinculada por expiração), `deleted` (excluída pelo usuário).
- `ai_request_metrics.status`: `success` | `error`; `error_code`: `upstream_error`, `invalid_model_json`, `invalid_model_schema`, `invalid_cards_schema`, `internal_error`.

Valores de `entitlement_value` (TEXT) são convertidos por `getUserEntitlementOverrides`: `"true"`→`true`, `"false"`→`false`, `"null"`→`null`, numérico→`Number`, resto→string.

Chaves são geradas por `scripts/generate_keys.mjs` (alfabeto sem `I,O,0,1`; 6 blocos × 5; `crypto.randomInt` como CSPRNG) e inseridas manualmente no console D1 (`INSERT OR IGNORE INTO activation_keys (key,type)…`).

---

## 8. Regras de negócio

### 8.1 Planos, limites e expiração
- Limite diário centralizado em `PLAN_LIMITS` (`functions/_lib/entitlements.js`): `dev:null`, `test:50`, `paid:30`, `free:3`. Servido por `GET /api/activate` (`planLimits`) e consumido pelo store.
- `paid`/`test` expiram 365 dias após `activated_at`; expirada ⇒ tratada como `free` (`hasKey:false`, `type:'free'`, `limit:3`). Chaves com tipo `deleted`/`expired` não podem ser reativadas (410) e também contam como `free` no `GET /api/activate`.
- Contagem diária no fuso `America/Sao_Paulo` (`Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo'})`) com pré-reserva atômica; `dev` não é contado; falha/0 cards acionam estorno.
- Uma conta só pode ter **uma** chave; uma chave só pode pertencer a **uma** conta.
- Limite de entrada da IA: 12.000 caracteres por chamada; `/api/sync`: 5 MB medidos em `String.length` (não bytes).

### 8.2 SRS (SM-2 progressivo) — `calculateSrsSchedule(card, qualityKey)`
Entradas: `repetitions` (padrão 0), `interval` (padrão 0), `easeFactor` (padrão 2.5; ignora valores < 1.3).

| Avaliação | `easeFactor` | `repetitions` | Intervalo |
|---|---|---|---|
| `fail` | `max(1.3, ease-0.2)` | `0` | `1` |
| `hard` | `max(1.3, ease-0.15)` | `0→1`, `1→2`, `≥2→reps+1` | `1`, `2`, `max(interval+1, round(interval*1.2))` |
| `good` | inalterado | `0→1`, `1→2`, `≥2→reps+1` | `2`, `5`, `max(interval+2, round(interval*ease))` |
| `easy` | `min(3.0, ease+0.15)` | `0→1`, `1→2`, `≥2→reps+1` | `4`, `8`, `max(interval+3, round(interval*ease*1.3))` |

Teto: `interval = min(365, interval)`. Retorno: `{repetitions, interval, easeFactor, days}`.
`calculateNextReview(card,key)` acrescenta `nextReview = addDaysLocal(days)` e `reviewHistory = [...antigo, {date:todayLocal(), key}].slice(-50)`.
`getNextDays(card,key)` = `days` (prévia dos botões).
Classificação: `isDue` (sem `nextReview` ou `<= hoje`); `isMastered` (`>= 3` entradas `easy` no histórico); `isMature` (`interval >= matureInterval`, padrão 21); `errRate = (fail+hard)/histórico`; `buildQueue` agrupa por `floor(errRate*10)` (pior faixa primeiro) e embaralha dentro da faixa (`shuffleArray` Fisher-Yates).
Retenção 30 d: % de `good|easy` nas revisões dos últimos 30 dias; `null` se < 5 revisões.
Progressão típica "good": 2 → 5 → 13 → 33 → … (atinge "Maduro" na 3ª/4ª repetição).

### 8.3 Streak e meta diária
Meta padrão 20; limites divergentes entre telas (ver §12). `statsLastGoalEdit` restringe a 1 alteração/dia no fluxo de `App`. Streak (`handleRateWithStreak`): se `lastDate` não é hoje nem ontem → `count = 0`; quando `todayCount >= dailyGoal` e `lastDate !== hoje` → `count = (lastDate === ontem ? count+1 : 1)` e `lastDate = hoje`. Só incrementa uma vez por dia.
`statsActivityByDay[today]` incrementa a cada avaliação e decrementa no desfazer (`Math.max(0, …)`).
Reset (2 confirmações) libera nova edição da meta.

### 8.4 Rate limit (`evaluateRateLimit`) — `generate`, `auth/login` e `activate`
- Modo: `RATE_LIMIT_MODE` (`monitor` padrão **não bloqueia** `generate`, só headers; `enforce` devolve 429). **`login` e `activate` bloqueiam sempre que `exceeded` for verdadeiro**, independentemente do modo (proteção contra brute force).
- Janela: `RATE_LIMIT_GENERATE_WINDOW_SECONDS` / `RATE_LIMIT_LOGIN_WINDOW_SECONDS` / `RATE_LIMIT_ACTIVATE_WINDOW_SECONDS` (padrão 60); `windowStart = floor(nowMs/(janela*1000))*(janela*1000)` (epoch **ms**).
- Limites de usuário por plano em `generate`: `free 20 / paid 80 / test 120 / dev 300` (dev **não** tem mais bypass); IP: `RATE_LIMIT_GENERATE_IP_LIMIT` (padrão 200).
- `login`: sem limite de usuário; IP 10/60 s (`RATE_LIMIT_LOGIN_IP_LIMIT`). `activate`: usuário 10/60 s; IP 30/60 s (`RATE_LIMIT_ACTIVATE_IP_LIMIT`).
- Incrementa com `INSERT … ON CONFLICT DO UPDATE SET request_count = request_count + 1` e lê de volta; excedido quando `count > limite`.
- Headers: `X-RateLimit-Mode`, `-Window`, `-Reset` (s), `-Limit-User`, `-Count-User`, `-Remaining-User`, `-Limit-IP`, `-Count-IP`, `-Remaining-IP`, `-Exceeded` (`1`/`0`); respostas 429 incluem `Retry-After`.
- IP confiável: `CF-Connecting-IP` → `X-Real-IP` → `unknown`. `X-Forwarded-For` é **ignorado** (forjável pelo cliente).
- Telemetria (`rate_limit`) vai no log do request.
- **Ordem:** rate limit é avaliado **antes** da cota diária em `generate`; em `enforce`, 429 de rate limit não consome cota.

### 8.5 Entitlements e feature flags
- `ENTITLEMENTS_BY_PLAN`: `can_access_generate` (todos `true`), `can_access_beta` (`test`,`dev`), `can_access_priority_models` (`paid`,`test`,`dev`), `generate_daily_limit` (= `PLAN_LIMITS`).
- `resolveUserEntitlements` retorna `keyPlan = enforcedPlan = simulatedPlan`, `differences: []` (shadow mode é apenas informativo; `ENTITLEMENTS_SHADOW_MODE !== "0"`).
- Flags por plano (`KEY_TYPE_FLAGS` em `functions/api/flags.js`): `can_access_generate` (todos), `can_access_beta` (`test`,`dev`), `can_manage_flags` (`dev`); overrides por usuário em `user_feature_flags` sobrescrevem a base. `normalizeKeyType` mapeia qualquer outro tipo para `free`.
- Front: `canAccessBeta = featureFlags.can_access_beta` (se booleano) senão `keyType === 'dev' || 'test'`; usado no selo Beta e no `GET /api/metrics/summary`.

### 8.6 Geração por IA e streaming
- Entrada validada antes da IA: `payload` string não vazia ≤ 12.000 chars; `subject` string ≤ 120 chars; `subcats` array de strings (≤ 20 itens, 80 chars cada). JSON malformado, array no lugar de objeto ou tipos errados ⇒ 400 com estorno de cota.
- Prompt único `PROMPT_GERAL`: atomicidade (1 conceito/card), proibição de números de artigos na frente, sem perguntas sim/não, sem resposta embutida, `verso_resposta` ≤ 3 linhas com `**negrito**`, `verso_fundamentacao` ≤ 2 linhas, JSON puro, `[]` para conteúdo irrelevante.
- User prompt: `ORIGEM DO CONTEÚDO`, `MATÉRIA` (`subject` ‖ `"Geral"`), `SUBCATEGORIAS` (`subcats.join(", ")` ‖ `(não informadas)`), `CONTEÚDO`.
- Parser: `stripCodeFences` → `tryParseJson` → `findBalancedJsonSegment` (varredura com controle de string/escape). Envelopes aceitos: array ou `{cards:[…]}`.
- Normalização (`normalizeFlashcardArray`): aliases `frente|pergunta|front`, `verso_resposta|verso|resposta|back`, `verso_fundamentacao|fundamentacao|base_legal`; colapsa espaços; descarta item sem os 3 campos; deduplica por `normalizeSignatureText(frente)|normalizeSignatureText(verso_resposta)` (NFD sem acentos, sem `**`, minúsculo, não-alfanumérico → espaço), mantendo a `verso_fundamentacao` mais longa. Métricas de parse: `source`, `totalItems`, `keptItems`, `droppedMissingFields`, `dedupedItems`.
- Stream: extrai objetos `{...}` balanceados do delta (`choices[0].delta.content`), emite cada card novo (dedupe por assinatura) e ignora `data: [DONE]`.
- Todos os cards inválidos (envelope com itens) ⇒ `502 invalid_cards_schema`; envelope inesperado ⇒ `502 invalid_schema`; JSON ilegível ⇒ `502 invalid_json`; erro do provedor ⇒ `400`.

### 8.7 Privacidade / consentimento
Analytics do servidor grava apenas com cookie `analytics_consent=granted` (o `localStorage` do front não é lido pelo servidor). Eventos: `activation_success`, `first_session` (once), `card_generation`, `card_generation_stream`, `paid_conversion` (once). Funil SQL em `docs/analytics-funnel.md`. Termos/privacidade em `public/termos.html` / `privacidade.html`.

### 8.8 Renderização matemática (KaTeX)
`$inline$` e `$$display$$` processados em `safeHtml` antes do escape HTML, renderizados com `katex.renderToString({throwOnError:false})` e encapsulados em `.katex-inline-wrapper` / `.katex-display-wrapper` (`overflow-x:auto`, `-webkit-overflow-scrolling:touch`). Em caso de erro, devolve o delimitador original.

### 8.9 Diretrizes móveis
- Alvos de toque ≥ 44×44 px (`.btn-mobile-touch`), barra inferior respeitando `env(safe-area-inset-bottom)` (`.safe-bottom-bar`).
- Tipografia fluida com `clamp()`, `maxWidth: 1480px`, paginação de 40 cards e carregamento incremental.
- Esqueleto animado (`.skeleton-box`, shimmer) e animações de entrada em `.card-grid > div`.

---

## 9. Integrações externas

- **Google OAuth** — `@react-oauth/google` (`flow:'implicit'`); validação via `GET https://www.googleapis.com/oauth2/v1/userinfo` com `Bearer <access_token>`; exige e-mail presente e `verified_email !== false`.
- **OpenRouter** — `https://openrouter.ai/api/v1/chat/completions`, modelos `deepseek/deepseek-v4-flash` (primário) e `tencent/hy3:free` (fallback 2); timeout 25 s por tentativa.
- **DeepSeek** — `https://api.deepseek.com/chat/completions`, modelo `deepseek-chat` (fallback 1); timeout 25 s.
- **Sentry** — opcional; envelope manual (`application/x-sentry-envelope`) para `<host>/api/<projectId>/envelope/` a partir de `SENTRY_DSN`, agendado em `waitUntil`.
- **Analytics** próprio em D1 (sem terceiros).
- **Notification API** do navegador (lembrete de revisão; `tag: 'study-reminder'`).
- **Web Speech API** (TTS local, sem serviço externo) e **Vibration API** (`navigator.vibrate`).

---

## 10. Variáveis de ambiente (nomes apenas)

| Variável | Obrigatória? | Efeito |
|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Sim (build/front) | `clientId` do `GoogleOAuthProvider`; precisa ser o client ID real de um OAuth client **Web application** com `https://estudeflashcards.pages.dev` nas origens JavaScript autorizadas. Valor fictício (`dummy…`) faz o Google responder `401 invalid_client`. |
| `VITE_DEV_ACCESS_KEY` | Opcional (DEV) | Chave aceita pelo mock de login (`mockAuth.js`); vazia ⇒ aceita qualquer chave; não afeta produção |
| `JWT_SECRET` | **Sim** (servidor) | Assina/verifica JWT; ausente ⇒ login 500 e `getUserIdFromRequest` retorna `null` (todas as rotas autenticadas 401) |
| `DEV_ACCESS_KEY` | Para acesso dev | Chave de login dev (idêntica à chave `dev` cadastrada); usada **somente** em `POST /api/auth/login` (não é mais aceita como segredo administrativo) |
| `DB` (binding D1) | **Sim** | Banco D1 |
| `OPENROUTER_API_KEY` | Recomendada | Primário e fallback 2 (sem ela, cai para DeepSeek) |
| `DEEPSEEK_API_KEY` | Recomendada | Fallback 1 |
| `FEATURE_FLAGS_ADMIN_SECRET` | Para admin de flags | `POST /api/flags` (exige usuário `dev` + segredo); fallback em `GET /api/metrics/ai`/`export` |
| `ENTITLEMENTS_ADMIN_SECRET` | Para admin de entitlements | `POST /api/entitlements` (exige usuário `dev` + segredo; ausente ⇒ 503) |
| `AI_METRICS_ADMIN_SECRET` | Opcional | `GET /api/metrics/ai` e `/export` (fallback: `FEATURE_FLAGS_ADMIN_SECRET`) |
| `HOUSEKEEPING_ADMIN_SECRET` | Opcional | `POST /api/admin/housekeeping` (precedência 1) |
| `ADMIN_SECRET` | Opcional | Housekeeping (precedência 2) |
| `ENTITLEMENTS_SHADOW_MODE` | Opcional | `"0"` desliga `shadowMode` (informativo) |
| `RATE_LIMIT_MODE` | Opcional | `monitor` (padrão) ou `enforce` |
| `RATE_LIMIT_GENERATE_WINDOW_SECONDS` | Opcional | Janela do rate limit de `generate` (padrão 60) |
| `RATE_LIMIT_GENERATE_IP_LIMIT` | Opcional | Limite por IP em `generate` (padrão 200) |
| `RATE_LIMIT_LOGIN_WINDOW_SECONDS` | Opcional | Janela do rate limit de login (padrão 60) |
| `RATE_LIMIT_LOGIN_IP_LIMIT` | Opcional | Limite por IP no login (padrão 10) |
| `RATE_LIMIT_ACTIVATE_WINDOW_SECONDS` | Opcional | Janela do rate limit de ativação (padrão 60) |
| `RATE_LIMIT_ACTIVATE_IP_LIMIT` | Opcional | Limite por IP na ativação (padrão 30) |
| `SENTRY_DSN` | Opcional | Habilita envio de erros |
| `ENVIRONMENT` | Opcional | `[vars]` do `wrangler.toml` (`"production"`); não é lido pelo código |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY` | **Não usadas** | Listadas em `.env.example`, sem uso no código |

Segredos locais ficam em `.env`/`.dev.vars` (ignorados pelo git). Nunca documentar valores.

---

## 11. Build, execução local, deploy e scripts

- `npm run dev` (Vite; em DEV `setupMockAuth()` intercepta `/api/auth/login`, `/api/auth/me`, `/api/auth/logout` e `/api/generate`).
- `npm run build` → `dist/` com nomes de arquivo por hash (`assets/[hash].js`), chunks `vendor-react`, `vendor-auth`, `vendor-misc`; `chunkSizeWarningLimit: 500`.
- `npm run lint` (`eslint .`), `npm test` (`vitest run` — 5 arquivos / 45 testes), `npm run preview`.
- Functions rodam no Cloudflare Pages; migrations em `migrations/0001_initial_schema.sql` + `migrations/0002_security_hardening.sql`; configuração real em `wrangler.toml` (`pages_build_output_dir="dist"`, `[[d1_databases]] binding="DB"`, `database_name="cards_db"`, `migrations_dir="migrations"`).
- Deploy: `npm run build`, `npx wrangler d1 migrations apply cards_db --remote` e `npx wrangler pages deploy dist --project-name estudeflashcards --branch main`. O deploy envia assets, `_headers` e o bundle de Functions. `wrangler.toml` contém o `database_id` (identificador, não segredo); segredos ficam no painel/`.dev.vars`.
- Produção: `https://estudeflashcards.pages.dev` (projeto Pages `estudeflashcards`, branch `main`; deploy de 2026-11-08 `b0dd1650` a partir do commit `9c18308`, com migrations 0001/0002 já aplicadas em `cards_db`).
- `node scripts/generate_keys.mjs --type paid|test|dev|free --count N` → imprime chaves e `INSERT`s para o D1 (usa `crypto.randomInt`).
- `node scripts/generate_icons.mjs` → regenera `public/icons/icon-192.png`, `icon-512.png` e `icon-maskable-512.png`.
- `scripts/metrics-queries.sql`: consultas operacionais sobre `ai_request_metrics`.
- `scripts/*.py` e `scripts/check_auth.cjs`: scratch pessoal (paths absolutos de outra máquina; `puppeteer` não está nas dependências); ignorados pelo `.gitignore`.
- Sincronia docs: `node .agents/scripts/docs-sync.mjs --check` / `--mark`; sem args + JSON no stdin = modo hook `Stop` (bloqueia até 2 vezes). Monitora `src/`, `functions/`, `public/`, `scripts/`, `migrations/`, `tests/` e os arquivos `package.json`, `index.html`, `vite.config.js`, `.env.example`, `wrangler.toml`, `eslint.config.js`; estado em `docs/.sistema-sync.json`.

---

## 12. Descobertas e pontos de atenção

**Segurança**
1. *(Resolvido)* Chave dev fixa removida do código e migrada para `DEV_ACCESS_KEY`; comparação agora é em tempo constante (`timingSafeEqual`); `mockAuth.js` desacoplado de segredos reais.
2. *(Resolvido)* O JWT não é mais devolvido no corpo do login e o frontend não lê/grava token algum. A sessão vive no cookie `HttpOnly`; cada JWT tem `jti` e o logout grava a revogação em `revoked_tokens`.
3. *(Resolvido)* `POST /api/auth/logout` limpa o cookie (`Max-Age=0`) **e** revoga o token no servidor.
4. *(Resolvido 2026-11-08)* Login Google valida apenas o access token via `userinfo` (não confere `aud`/client ID) e retorna erro genérico em falha de validação, sem vazar detalhes do upstream; `verified_email === false` é tratado como autenticação falha (401), não mais 500.
5. *(Resolvido)* `POST /api/flags`/`entitlements` exigem usuário com chave `dev` **e** segredo administrativo, comparado em tempo constante. `GET /api/metrics/ai`/`export` continuam exigindo apenas o segredo (também em tempo constante), sem usuário logado.
6. `POST /api/metrics/reset`, `GET /api/metrics/summary` e `GET /api/metrics/estimate` continuam abertos a qualquer usuário autenticado (`reset` apaga apenas métricas do próprio usuário, mas `summary` e `estimate` expõem totais/erros globais da plataforma; `estimate` executa `SELECT` sem `LIMIT` a cada 60 s em abas abertas). Além disso, `ai-metrics.js`, `metrics/export.js` e `metrics/reset.js` comparam `created_at` em ISO (`...T...Z`) contra `datetime('now', ?)` (`YYYY-MM-DD HH:MM:SS`): como `'T' > ' '` em ASCII, registros do dia inicial da janela entram antes do horário de corte; em `reset.js`, `windowHours` não numérico gera `"-NaN hours"` e retorna `{ ok: true }` sem apagar linhas.
7. *(Resolvido)* Chaves `deleted`/`expired` não podem mais ser reativadas (410) e são apresentadas como `free` no `GET /api/activate`; `generate` nunca recebe `dailyLimit` indefinido por esse caminho.
8. **Revogação é fail-open sem a migration 0002:** se `revoked_tokens` não existir, `isTokenRevoked` loga o erro e retorna `false`. A `0002_security_hardening.sql` já foi aplicada em produção em 2026-11-07; ambientes novos precisam aplicá-la para o logout invalidar o JWT de fato. Além disso, `POST /api/auth/logout` retorna `200` mesmo se `revokeJWT` falhar, `GET /api/auth/me` retorna `404` sem limpar cookie órfão quando o usuário não existe no banco, e `validateGoogleToken` (`auth/login.js`) checa `verified_email === false` em vez de exigir `=== true`.
9. *(Resolvido 2026-11-08)* O bloco "Acesso dev" é renderizado em qualquer ambiente (não depende mais de `import.meta.env.DEV`); o endpoint `loginMethod:'access_key'` continua protegido pelo rate limit (10/IP/60 s), comparação constante e exigência de chave `dev` já vinculada + `DEV_ACCESS_KEY` configurada.
10. A CSP de `public/_headers` permite os domínios do Google OAuth/GSI e fontes, mas usa `style-src 'unsafe-inline'` (necessário para estilos inline do React). Mudanças no GSI podem exigir ajuste de `script-src`/`frame-src`; validar em produção após deploy.
11. `POST /api/admin/housekeeping` aceita `Authorization: Bearer <segredo>` além de `x-admin-secret` por compatibilidade; o mesmo header é usado para JWT de usuário, então os dois fluxos não devem ser confundidos.

**Consistência / bugs prováveis**
12. Limites por plano duplicados em ≥ 5 lugares (backend, `ContaModal` fallback `{dev:null,test:50,paid:30,free:3}`, `App.onSkip` hardcoded `3`, rate limit inline) — risco de divergência; `ENTITLEMENTS_BY_PLAN` não é fonte única. Adicionalmente, `resolveUserEntitlements` / `user_entitlement_overrides` nunca são consultados por `functions/api/generate.js` nem `functions/api/activate.js` (overrides via `POST /api/entitlements` não alteram os limites reais).
13. `sync` continua sendo substituição total quando o cliente está mais novo; só há união quando `remote._updatedAt > local._updatedAt`. Não há versionamento por card nem resolução por dispositivo; limite de 5 MB medido em caracteres (`raw.length`). **Agravantes descobertos na auditoria:** `usePersist.js` não grava o `updatedAt` devolvido por `POST /api/sync` em `dataRef.current._updatedAt` (fazendo `existingData._updatedAt > data._updatedAt` dar verdadeiro a partir do 2º sync da sessão), dispara retries sem `AbortController`/fila sequencial e aborta o sync remoto se `localStorage` lançar `QUOTA_EXCEEDED`; no servidor (`sync.js`), o merge não mescla `archived`, `streak`, `statsActivityByDay` nem `revisoes`, usa `reviewHistory.length` (empatando em 50) e não tem tombstones (ressuscitando/duplicando cards excluídos ou arquivados). No cliente (`syncMerge.js`), `mergeReviewHistories` deduplica por `${date}_${key}` (colapsando revisões `YYYY-MM-DD` do mesmo dia com mesma nota), `mergeAppState` aplica `new Set` sobre objetos de `revisoes` (duplicando-as), `flagged` usa `||`, `tags` só soma, `dailyGoal` usa `Math.max(..., 20)` e `updatedAt` avança para `Date.now()`; `useCards.js` também não atualiza `updatedAt` nas mutações (e `changeMateriaBatch` tem default `newSub = ""` tornando `newSub !== undefined` código morto).
14. `user` é restaurado de `user_profile` no store, mas a autenticação depende de `/api/auth/me`; um reload sem cookie válido cai no `LoginScreen` (comportamento esperado). O JWT tem expiração dura de 24 h com `SameSite=Strict` sem refresh/sliding session.
15. *(Resolvido)* Housekeeping agora compara `window_start` em **ms**, purga `revoked_tokens` expirados e não aceita mais `DEV_ACCESS_KEY`. Continua sem agendamento (cron) no repositório, e `rate_limit_counters` não tem índice em `window_start` (full table scan na limpeza).
16. *(Resolvido)* `srsConfig` foi removido do `GET /api/activate`; o front usa apenas os defaults locais de `src/utils/srsConfig.js` (SM-2 ignora `intervals` de qualquer forma).
17. **Meta diária com regras divergentes:** `App.handleDailyGoalChange` usa 1–300 e 1 edição/dia; `ContaModal.updateDailyGoal` usa 5–200, **não** grava `statsLastGoalEdit` e apenas muta `dataRef.current.dailyGoal` sem chamar `persist` (a alteração só sobe na próxima sincronização). Além disso, os botões `+/-` em `StatsRetentionKpis` travam após o 1º clique do dia porque `handleDailyGoalChange` bloqueia edições subsequentes no mesmo dia.
18. **Índices divergentes entre migration e runtime:** `idx_analytics_user_event` vs `idx_analytics_user_event_ts`, `idx_ai_metrics_created` vs `idx_ai_request_metrics_created_at`, `idx_ai_metrics_user_created` vs `idx_ai_request_metrics_endpoint_created_at`. Com as migrations aplicadas, os dois conjuntos coexistem (índices duplicados/desperdício de escrita). **Crítico:** `migrations/0001_initial_schema.sql` cria `idx_analytics_once_key` **não-único**, fazendo o `CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_once_key` em `functions/api/analytics.js` virar no-op e permitindo duplicatas em `trackEventOnce` (`first_session`, `paid_conversion`).
19. *(Resolvido)* `.agents/hooks.json` agora aponta para `.agents/scripts/docs-sync.mjs`, e o script monitora também `migrations/` e `tests/`.
20. `src/api/client.js` duplica a lógica de `usePersist`/`useCloudSync` (timeout 30 s, retry 3×) e é usado apenas por `ActivationScreen`/`ContaModal`; o caminho principal de fetch não passa por ele.
21. `mockAuth.js` responde `GET /api/auth/me` com `DEV_USER` sempre que `user_profile` está vazio — em DEV a sessão nunca expira, o que mascara problemas de cookie/JWT.
22. Lembrete de revisão dispara uma notificação a cada 30 min enquanto houver cards devidos (mesma `tag`, portanto substitui a anterior na maioria dos navegadores). **Bugs no efeito (`App.jsx`):** o `useEffect` depende de `[user, cards]` (reagendando `setTimeout(check, 5000)` a cada revisão/edição de card) e compara `nextReview` com `new Date().toISOString().slice(0, 10)` (UTC em vez de `todayLocal()`). No `ContaModal.jsx`, o botão de lembrete referencia `icon: "/pwa-192x192.png"` (arquivo inexistente; os ícones ficam em `/icons/icon-192.png`).
23. A chave completa (`activatedKey`) não é mais persistida; após reload, o `ContaModal` não consegue exibir nem os últimos dígitos até o usuário ativar outra chave na mesma sessão. Ao excluir a chave (`handleDeleteKey`), `App.jsx` só atualiza `genExpiresAt`/`activatedKey` quando truthy, mantendo valores antigos em memória no Zustand. O servidor continua sendo a fonte da verdade para plano/limite.
24. `generate` reserva a cota antes de validar o corpo; todos os caminhos de erro chamam `refundQuota()`, mas uma exceção não tratada entre a reserva e o `try` ainda poderia consumir cota. A ordem atual é auth → rate limit → reserva → parse/validação. **Achados adicionais em IA/geração:** o fluxo SSE (`data.stream === true`, padrão do cliente) não chama `queueMetric`/`recordAiRequestMetric` (não registra métricas em `ai_request_metrics`); o fluxo não-stream atribui `usedFallback: true` tanto para `DeepSeek` quanto para `tencent/hy3:free`, mascarando o `HY3` como `"deepseek"` nas métricas; chamadas OpenRouter (incluindo `tencent/hy3:free`) não enviam `provider: { data_collection: "deny" }`; e `useGeneration.js` no fallback JSON incrementa `genUsedToday` antes de validar resposta vazia/`!nc.length` (quando o servidor estorna cota).
25. **Cota `dev` em `/api/activate` e concorrência na ativação:** `PLAN_LIMITS.dev` é `null`, mas `GET /api/activate` (`L40`) e `POST /api/activate` (`L162`, `L223`) usam `LIMITS[...] ?? 1` (ou `?? 3`), devolvendo `1` ou `3` para contas `dev` — fazendo `ContaModal.jsx` exibir `"0/1 gerações hoje"` em vez de `"Ilimitado"`. Em `GET /api/activate`, chave com `type === 'free'` retorna `hasKey: true` (divergindo de `GET /api/flags`); `POST /api/activate` faz `UPDATE` sem `AND used_by IS NULL` nem transação atômica. Adicionalmente, `App.onSkip` da `ActivationScreen` não grava `activation_skipped` (ao contrário da limpeza no logout), reapresentando a tela de ativação em todo login/reload de usuário `free`.
26. **Renderização e Import/Export (`appCore.js`, `cardImportExport.js`):** em `safeHtml`, a regex de `$...$` inline (`/(?<!\\)\$([^$\n]+?)\$(?!\$)/g`) aceita espaços nas pontas, capturando texto entre dois cifrões na mesma linha (ex.: `"De R$ 100 a R$ 500"`) como KaTeX; `calculateSrsSchedule` não valida `qualityKey` desconhecida (retorna `days: 1` e grava no histórico). Em `cardImportExport.js`, `detectDelimiter` analisa apenas a linha 0 (quebra em arquivos `.txt` do Anki com diretivas `#separator:tab` e não ignora linhas `#...`), `exportCardsToAnki` não substitui `\n` em `citation`, `parseCardsFromText` não reconverte `<br>` nem remove o `'` de `neutralizeCsvFormula`, e `parseCsvLines` ativa `inQuotes` mesmo com delimitador `\t`.
27. **Estatísticas, UI, CSS e PWA (`Stats*`, `CardsTab`, `CardFormModal`, `FlashCard`, `FocusMode`, `sw.js`, `privacidade.html`):**
    - `StatsRetentionKpis.jsx` exibe `Math.round(retentionRate * 100)%` e compara `>= 0.8`, porém `useStats.js` já devolve `retentionRate` na escala `0–100` (exibindo até `10000%` quando não nulo).
    - `StatsView.jsx` recebe `onResetStats` de `App.jsx` sem renderizar controle algum; `StatsHeatmap.jsx` usa `NUM_WEEKS = 20` (140 dias) sob o título `"Atividade (90 dias)"`; `StatsWeeklySchedule.jsx` filtra `c.nextReview === ds` (ignorando atrasados hoje).
    - `CardFormModal.jsx` não possui campo para `citation` e seu botão de marca-texto insere `<mark>` (escapado pelo `safeHtml`); `CardsTab.jsx` "Limpar filtros" não zera `filterTag`, sua barra de ações em massa (`bottom: 1.2rem, zIndex: 999`) sobrepõe `NavTabs` mobile (`zIndex: 850`), e `consentBanner` (`App.jsx`) também cobre a `NavTabs` no mobile e contém `"Voce"`.
    - `FocusMode.jsx` e `FlashCard.jsx` aninham `<span role="button">` dentro de `<button>`; `FlashCard.jsx` contém condição morta `(card.citation || true)`.
    - `design-system.css` (`.badge-*`) referencia tokens indefinidos (`--color-amber`, `--color-amber-bg`, `--color-blue*`, `--color-green*`, `--color-red*`) e `index.css` (`:focus-visible`) referencia `--gold-mid` enquanto `App.jsx` define `--goldMid`.
    - `public/sw.js` armazena respostas de navegação no cache sem checar `res.ok` e não trata rejeição de rede em estáticos; `public/privacidade.html` ainda lista provedores não usados (`Mistral`, `Google Gemini`, `Groq`) no lugar de `OpenRouter` (`tencent/hy3:free`) e `Sentry`, e declara usar "apenas cookies essenciais" apesar do cookie `analytics_consent`.
    - `RATE_LIMIT_MODE` padrão é `"monitor"` (`wrangler.toml` não define `"enforce"`), deixando `POST /api/generate` sem bloqueio ativo por padrão.

**Divergências em documentos antigos (o código vence)**
- `README-DEV.md`: cita billing/Stripe (`functions/_lib/billing.js`, `api/billing/*`, tabelas `billing_*`, variáveis `STRIPE_*`/`BILLING_*`) — **removido**; cita scripts `npm run test:flags|billing|entitlements|ratelimit|metrics` e `scripts/*-smoke.mjs` — **inexistentes**; diz que a IA prioriza Groq/Mistral — o código usa OpenRouter → DeepSeek → OpenRouter HY3.
- `docs/file-index.md`: desatualizado (usar este documento). `docs/analytics-funnel.md` continua válido como consulta SQL do funil.
- `.env.example`: agora lista `FEATURE_FLAGS_ADMIN_SECRET`, `ENTITLEMENTS_ADMIN_SECRET`, `AI_METRICS_ADMIN_SECRET`, `HOUSEKEEPING_ADMIN_SECRET`, `ADMIN_SECRET`, `SENTRY_DSN` e as variáveis de rate limit; mantém `GEMINI/GROQ/MISTRAL_API_KEY` sem uso e `VITE_DEV_ACCESS_KEY` (só mock em DEV).
- *(Resolvido)* `wrangler.toml.example` agora usa `database_name = "cards_db"`, lista os segredos administrativos e não trata mais `GOOGLE_CLIENT_ID` como segredo de servidor (o client ID é público e vai no build via `VITE_GOOGLE_CLIENT_ID`).
- `GET /api/metrics/export` e `POST /api/metrics/reset` não constam no OpenAPI (`functions/api/v1/openapi.js`) nem nos docs antigos; `auth/me`, `auth/logout` e `admin/housekeeping` também não. O OpenAPI já reflete login sem `token` e activate sem `srsConfig`.
- `models.json` e `prompt_temp.txt` são artefatos locais (ignorados pelo git), não fazem parte do runtime.

---

## 13. Histórico de mudanças

| Data | Mudança | Arquivos |
|---|---|---|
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
