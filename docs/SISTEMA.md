# EstudeFlashcards — Documentação do Sistema

> Documento-mestre e vivo. Reflete o **código real** (o código vence qualquer README antigo).
> Mantido conforme `.agents/skills/documentador-sistema/SKILL.md`. Nunca registrar segredos aqui.

**Última atualização:** 2026-10-24

---

## 1. Visão geral e objetivo do produto

**EstudeFlashcards** é um SPA (PWA) de estudo com **flashcards e repetição espaçada (SRS)**, voltado a concurseiros (conteúdo jurídico, mas o prompt também aceita contabilidade/economia). O usuário cola material de estudo (lei seca, questão comentada, doutrina…) e uma IA gera cards atômicos (`frente`, `verso_resposta`, `verso_fundamentacao`). O usuário também pode criar/editar cards manualmente, estudar em "modo foco", acompanhar estatísticas (heatmap, streak, meta diária, retenção) e agendar revisões.

Modelo de acesso (por **chave de ativação**, sem billing — o Stripe foi removido):

| Plano | Origem | Gerações IA/dia | Observações |
|---|---|---|---|
| `free` | sem chave (ou chave `paid`/`test` expirada) | 3 | padrão |
| `paid` | chave `paid` | 30 | validade 365 dias após ativação |
| `test` | chave `test` | 50 | validade 365 dias; acesso beta |
| `dev` | chave `dev` | ilimitado | beta + painel de logs + bypass de rate limit |

Criação manual de cards é ilimitada em todos os planos (texto em `ActivationScreen.jsx`).

---

## 2. Stack e arquitetura

- **Frontend:** React 19 + Vite 8 (minificador `oxc`), Zustand 5 (estado global), `@react-oauth/google` (login Google). Estilos com foco mobile-first (tap targets $\ge 44\text{px}$, safe-area-insets, touch ergonomia), `src/design-system.css` + `src/index.css`. Suporte a fórmulas matemáticas e expressões científicas via KaTeX (`katex/dist/katex.min.css`) com rolagem inercial touch. PWA completo (`public/sw.js`, `public/manifest.json`, atualização dinâmica via `PwaUpdateToast`).
- **Backend:** **Cloudflare Pages Functions** (roteamento por arquivo em `functions/`), runtime Workers (Web Crypto). Suporte a streaming Server-Sent Events (SSE) via `ReadableStream` para geração de cards em tempo real.
- **Banco:** **Cloudflare D1** (SQLite), binding `env.DB`. Schema versionado em `migrations/0001_initial_schema.sql` (9 tabelas e índices). Operações atômicas de cota diária (`INSERT ... ON CONFLICT DO UPDATE ... WHERE count < ?`).
- **IA:** OpenRouter (primário) → DeepSeek direto (fallback 1) → OpenRouter `tencent/hy3:free` (fallback 2). Timeouts granulares de 25s por provedor e streaming de tokens com extração progressiva de envelopes JSON.
- **Auth:** Google OAuth (fluxo `implicit`, access token validado na API userinfo) → JWT HS256 próprio (24 h) protegido exclusivamente em cookie `HttpOnly` + validação de sessão por `GET /api/auth/me` + rota dedicada de logout (`POST /api/auth/logout`).
- **Observabilidade & Manutenção:** logs JSON por request (`X-Request-Id`), Sentry via envelope HTTP manual (opcional), métricas de IA em D1 e rotina de limpeza periódica (`POST /api/admin/housekeeping`).
- **Hospedagem:** Cloudflare Pages (assets de `dist/` + Functions). Template de deploy e bindings em `wrangler.toml.example`.

```
Browser (React SPA) ──fetch /api/*──► Pages Functions ──► D1 (DB)
        │  localStorage (cache/offline)        │──► OpenRouter / DeepSeek (SSE Streaming)
        └─ Google OAuth (implicit)             └──► Google userinfo, Sentry
```

---

## 3. Estrutura de pastas e arquivos

```
index.html, vite.config.js, eslint.config.js, package.json, .env.example, wrangler.toml.example
migrations/        0001_initial_schema.sql (DDL completo do D1 com 9 tabelas e índices)
tests/             appCore.test.js, cardImportExport.test.js, stats.test.js, syncMerge.test.js (suite Vitest com 31 testes)
public/            favicon.svg, icons.svg, manifest.json, sw.js, termos.html, privacidade.html
src/
  main.jsx         entrada; GoogleOAuthProvider; KaTeX CSS; limpa localStorage legado; mock em DEV
  App.jsx          componente raiz pós-login (orquestra auth/me, modais, abas)
  LoginScreen.jsx  landing + login Google + "Acesso dev" por chave
  mockAuth.js      mock de fetch (/api/auth/login, /api/auth/me, /api/auth/logout, /api/generate com SSE) em DEV
  api/client.js    apiClient (fetch com retry/timeout) — usado por ActivationScreen/ContaModal
  store/useAppStore.js   Zustand global (user, plano, tema, navegação, stats, flags…)
  hooks/           useCards, useCloudSync, useGeneration, usePersist, useStats, useStudy, useWindowWidth, usePwaUpdate
  utils/           appCore.js (SRS, datas, filas, tema, safeHtml com KaTeX), syncMerge.js (fusão inteligente de sync), srsConfig.js, analytics.js, cardImportExport.js (CSV, Anki, pacote de baralhos), haptics.js (vibração táctil), speech.js (Text-to-Speech nativo)
  components/      FlashCard, CardFormModal, ArchivedCard, ModalBase, Icons
    account/       ActivationScreen, ContaModal
    layout/        Header, NavTabs
    tabs/          CardsTab, StudyTab
    stats/         StatsView, StatsRetentionKpis, StatsHeatmap, StatsWeeklySchedule
    study/         FocusMode
    ui/            ArchiveModal, DevLogPanel, SmartFilter, BalancaIcon, PwaUpdateToast
functions/
  _lib/            ai-metrics.js, entitlements.js (PLAN_LIMITS centralizado), rate-limit.js
  api/             activate, analytics, entitlements, flags, generate, observability, sync
    admin/         housekeeping.js (purga de rate limits e métricas antigas)
    auth/          login.js, logout.js, me.js, jwt-utils.js
    metrics/       ai, estimate, export, reset, summary
    v1/openapi.js  contrato OpenAPI v1 (JSON)
scripts/           generate_keys.mjs, metrics-queries.sql, docs-sync.mjs
docs/              SISTEMA.md (este), planejamento-melhorias.md, analytics-funnel.md
.agents/           skill documentador-sistema, hook docs-sync
```

Arquivos `_lib/*`, `analytics.js` e `observability.js` não são rotas (exportam só helpers); os demais exportam `onRequestGet/Post/Delete`.

---

## 4. Fluxos principais

### 4.1 Login (Google)
1. `LoginScreen` usa `useGoogleLogin({flow:'implicit'})` → access token.
2. `POST /api/auth/login {credential, loginMethod:'google'}` → API chama `https://www.googleapis.com/oauth2/v1/userinfo`; rejeita se `verified_email === false`.
3. Busca `users` por `google_id = ? OR email = ?`; se não existe, cria `user-<uuid>`.
4. Assina JWT (`sub`, `email`, `iat`, `exp`=+24 h) e responde `{token, user}` + `Set-Cookie: auth_token` (HttpOnly; Secure; SameSite=Strict; 86400 s).
5. Sessão no navegador é mantida estritamente via cookie `HttpOnly` e revalidada via `GET /api/auth/me`. `user_profile` em `localStorage` serve apenas para hidratação imediata de UI sem tela branca.

### 4.2 Login dev por chave de acesso
`loginMethod:'access_key'` (bloco "Acesso…" no rodapé do `LoginScreen`): a chave é comparada com a variável de ambiente segura `context.env.DEV_ACCESS_KEY`; exige linha em `activation_keys` com `type='dev'` **já vinculada** (`used_by`) a um usuário existente. Emite o JWT desse usuário e define o cookie `HttpOnly`.

### 4.3 Carga inicial (após autenticar) — `useCloudSync.js`
Ao inicializar, `App` consulta `GET /api/auth/me` para validar a sessão. O hook `useCloudSync` orquestra: `GET /api/sync` (estado em nuvem mesclado com dados locais via `mergeAppState`) → `GET /api/activate` (plano, cotas via `PLAN_LIMITS`, uso, `srsConfig`; abre `ActivationScreen` se `!hasKey` ou `type==='free'`) → `GET /api/flags` → `GET /api/metrics/estimate` (a cada 60 s) → se `can_access_beta`: `GET /api/metrics/summary` (a cada 60 s).

### 4.4 Ativação de chave
`ActivationScreen`/`ContaModal` → `POST /api/activate {key}` (normaliza para maiúsculas; formato `XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX`) → vincula (`used_by`, `activated_at`). Se a conta possuía uma chave expirada (> 365 dias), desvincula a chave anterior automaticamente (`used_by = NULL, type = 'expired'`) antes de associar a nova, evitando erro 409 Conflict. Eventos: `activation_success`; se `paid`, `paid_conversion` (uma vez). Front guarda `keyType`, `genExpiresAt`, `activatedKey` em `localStorage`. "Excluir chave" (`DELETE /api/activate`, com 2 confirmações) é **irreversível**.

### 4.5 Geração de cards por IA e Streaming SSE
`useGeneration.handleGenerate` → `POST /api/generate {payload, subject, subcats, sourceType, stream: true}` (timeout 90 s no cliente; envia cookie HttpOnly e header `Authorization: Bearer <authToken>`).
1. **Pré-reserva Atômica:** Executa `INSERT INTO generation_log (user_id, log_date, count) VALUES (?, ?, 1) ON CONFLICT(user_id, log_date) DO UPDATE SET count = count + 1 WHERE count < ?`. Se o limite diário foi atingido, rejeita imediatamente com 429 antes de invocar a IA.
2. **Streaming em Tempo Real (SSE):** Se `stream: true`, conecta com `stream: true` no provedor upstream e varre tokens acumulados buscando blocos JSON `{ ... }` balanceados. Conforme cada card fecha sua sintaxe, emite evento `data: {"type":"card","card":...}`. O frontend consome via `ReadableStream` e renderiza os cards gerados instantaneamente na tela (<3s de latência percebida).
3. **Resiliência e Estorno:** Se ocorrer timeout (25s), erro de upstream ou se 0 cards forem extraídos, `refundQuota()` estorna atomicamente a contagem reservada.

### 4.6 Estudo / SRS
`StudyTab` filtra pool (matéria/sub/desempenho; modos `due` [rótulo "A Revisar" / badge "Pendentes"], `flagged`, `all`; quantidade 20/…/todos) → `buildQueue` → `FocusMode` (virar com Espaço/`f`; avaliar com 4 botões com prévia dinâmica de dias).
- **Gestos de Toque Mobile:** Suporte nativo a gestos touch com uma mão (arrastar para cima para virar o card; arrastar para a esquerda no verso para marcar "Errei"; arrastar para a direita no verso para marcar "Fácil").
- **Leitura em Voz Alta (Text-to-Speech):** Botão de áudio (`src/utils/speech.js`) integrado com a Web Speech API (`pt-BR`), limpando tags HTML e fórmulas KaTeX para pronúncia limpa. Também disponível diretamente em cada `FlashCard`.
- **Feedback Háptico (`src/utils/haptics.js`):** Vibração sutil no smartphone via `navigator.vibrate` com padrões distintos para virar o card, marcar acerto/erro, e celebrar a conclusão da sessão.
- **Modo Simulado / Cronômetro Opcional:** Alternador de timer regressivo (30s ou 60s por card) com barra visual e virada automática ao esgotar o tempo.
- **Desfazer Avaliação:** Botão "↩ Desfazer (Z)" e atalho `Z` que reverte a última avaliação através de `revertCard`, reabrindo o card anterior e decrementando a contagem de revisões do dia. Ao fim, `lastFails` recebe ids avaliados como `fail`/`hard`.

### 4.7 Persistência e sincronização inteligente
`usePersist.persist(overrides)`: mescla em `dataRef`, **debounce 800 ms**, grava `localStorage[flashcards-v1]` e `POST /api/sync` com o estado inteiro (retry exponencial 3×, só em 5xx/erro de rede; não em 401/403). Gerencia estado reativo de sincronização (`syncStatus`: `synced`, `syncing`, `error`, `offline`), exibido no `Header` com suporte a reconexão automática e sincronização manual forçada (`triggerManualSync`).
- **Resolução de Conflitos Inteligente (`syncMerge.js`):** Na sincronização entre múltiplos dispositivos, o sistema mescla os estados card a card preservando o histórico de maior intervalo, maior repetição e última revisão mais recente, une tags livres de forma desduplicada e funde o heatmap diário sem sobrescrita cega.
- **Pacotes de Baralho Intercambiáveis (`cardImportExport.js`):** Permite exportar e importar baralhos específicos por disciplina em JSON estruturado (`exportDeckPackage` / `parseDeckPackage`) para compartilhamento entre estudantes.

### 4.8 Estatísticas
`useStats` deriva KPIs (pendentes, novos, aprendendo, dominados, maduros, taxa de erro por matéria/submatéria, 7 dias, retenção 30 d). `StatsView` é composto por subcomponentes desacoplados:
- `StatsRetentionKpis`: Total, A Revisar, Dominados, Maduros, meta diária e gráfico Donut.
- `StatsHeatmap`: Mapa de calor dos últimos 90 dias com células SVG responsivas.
- `StatsWeeklySchedule`: Projeção semanal SRS e agenda manual.

### 4.9 Backup e Importação / Exportação
`ContaModal`: exporta backup completo em JSON `{version:"1.9", exportedAt, cards, archived}`, exporta cards em CSV (RFC 4180 com BOM para compatibilidade com Excel) e exporta em formato compatível com Anki (TSV delimitado por tabulação com quebras em `<br>`). Importa tanto backups JSON quanto arquivos externos em `.csv`, `.tsv` e `.txt` com autodetecção de delimitadores (vírgula, ponto-e-vírgula ou tab) e mapeamento posicional ou por cabeçalhos (`cardImportExport.js`), adicionando os cards importados à base existente.

### 4.10 Logout
Frontend dispara `POST /api/auth/logout` com `credentials: "include"`, fazendo o servidor responder com cookie expirado (`Set-Cookie: auth_token=; Max-Age=0`). Em seguida, o cliente remove `user_profile`, `keyType`, `genExpiresAt`, `activatedKey`, `activation_skipped` do `localStorage` e zera o store global do Zustand.

### 4.11 Limpeza Automática (*Housekeeping*)
`POST /api/admin/housekeeping` (protegido por `x-admin-secret` ou perfil `dev`): purga registros de `rate_limit_counters` com mais de 24 horas, `ai_request_metrics` com mais de 60 dias e `analytics_events` com mais de 90 dias, prevenindo crescimento descontrolado do banco D1.

---

## 5. Frontend

### 5.1 Store (`src/store/useAppStore.js`, Zustand)
Grupos: Auth (`user` ← `user_profile`, `checkingAuth`, `authToken` em memória); Plano (`keyType`, `genUsedToday`, `genLimit`, `planLimits`, `genExpiresAt`, `activatedKey`, `showActivation`); Tema (`dark` ∈ `light|dark|amoled`, chave `theme_preference`); Navegação/modais (`activeTab` ∈ `cards|estudar|stats`, `showArchive`, `showConta`, `showManualCreate`, `editingCard`); Sincronização (`syncStatus` ∈ `synced|syncing|error|offline`, `lastSyncAt`); Stats (`streak`, `dailyGoal`=20, `lastFails`, `statsActivityByDay`, `statsLastGoalEdit`, `revisoes`); legado (`caderno` — sem UI, reenviado intacto no sync); telemetria/dev (`featureFlags`, `analyticsConsent`, `aiEstimate`, `aiOpsSummary`, `devLogs`).

### 5.2 Hooks
- `useCards(initialCards, initialArchived, persist)`: arquivar individual/lote (`archiveCard`, `archiveCards`), restaurar, excluir arquivado/lote (`deleteArchived`, `deleteCards`), limpar arquivo (com `confirm`), atualizar/criar, mudar matéria individual/lote (`changeMateria`, `changeMateriaBatch`), `handleRate`, `revertCard` (reverte card ao snapshot anterior para desfazer avaliação).
- `useCloudSync`: orquestração centralizada de sincronização em nuvem, status de ativação, limites de cota, flags e telemetria de IA.
- `useStudy`: matéria/sub/filtro, `studyPool`, `studyDue`, `handleSessionEnd`.
- `useGeneration`: suporte a streaming em tempo real SSE (`streamingCards`) com fallback para JSON tradicional e injeção de `credentials: "include"`.
- `usePersist`: gerencia debounce (800ms), detecta eventos `online`/`offline`, atualiza `syncStatus` e expõe `triggerManualSync`.
- `useStats`: ver §4.8. `useWindowWidth`: breakpoint mobile < 768 px.
- `usePwaUpdate`: monitora atualizações do Service Worker (`reg.waiting`, `updatefound`, `controllerchange`) e expõe `showReload`, `updateApp` e `dismissUpdate`.

### 5.3 Utilitários
- `utils/appCore.js`: `SK="flashcards-v1"`, `RATINGS`, `FILTER_OPTIONS`, datas locais `YYYY-MM-DD`, `isDue`, `isMastered`, `isMature`, `calculateSrsSchedule`, `calculateNextReview` (SM-2 progressivo com `easeFactor`), `getNextDays`, `errRate`, `buildQueue`, `safeHtml` (escapa HTML; `**negrito**`/`*itálico*`, fórmulas matemáticas KaTeX inline `$formula$` e bloco `$$formula$$`), `mkC` (paleta por tema), `store` (wrapper de `localStorage`).
- `utils/cardImportExport.js`: funções puras `escapeCsvField`, `exportCardsToCsv`, `exportCardsToAnki`, `parseCardsFromText` (leitor flexível de CSV, TSV e formato Anki com suporte a tags), `exportDeckPackage`, `parseDeckPackage` (pacote JSON de baralho intercambiável), `downloadFile`.
- `utils/speech.js`: sintetizador de voz nativo Web Speech API (`speakText`, `stopSpeech`, `isSpeaking`, `cleanTextForSpeech`) com sanitização de tags HTML e fórmulas KaTeX para pronúncia em `pt-BR`.
- `utils/haptics.js`: acionamento de vibração tátil no celular via `navigator.vibrate` com padrões específicos para acertos, erros, viradas e conclusão de sessões.
- `utils/syncMerge.js`: fusão inteligente de dados com preservação e desduplicação de `tags`.
- `utils/srsConfig.js`: store Zustand com intervalos/limiares; sobrescrito pelo servidor via `initSrsConfig` (`srsConfig` de `GET /api/activate`).
- `utils/analytics.js`: lê/grava consentimento (`localStorage` + cookie `analytics_consent`, 1 ano, SameSite=Lax).

### 5.4 Componentes principais
`App.jsx` (orquestrador principal), `CardsTab` (geração de cards, filtros `SmartFilter`, filtro por `#tags`, paginação, criação manual, modo de seleção em massa, barra flutuante de ações em lote e modal para mover matéria em lote), `StudyTab`, `FocusMode` (com suporte a leitura em voz alta TTS, gestos touch de swipe para virar/avaliar, vibração háptica, modo simulado cronometrado 30s/60s, histórico de sessão, botão e atalho `Z` para desfazer avaliação), `StatsView` (com defensiva em `byKey`/`counts`), `FlashCard` (flip 3D, checkbox de seleção em massa, botão de áudio TTS, badges de `#tags`, flags e citações), `CardFormModal` (com barra de formatação rápida para Negrito, Itálico, KaTeX `$fx$`, Marca-texto e Listas, além de campo para tags livres), `ArchiveModal`/`ArchivedCard`, `ContaModal` (plano, ativar/excluir chave, configuração de meta diária de cards, ativação de lembrete diário PWA, compartilhamento de baralho por disciplina, backup/exportação JSON, CSV e Anki, importação universal, logout), `ActivationScreen`, `Header` (indicador visual de meta diária `🎯 {todayReviewed}/{dailyGoal}`, status de sincronização na nuvem com trigger manual, selo Beta), `NavTabs`, `DevLogPanel`, `PwaUpdateToast` (toast flutuante de aviso de nova versão do PWA com atualização em 1 clique).

### 5.5 Estado persistido no cliente (`localStorage`)
`authToken`, `keyType`, `genExpiresAt`, `activatedKey`, `theme_preference`, `analytics_consent`, `flashcards-v1` (JSON do estado inteiro), `activation_skipped` (apenas limpo no logout). `main.jsx` remove `user_editais` e `user_resumos` (legado).
Formato do estado sincronizado: `{cards, archived, streak, dark, dailyGoal, lastFails, statsActivityByDay, statsLastGoalEdit, revisoes, caderno}`.
Card: `{id, front, back, citation, materia, submateria, createdAt, repetitions, interval, nextReview, reviewHistory[≤50 {date,key}], flagged, archivedAt?}`.

### 5.6 PWA / SW
`public/sw.js` (cache `efc-v3`): precache `/`, `/favicon.svg`, `/icons.svg`; `/api/*` nunca passa pelo SW; navegação network-first com fallback ao cache; estáticos cache-first. O Service Worker escuta evento `message` para `SKIP_WAITING`, permitindo transição imediata para novas versões via `usePwaUpdate` / `PwaUpdateToast`. O registro é feito em script inline do `index.html` (`/sw.js` no evento `load`); em `localhost`/`127.0.0.1` o SW é desregistrado e os caches são apagados.

---

## 6. Backend

Convenções: respostas via `trackedJson` (JSON UTF-8, `Cache-Control: no-store`, `X-Request-Id`); erros inesperados → 500 `{error}` + log + Sentry. Auth do usuário: cookie `auth_token` **ou** `Authorization: Bearer <jwt>` (`getUserIdFromRequest`). "Admin" = header `x-admin-secret`.

| Método & rota | Auth | Entrada | Saída | Erros |
|---|---|---|---|---|
| `POST /api/auth/login` | pública | `{credential, loginMethod:'google'\|'access_key'}` | `{token, user{id,email,name,google_id}}` + cookie | 400 sem credencial; 401 token Google inválido/chave inválida; 403 chave não-dev; 404 chave/usuário ausente; 409 chave dev sem vínculo; 500 sem `JWT_SECRET` |
| `GET /api/auth/me` | usuário | — | `{user{id,email,name,google_id}}` | 401 cookie HttpOnly ausente/inválido; 404 usuário não encontrado |
| `POST /api/auth/logout` | pública/usuário | — | `{success:true}` + `Set-Cookie: auth_token=; Max-Age=0` | — |
| `GET /api/sync` | usuário | — | estado JSON do usuário ou `{cards:[],archived:[]}`; registra `first_session` (1×) | 401 |
| `POST /api/sync` | usuário | objeto JSON ≤ 5 MB (por `length` do texto) | `{success:true}` | 401; 400 JSON inválido/não-objeto; 413 |
| `GET /api/activate` | usuário | — | `{hasKey,type,limit,planLimits,usedToday,expiresAt,expired,srsConfig}`; preenche `activated_at` se nulo | 401 |
| `POST /api/activate` | usuário | `{key}` | `{success,type,limit,expiresAt}` (ou `alreadyLinked:true`) | 400 formato; 404 chave inexistente; 409 já usada por outra conta / conta tem chave ativa (chaves expiradas são desvinculadas automaticamente) |
| `DELETE /api/activate` | usuário | — | `{success:true}`; chave vira `type='deleted'`, `used_by`/`activated_at` nulos | 401; 404 sem chave |
| `POST /api/generate` | usuário | `{payload≤12000, subject, subcats[], sourceType:'raw_input'\|'explanation_bundle', stream?:boolean}` | array JSON ou SSE `text/event-stream` com eventos `type:'card'\|'done'\|'error'` + headers `X-RateLimit-*` | 401; 429 (rate limit em `enforce` ou cota diária); 400 texto longo / erro upstream; 502 JSON inválido da IA |
| `POST /api/admin/housekeeping` | admin (`x-admin-secret` ou `dev`) | — | `{success:true, purged:{rateLimitCounters, aiMetrics, analyticsEvents}}` | 401 não autorizado |
| `GET /api/flags` | usuário | — | `{hasKey,keyType,flags,defaultsFromKeyType,overrideCount}` | 401 |
| `POST /api/flags` | usuário + admin (`FEATURE_FLAGS_ADMIN_SECRET`) | `{userId, flagName(^[a-z0-9_]{3,64}$), enabled}` | `{success,…}` (upsert em `user_feature_flags`) | 401; 503 sem secret; 403; 400 |
| `GET /api/entitlements` | usuário | — | `{userId, shadowMode, keyPlan, enforcedPlan, simulatedPlan, entitlementsEnforced, entitlementsSimulated, overrides, differences}` | 401 |
| `POST /api/entitlements` | usuário + admin (`ENTITLEMENTS_ADMIN_SECRET`) | `{userId, entitlementKey(^[a-z0-9_]{3,80}$), entitlementValue}` ou `{…, remove:true}` | `{success, removed, snapshot}` | 401; 403 (inclusive secret ausente); 400 |
| `GET /api/metrics/estimate` | usuário | — | p50/p90/avg de `generate` (janela 24 h) | 401 |
| `GET /api/metrics/summary?windowHours=` | usuário | — | endpoints, providers, `errorBuckets` | 401 |
| `POST /api/metrics/reset?windowHours=` | usuário | — | `{ok:true}`; apaga **as métricas do próprio usuário** (1 h–30 d, padrão 24 h) | 401 |
| `GET /api/metrics/ai?windowHours=` | admin (`AI_METRICS_ADMIN_SECRET` ou `FEATURE_FLAGS_ADMIN_SECRET`) | — | resumo + `recentErrors` (20) | 503 sem secret; 403 |
| `GET /api/metrics/export?windowHours=&provider=&limit=` | admin (idem) | `limit` máx 5000 (padrão 1000) | CSV `ai_metrics_<ts>.csv` | 503; 403 |
| `GET /api/v1/openapi` | pública | — | contrato OpenAPI 3 (JSON) | — |

### Libs compartilhadas
- `functions/api/auth/jwt-utils.js`: `signJWT`/`verifyJWT` (HS256 Web Crypto, checa `exp`), `getUserIdFromRequest`, `buildAuthCookie`, `buildLogoutCookie`.
- `functions/api/observability.js`: `createRequestTrace`, `trackedJson`, `captureException` (Sentry envelope em `waitUntil`).
- `functions/api/analytics.js`: `trackEvent`/`trackEventOnce`; só grava com cookie `analytics_consent=granted`; falhas silenciosas.
- `functions/_lib/rate-limit.js`: `evaluateRateLimit` (§8.4).
- `functions/_lib/entitlements.js`: `resolveUserEntitlements`, overrides (§8.5).
- `functions/_lib/ai-metrics.js`: `recordAiRequestMetric`, `getAiEstimateSummary`, `getAiOperationsSummary` (p50/p90 por interpolação linear).

---

## 7. Modelo de dados (D1)

**Criadas automaticamente** (`CREATE TABLE IF NOT EXISTS`, memoizadas por isolate):

| Tabela | Campos | Notas |
|---|---|---|
| `analytics_events` | `id` PK, `user_id`, `event_name`, `event_ts`, `once_key`, `metadata`(JSON) | índices `(user_id,event_name,event_ts)` e único `once_key` |
| `user_feature_flags` | `user_id`, `flag_name`, `enabled`(0/1), `updated_at` | PK `(user_id,flag_name)` |
| `user_entitlement_overrides` | `user_id`, `entitlement_key`, `entitlement_value`(texto), `updated_at` | PK `(user_id,entitlement_key)`; valores `"true"/"false"/"null"/número/texto` |
| `rate_limit_counters` | `scope`(`user`/`ip`), `scope_id`, `endpoint`, `window_start`(ms), `request_count`, `updated_at` | PK composta; nunca limpa |
| `ai_request_metrics` | `id`, `endpoint`, `status`, `user_id`, `key_type`, `mode`, `request_id`, `duration_ms`, `provider_final`, `providers_json`, `error_code`, `error_message`, `created_at` | índices por `created_at`, `(endpoint,created_at DESC)`, `provider_final` |

**Pré-existentes (sem DDL no repositório; inferidas do uso):**

| Tabela | Campos usados |
|---|---|
| `users` | `id` (`user-<uuid>`), `email`, `name`, `google_id`, `created_at`, `updated_at` |
| `activation_keys` | `key` (PK), `type` (`free\|paid\|test\|dev\|deleted`), `used_by`, `activated_at` |
| `generation_log` | `user_id`, `log_date` (`YYYY-MM-DD`, fuso America/Sao_Paulo), `count`; chave única `(user_id, log_date)` (exigida pelo `ON CONFLICT`) |
| `app_state` | `id` (`state-<userId>`), `data` (JSON do estado inteiro) |

Chaves são geradas por `scripts/generate_keys.mjs` (alfabeto sem `I,O,0,1`; 6 blocos × 5) e inseridas manualmente no console D1 (`INSERT OR IGNORE INTO activation_keys (key,type)…`).

---

## 8. Regras de negócio

### 8.1 Planos, limites e expiração
- Limite diário de gerações: **centralizado** em `PLAN_LIMITS` (`functions/_lib/entitlements.js`): `dev: null` (ilimitado), `test: 50`, `paid: 30`, `free: 3`. Servido dinamicamente via `GET /api/activate` (`planLimits`) e consumido pelo store Zustand no frontend.
- Chaves `paid`/`test` expiram 365 dias após `activated_at`; expirada = tratada como `free` (limite 3, `hasKey:false`).
- Contagem diária no fuso `America/Sao_Paulo` com pré-reserva atômica diretamente no D1 (`count = count + 1 WHERE count < ?`); `dev` não é contado; falhas ou 0 cards acionam estorno (`refundQuota()`).
- Uma conta só pode ter **uma** chave; uma chave só pode pertencer a **uma** conta.

### 8.2 SRS (SM-2 progressivo)
O sistema utiliza um algoritmo de repetição espaçada baseado no **SuperMemo SM-2 simplificado e progressivo**:
- **Repetições e Facilidade**: cada card armazena `repetitions` (acertos consecutivos sem erro, padrão 0), `interval` (dias até a próxima revisão) e `easeFactor` (multiplicador de facilidade, padrão 2.5, min 1.3, max 3.0).
- **Avaliação (`calculateNextReview` / `calculateSrsSchedule`)**:
  - `fail` (Errei!): `repetitions = 0`, `interval = 1` dia, `easeFactor` penalizado em -0.2 (mínimo 1.3).
  - `hard` (Difícil): `easeFactor` reduz em -0.15; se `reps === 0` → 1 dia (`reps = 1`); se `reps === 1` → 2 dias (`reps = 2`); se `reps >= 2` → avanço lento `max(interval + 1, round(interval * 1.2))` e `reps++`.
  - `good` (Média): se `reps === 0` → 2 dias (`reps = 1`); se `reps === 1` → 5 dias (`reps = 2`); se `reps >= 2` → `round(interval * easeFactor)` e `reps++`.
  - `easy` (Fácil): `easeFactor` bonificado em +0.15 (máx 3.0); se `reps === 0` → 4 dias (`reps = 1`); se `reps === 1` → 8 dias (`reps = 2`); se `reps >= 2` → `round(interval * easeFactor * 1.3)` e `reps++`.
  - Teto máximo de intervalo configurado em 365 dias.
  - `nextReview` = data local atual + dias calculados; `reviewHistory` guarda as últimas 50 avaliações `{date, key}`.
- **Classificação**:
  - `isDue`: sem `nextReview` ou `nextReview <= hoje` (cards disponíveis na fila "A Revisar").
  - **Dominado**: ≥ 3 avaliações "easy" no histórico (`isMastered`).
  - **Maduro**: `interval >= 21` dias (`isMature`). Com a progressão do SM-2, cards consolidados atingem o status de "Maduro" a partir da 3ª ou 4ª repetição consecutiva (ex.: 2d → 5d → 13d → 33d).
  - `errRate` = `(fail + hard) / histórico`.
- Fila de estudo (`buildQueue`): agrupa por faixa de taxa de erro (0.1), da pior para a melhor, embaralhando dentro da faixa.
- Retenção 30 d: % de `good|easy` nas revisões dos últimos 30 dias (null se < 5 revisões).

### 8.3 Streak e meta diária
Meta padrão 20 (1–300). Só pode ser alterada **1× por dia** (`statsLastGoalEdit`); "Zerar estatísticas" (2 confirmações) libera de novo e limpa histórico SRS dos cards, heatmap e streak. Streak incrementa ao atingir a meta pela 1ª vez no dia (continua se `lastDate` = ontem; senão recomeça em 1; zera se o último dia não é hoje nem ontem).

### 8.4 Rate limit (`evaluateRateLimit`)
Aplicado só em `generate`. Janela padrão 60 s; limite por usuário por plano `free 20 / paid 80 / test 120 / dev ∞`; limite por IP 200 (configurável). Modo `monitor` (padrão) **não bloqueia**, só envia headers `X-RateLimit-*`; `enforce` devolve 429. `dev` tem bypass total. Contadores via `INSERT … ON CONFLICT DO UPDATE`.

### 8.5 Entitlements e feature flags
- Flags por plano: `can_access_generate` (todos true), `can_access_beta` (`test`,`dev`), `can_manage_flags` (`dev`); overrides por usuário em `user_feature_flags`. O front usa `can_access_beta` para o selo Beta e o resumo de IA (fallback: `keyType` dev/test).
- Entitlements (`can_access_generate`, `can_access_beta`, `can_access_priority_models`, `generate_daily_limit`) + overrides; centralizados em `functions/_lib/entitlements.js`.

### 8.6 Geração por IA e Streaming
Prompt único `PROMPT_GERAL` (atomicidade, sem numeração de artigos na frente, sem perguntas sim/não, respostas curtas, retorno JSON puro; `[]` se conteúdo irrelevante). Aceita aliases de campos (`pergunta/front`, `resposta/verso/back`, `fundamentacao/base_legal`) e envelope `{cards:[…]}`; descarta itens sem os 3 campos; deduplica por `frente|verso_resposta` normalizados (mantém a fundamentação mais longa). Quando solicitado via `stream: true`, emite eventos Server-Sent Events (`type: "card"`) progressivamente conforme cada card fecha seu envelope JSON `{ ... }`. Se todos os itens são inválidos → 502; `[]` explícito → 200 vazio (cliente mostra "Texto insuficiente").

### 8.7 Privacidade / consentimento
Analytics do servidor só grava com `analytics_consent=granted`. Eventos: `activation_success`, `first_session` (once), `card_generation`, `card_generation_stream`, `paid_conversion` (once). Funil em `docs/analytics-funnel.md`. Termos e privacidade em `public/termos.html` / `privacidade.html`.

### 8.8 Renderização Matemática (KaTeX)
O sistema suporta fórmulas matemáticas TeX delimitadas por `$inline$` e `$$display$$`. As expressões são processadas na sanitização `safeHtml` e convertidas via KaTeX em elementos HTML encapsulados em contêineres `.katex-display-wrapper` e `.katex-inline-wrapper` (`overflow-x: auto`, `-webkit-overflow-scrolling: touch`), garantindo que fórmulas extensas possam ser deslizadas horizontalmente com o polegar sem distorcer o layout no smartphone.

### 8.9 Diretrizes Móveis (Mobile-First)
- Áreas de toque interativas com tamanho mínimo de $44\times 44\text{px}$ (`.btn-mobile-touch`).
- Zona do polegar respeitando `env(safe-area-inset-bottom)` (`.safe-bottom-bar`).
- Tipografia fluida com `clamp()` e contêineres de rolagem horizontal inercial.
- Carregamento progressivo de flashcards com esqueleto animado (`.skeleton-box` com shimmer).

---

## 9. Integrações externas

- **Google OAuth** (`@react-oauth/google`, implicit flow; validação via `oauth2/v1/userinfo`).
- **OpenRouter** (`deepseek/deepseek-v4-flash`; fallback `tencent/hy3:free`) e **DeepSeek** (`deepseek-chat`). Sem timeout por provedor no servidor.
- **Sentry** (opcional, envelope manual via `SENTRY_DSN`).
- **Analytics** próprio em D1 (sem terceiros).
- Notificações do navegador (Notification API) para lembrete de revisão.

---

## 10. Variáveis de ambiente (nomes apenas)

| Variável | Obrigatória? | Efeito |
|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Sim (build/front) | Client ID do Google OAuth |
| `JWT_SECRET` | **Sim** (servidor) | Assina/verifica JWT; sem ele login → 500 e todas as rotas autenticadas → 401 |
| `DEV_ACCESS_KEY` | Para acesso dev | Chave secreta de login dev; sem ela `loginMethod:'access_key'` retorna 503 |
| `DB` (binding D1) | **Sim** | Banco D1 |
| `OPENROUTER_API_KEY` | Recomendada | Provedor primário e fallback 2 |
| `DEEPSEEK_API_KEY` | Recomendada | Fallback 1 |
| `FEATURE_FLAGS_ADMIN_SECRET` | Para admin de flags | `POST /api/flags`; também aceito como fallback em métricas admin |
| `ENTITLEMENTS_ADMIN_SECRET` | Para admin de entitlements | `POST /api/entitlements` (ausente → 403) |
| `AI_METRICS_ADMIN_SECRET` | Opcional | `GET /api/metrics/ai` e `/export` |
| `ENTITLEMENTS_SHADOW_MODE` | Opcional | `"0"` desliga o flag `shadowMode` (informativo) |
| `RATE_LIMIT_MODE` | Opcional | `monitor` (padrão) ou `enforce` |
| `RATE_LIMIT_GENERATE_WINDOW_SECONDS` | Opcional | Janela (padrão 60) |
| `RATE_LIMIT_GENERATE_IP_LIMIT` | Opcional | Limite por IP (padrão 200) |
| `SENTRY_DSN` | Opcional | Habilita envio de erros |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY` | **Não usadas** | Listadas em `.env.example`, sem uso no código atual |

Segredos locais ficam em `.env`/`.dev.vars` (ignorados pelo git). Nunca documentar valores.

---

## 11. Build, execução local, deploy e scripts

- `npm run dev` (Vite; em DEV `mockAuth.js` intercepta `/api/auth/login` e `/api/generate`), `npm run build` (→ `dist/`, chunks com nomes hash), `npm run lint`, `npm test` (suite de testes unitários com Vitest em `tests/`), `npm run preview`.
- Functions rodam via Cloudflare Pages; migrations versionadas em `migrations/0001_initial_schema.sql` e template de configuração em `wrangler.toml.example` (binding `env.DB`).
- `node scripts/generate_keys.mjs --type paid|test|dev|free --count N` → imprime chaves e `INSERT`s para o D1.
- `scripts/metrics-queries.sql`: consultas operacionais sobre `ai_request_metrics`.
- `scripts/*.py`, `scripts/check_auth.cjs`: scratch pessoal (paths absolutos de outra máquina; puppeteer não está nas dependências); ignorados no `.gitignore`.
- Sincronia docs: `node .agents/scripts/docs-sync.mjs --check` / `--mark` (hook Stop).

---

## 12. Descobertas e pontos de atenção

**Segurança**
1. *(Resolvido)* A chave dev fixa foi removida do código-fonte e migrada para a variável de ambiente `DEV_ACCESS_KEY` no Cloudflare Pages/`.dev.vars`. O `mockAuth.js` foi desvinculado de segredos reais e seu mock de `/api/generate` corrigido para JSON.
2. O JWT é devolvido no corpo e guardado em `localStorage`, anulando parte da proteção do cookie HttpOnly; o front ainda envia `Authorization: Bearer` (período de "migração").
3. *(Resolvido)* Criado endpoint dedicado `POST /api/auth/logout` que executa `buildLogoutCookie` e remove o cookie `auth_token` com `Max-Age=0`, garantindo encerramento de sessão seguro.
4. Login Google valida só o access token via userinfo (não confere `aud`/client id).
5. `POST /api/flags`/`entitlements` exigem usuário logado **e** secret; `entitlements` retorna 403 se o secret não está configurado.
6. `POST /api/metrics/reset` e `GET /api/metrics/summary` estão abertos a qualquer usuário autenticado (reset só afeta as métricas dele).

**Consistência / bugs prováveis**
7. *(Resolvido)* `isMature` exigia `interval >= 21`, o que era inalcançável com intervalos fixos de até 7 dias. Resolvido com a migração para o SM-2 progressivo em `src/utils/appCore.js` (cards ultrapassam 21 dias a partir da 3ª/4ª repetição consecutiva).
8. *(Resolvido)* Chave `paid`/`test` expirada: `POST /api/activate` agora identifica chaves expiradas (> 365 dias) vinculadas ao usuário e as desvincula automaticamente (`used_by = NULL, type = 'expired'`), liberando a ativação da nova chave sem retornar conflito 409.
9. Limites por plano estão duplicados em ≥ 5 lugares (backend e front) — risco de divergência. Entitlements existe mas não é a fonte da verdade.
10. `sync` é substituição total sem versionamento: dois dispositivos editando podem sobrescrever um ao outro; limite de 5 MB é medido em caracteres, não bytes.
11. Contador de gerações é lido antes e incrementado depois da chamada à IA (requisições concorrentes podem ultrapassar o limite).
12. *(Resolvido)* O mock de `/api/generate` em `src/mockAuth.js` retornava texto puro incompatível com o parser JSON do frontend; corrigido para responder array JSON válido no padrão do sistema.
13. `user` (Zustand) não é restaurado após reload (`null` até novo login), mas `authToken` sim; `ContaModal` pode receber `user=null`.
14. *(Resolvido)* `usePersist` agora rastreia `syncStatus` (`synced`, `syncing`, `error`, `offline`), escuta eventos de rede da janela e expõe `triggerManualSync`, conectado a um botão e ícone dinâmico no `Header` para feedback visual e retentativa manual imediata.
15. `rate_limit_counters` e `ai_request_metrics` crescem sem rotina de limpeza (há apenas exemplo comentado em `scripts/metrics-queries.sql`).
16. *(Resolvido)* Criado script de migração versionado `migrations/0001_initial_schema.sql` com o DDL completo de todas as 9 tabelas e índices, além de `wrangler.toml.example` documentando os bindings para Cloudflare Pages/D1.
17. *(Resolvido)* O Service Worker agora suporta transição imediata para novas versões com listener de mensagem `SKIP_WAITING`, hook `usePwaUpdate` e toast visual `PwaUpdateToast` para atualização com 1 clique.
18. *(Resolvido)* Erro `Uncaught TypeError: Cannot read properties of undefined (reading 'fail')` na aba Estatísticas: `useStats.js` retornava `counts` enquanto `StatsView.jsx` lia `d.byKey[r.key]`. Resolvido padronizando o retorno de `byKey: counts` no hook `useStats.js` e adicionando encadeamento opcional defensivo (`d.byKey?.[r.key] ?? d.counts?.[r.key]`), com teste unitário automatizado em `tests/stats.test.js`.

**Divergências em documentos antigos (o código vence)**
- `README-DEV.md`: cita **billing/Stripe** (`functions/_lib/billing.js`, `api/billing/*`, tabelas `billing_*`, variáveis `STRIPE_*`/`BILLING_*`) — **removido**; cita scripts `npm run test:flags|billing|entitlements|ratelimit|metrics` e `scripts/*-smoke.mjs` — **inexistentes**; diz que a IA prioriza Groq/Mistral — o código usa OpenRouter → DeepSeek → OpenRouter HY3; lista `ENTITLEMENTS_*`/`BILLING_*` etc.
- `docs/file-index.md`: desatualizado (usar este documento). `docs/analytics-funnel.md` continua válido como consulta SQL do funil.
- `.env.example` lista `GEMINI/GROQ/MISTRAL_API_KEY`, sem uso.
- `GET /api/metrics/export` e `/api/metrics/reset` não constam no OpenAPI (`functions/api/v1/openapi.js`) nem nos docs antigos.

---

## 13. Histórico de mudanças

| Data | Mudança | Arquivos |
|---|---|---|
| 2026-10-24 | Correção de bug em Estatísticas (byKey/fail) + Implementação do Pacote de Novas Funcionalidades 2.0: Leitura em voz alta (TTS Web Speech API) e vibração háptica (navigator.vibrate) no FocusMode e FlashCard; gestos touch (swipe horizontal para avaliar e vertical para virar) e modo simulado cronometrado no FocusMode; barra de atalhos de formatação rápida (Markdown e KaTeX) e suporte a tags no CardFormModal; filtragem por tags no CardsTab; indicador de meta diária no Header; compartilhamento/exportação de baralhos por disciplina (JSON) e lembretes de estudo PWA no ContaModal; união de tags em syncMerge; suite com 31 testes unitários passando. | `src/utils/haptics.js`, `src/utils/speech.js`, `src/components/study/FocusMode.jsx`, `src/components/FlashCard.jsx`, `src/components/CardFormModal.jsx`, `src/components/tabs/CardsTab.jsx`, `src/components/layout/Header.jsx`, `src/components/account/ContaModal.jsx`, `src/components/stats/StatsView.jsx`, `src/hooks/useStats.js`, `src/utils/cardImportExport.js`, `src/utils/syncMerge.js`, `src/App.jsx`, `tests/stats.test.js`, `tests/cardImportExport.test.js`, `docs/SISTEMA.md` |
| 2026-10-24 | Implementação do segundo pacote de 5 melhorias: ações em massa na aba Flashcards (modo de seleção, mover matéria, arquivar e excluir em lote); importação e exportação flexível CSV (RFC 4180) e Anki TSV em `cardImportExport.js` e `ContaModal`; notificação automática de atualização do PWA (`usePwaUpdate`, `PwaUpdateToast`, `sw.js`); script de migração DDL completo em `migrations/0001_initial_schema.sql` e `wrangler.toml.example`; suite de testes unitários com Vitest (`npm test`). | `src/components/tabs/CardsTab.jsx`, `src/components/FlashCard.jsx`, `src/hooks/useCards.js`, `src/utils/cardImportExport.js`, `src/components/account/ContaModal.jsx`, `src/hooks/usePwaUpdate.js`, `src/components/ui/PwaUpdateToast.jsx`, `public/sw.js`, `src/App.jsx`, `migrations/0001_initial_schema.sql`, `wrangler.toml.example`, `package.json`, `tests/appCore.test.js`, `tests/cardImportExport.test.js`, `docs/SISTEMA.md`, `docs/planejamento-melhorias.md` |
| 2026-10-24 | Implementação do pacote de 5 melhorias: endpoint `POST /api/auth/logout` com limpeza de cookie HttpOnly; suporte a renovação de chaves expiradas em `POST /api/activate`; timeouts granulares de 25s por provedor de IA em `POST /api/generate` e header Bearer em `useGeneration`; botão e atalho de teclado `Z` para desfazer avaliação no `FocusMode` via `revertCard`; indicador visual e acionamento manual de status de sincronização (`syncStatus`) no `Header` e `usePersist`. | `functions/api/auth/logout.js`, `functions/api/activate.js`, `functions/api/generate.js`, `src/hooks/useGeneration.js`, `src/hooks/usePersist.js`, `src/hooks/useCards.js`, `src/store/useAppStore.js`, `src/components/study/FocusMode.jsx`, `src/components/layout/Header.jsx`, `src/components/Icons.jsx`, `src/App.jsx`, `src/index.css`, `docs/SISTEMA.md`, `docs/planejamento-melhorias.md` |
| 2026-10-24 | Remoção da chave dev fixa de login.js e migração para context.env.DEV_ACCESS_KEY; atualização de mockAuth.js (chave desacoplada e mock de geração com retorno JSON); adição de DEV_ACCESS_KEY ao .env.example. | functions/api/auth/login.js, src/mockAuth.js, .env.example, docs/SISTEMA.md, docs/planejamento-melhorias.md |
| 2026-10-24 | Implementação do SRS progressivo (SM-2 com easeFactor) em `src/utils/appCore.js`; ajuste de rótulos de estudo ("A Revisar" / "Pendentes") em `StudyTab.jsx` e `StatsView.jsx`; criação do plano completo em `docs/planejamento-melhorias.md`. | `src/utils/appCore.js`, `src/components/tabs/StudyTab.jsx`, `src/components/stats/StatsView.jsx`, `eslint.config.js`, `docs/planejamento-melhorias.md`, `docs/SISTEMA.md` |
| 2026-10-24 | Criação da primeira versão completa deste documento a partir da leitura de `src/`, `functions/`, `public/`, `scripts/`, `package.json` e `.env.example`; registro de divergências com `README-DEV.md`/`docs/file-index.md`. | `docs/SISTEMA.md` |
