# Plano de Melhorias do Sistema — EstudeFlashcards

> Documento de planejamento técnico com todas as oportunidades de melhoria mapeadas no sistema.
> Cada item detalha o problema identificado, o impacto no produto/usuário e a solução técnica proposta.

---

## Sumário de Acompanhamento

| Categoria | Total de Itens | Concluídos | Em Aberto |
|---|:---:|:---:|:---:|
| 1. Segurança e Autenticação | 4 | 3 | 1 |
| 2. Algoritmo de Estudo e SRS | 3 | 3 | 0 |
| 3. Banco de Dados, Sincronização e Resiliência | 6 | 3 | 3 |
| 4. Geração de Flashcards por IA | 4 | 3 | 1 |
| 5. Experiência do Usuário (UX) e Funcionalidades | 4 | 3 | 1 |
| 6. Engenharia de Software e Qualidade | 4 | 1 | 3 |
| **Total** | **25** | **16** | **9** |

---

## 1. Segurança e Autenticação

### 1.1 Chave de Acesso Dev Fixada no Código-Fonte
* **Prioridade:** 🚨 Crítica
* **Status:** ✅ Concluído no código (migrado para `context.env.DEV_ACCESS_KEY`)
* **Arquivos:** `functions/api/auth/login.js` (L7) e `src/mockAuth.js` (L5)
* **Problema:** A chave de acesso mestre de desenvolvimento (`7v!#Kz9$p@L2m&Qx*c4F`) está escrita em texto plano no código-fonte versionado no Git. Qualquer pessoa com leitura do repositório pode utilizá-la para emitir tokens JWT válidos com perfil `dev`.
* **Como será resolvido:**
  1. Remover a constante fixa de `login.js` e substituí-la por `context.env.DEV_ACCESS_KEY`.
  2. Gerar uma nova chave criptográfica aleatória de 32+ caracteres.
  3. Atualizar a chave no Cloudflare Pages (Variáveis de Ambiente / Secrets) e no arquivo local `.dev.vars`.
  4. Executar comando SQL no Cloudflare D1: `UPDATE activation_keys SET key = '<NOVA_CHAVE>' WHERE type = 'dev';`.
  5. Ajustar `src/mockAuth.js` para usar variável de ambiente `import.meta.env.VITE_DEV_ACCESS_KEY` ou valor fake isolado de testes.

### 1.2 Validação do Google OAuth sem Conferência de Destinatário (`aud`)
* **Prioridade:** 🚨 Alta
* **Status:** ✅ Concluído
* **Arquivos:** `functions/api/auth/login.js`
* **Problema:** O método `validateGoogleToken` valida o `access_token` apenas consultando `https://www.googleapis.com/oauth2/v1/userinfo`. Essa rota valida que o token é do Google, mas não confere se o token foi emitido para o Client ID desta aplicação (`aud`).
* **Como será resolvido:**
  1. Migrar a validação para o endpoint oficial de inspeção: `https://oauth2.googleapis.com/tokeninfo?access_token=<token>` ou validar o `id_token` (JWT oficial assinado pelo Google).
  2. Rejeitar a requisição com 401 caso `tokenInfo.aud !== context.env.GOOGLE_CLIENT_ID`.

### 1.3 JWT Duplicado no `localStorage` do Navegador
* **Prioridade:** ⚠️ Alta
* **Status:** 📋 Planejado
* **Arquivos:** `src/store/useAppStore.js`, `src/App.jsx`, `src/api/client.js`
* **Problema:** O backend envia o JWT no cookie `HttpOnly` com flags de proteção. No entanto, o endpoint de login também retorna o token no corpo JSON, e o frontend o armazena no `localStorage`, enviando-o via header `Authorization: Bearer`. Isso anula a proteção contra roubo de sessão via XSS.
* **Como será resolvido:**
  1. Padronizar as chamadas do frontend para utilizar exclusivamente `credentials: "include"`, confiando no cookie `HttpOnly`.
  2. Parar de salvar `authToken` em `localStorage` e no store global.
  3. Manter no backend suporte temporário ao header Bearer apenas como fallback caso cookies de terceiros estejam desabilitados.

### 1.4 Ausência de Rota de Logout no Backend
* **Prioridade:** ⚠️ Média
* **Status:** ✅ Concluído
* **Arquivos:** `functions/api/auth/logout.js`, `src/App.jsx` e `src/components/account/ContaModal.jsx`
* **Problema:** Ao clicar em "Sair da conta", o frontend limpa o `localStorage`, mas o cookie de autenticação `auth_token` continua ativo no navegador por até 24 horas. Em dispositivos compartilhados, qualquer requisição subsequente mantém a sessão ativa.
* **Como foi resolvido:**
  1. Criado endpoint dedicado `POST /api/auth/logout` que executa `buildLogoutCookie()` e remove o cookie `auth_token` (`Max-Age=0`).
  2. Frontend (`handleLogout` em `App.jsx` propagado para `ContaModal`) invoca o endpoint com `credentials: "include"`, garantindo encerramento completo de sessão no cliente e servidor.

---

## 2. Algoritmo de Estudo e SRS (Repetição Espaçada)

### 2.1 Intervalos Fixos sem Progressão Geométrica (SuperMemo / Anki)
* **Prioridade:** 🚨 Alta
* **Status:** ✅ Concluído
* **Arquivos:** `src/utils/appCore.js`
* **Problema:** Os intervalos de revisão eram fixos em 1, 3, 5 e 7 dias. Um card acertado dezenas de vezes como "Fácil" continuava retornando a cada 7 dias para sempre, causando sobrecarga exponencial de revisões conforme a base de flashcards crescia.
* **Como foi resolvido:**
  1. Implementada a função `calculateSrsSchedule` baseada no algoritmo SM-2 progressivo.
  2. Cada acerto consecutivo utiliza as repetições e o fator de facilidade (`easeFactor`, padrão 2.5) para multiplicar o intervalo (ex.: 1d → 4d → 8d → 21d → 55d → 140d).
  3. Erros (`fail`) resetam as repetições para 0 e o intervalo para 1 dia, penalizando levemente a facilidade.
  4. Botões do `FocusMode` passaram a exibir a prévia dinâmica exata de dias calculada para cada card individual.

### 2.2 Métrica "Cards Maduros" Permanentemente Zerada
* **Prioridade:** ⚠️ Alta
* **Status:** ✅ Concluído
* **Arquivos:** `src/utils/appCore.js`, `src/components/stats/StatsView.jsx`, `src/components/tabs/StudyTab.jsx`
* **Problema:** O KPI exigia intervalo $\ge$ 21 dias para classificar o card como "Maduro". Como o intervalo máximo anterior era 7 dias, a métrica sempre exibia 0. Além disso, a fila de estudo rotulava cards com revisão vencida como "Inéditos".
* **Como foi resolvido:**
  1. Com os intervalos progressivos, cards avançam além de 21 dias a partir da 3ª ou 4ª repetição consecutiva, ativando a contagem de "Maduros".
  2. Ajustados os rótulos de interface em `StudyTab` e `StatsView` de "Inéditos" para "A Revisar" (com badge "Pendentes").

### 2.3 Botão de Desfazer Avaliação (Undo) no Modo Foco
* **Prioridade:** 💡 Média
* **Status:** ✅ Concluído
* **Arquivos:** `src/components/study/FocusMode.jsx`, `src/hooks/useCards.js`, `src/App.jsx`
* **Problema:** Se o estudante clica por engano no botão "Errei" ou pressiona a tecla errada, o card tem seu histórico SRS e repetições zerados imediatamente, sem opção de desfazer.
* **Como foi resolvido:**
  1. Criada pilha de histórico na sessão ativa do `FocusMode` com snapshots dos cards e índices avaliados.
  2. Implementado botão "↩ Desfazer (Z)" na barra superior e atalho de teclado `Z` que desfaz a última avaliação, restaura o card ao estado anterior via `revertCard`, reabre o verso e decrementa a contagem de revisões do dia.

---

## 3. Banco de Dados, Sincronização e Resiliência

### 3.1 Sincronização por Sobrescrita Cega (*Last-Write-Wins*)
* **Prioridade:** 🚨 Alta
* **Status:** 📋 Planejado
* **Arquivos:** `functions/api/sync.js`, `src/hooks/usePersist.js`
* **Problema:** O estado do usuário é salvo como um JSON único em `app_state`. Se o usuário estudar no celular e depois no computador sem recarregar a página, as alterações do segundo dispositivo sobrescrevem e apagam o estudo feito no primeiro.
* **Como será resolvido:**
  1. Adicionar controle de versão sequencial ou timestamp (`version` / `updated_at`) na tabela `app_state`.
  2. Fazer `POST /api/sync` verificar se a versão local corresponde à versão do servidor; em caso de conflito (409), disparar rotina de união (*merge*) baseada no histórico de revisões dos cards.
  3. (Evolução futura): Normalizar a tabela de cards no D1 (`user_cards` por linha).

### 3.2 Indicador Visual de Status de Sincronização na Barra Superior
* **Prioridade:** ⚠️ Alta
* **Status:** ✅ Concluído
* **Arquivos:** `src/components/layout/Header.jsx`, `src/hooks/usePersist.js`, `src/store/useAppStore.js`, `src/components/Icons.jsx`
* **Problema:** Se a sincronização falhar (ex.: token expirado ou sem internet), o erro fica oculto no `console.error`. O usuário acredita que seus dados foram salvos na nuvem quando estão apenas no `localStorage`.
* **Como foi resolvido:**
  1. Criado estado global reativo no Zustand (`syncStatus`: `synced` | `syncing` | `error` | `offline`).
  2. Hook `usePersist` gerencia o ciclo de sincronização com debounce, detecta eventos de rede `online`/`offline` e expõe `triggerManualSync`.
  3. Adicionado botão com ícones dinâmicos no `Header` (nuvem verde para sincronizado, spinner para sincronizando, nuvem desligada para erro/offline) permitindo forçar sincronização manual com um clique.

### 3.3 Race Condition na Verificação de Limite Diário de Gerações
* **Prioridade:** ⚠️ Média
* **Status:** 📋 Planejado
* **Arquivos:** `functions/api/generate.js`
* **Problema:** O limite diário é verificado antes da chamada à IA e o incremento em `generation_log` só ocorre no final. Requisições disparadas em paralelo no plano gratuito podem ultrapassar a cota de 3 gerações/dia.
* **Como será resolvido:**
  1. Realizar uma pré-reserva atômica com `UPDATE generation_log SET count = count + 1 WHERE user_id = ? AND log_date = ? AND count < ?`.
  2. Se a chamada à IA falhar com 502/erro upstream, decrementar o contador como estorno.

### 3.4 Ausência de Arquivos de Migração DDL e Configurações de Deploy
* **Prioridade:** ⚠️ Média
* **Status:** ✅ Concluído
* **Arquivos:** `migrations/0001_initial_schema.sql`, `wrangler.toml.example`
* **Problema:** As tabelas centrais (`users`, `activation_keys`, `generation_log`, `app_state`) não possuíam script de criação versionado no Git. Não havia arquivo `wrangler.toml.example` para testes locais com Cloudflare Workers/Pages.
* **Como foi resolvido:**
  1. Criada a pasta `migrations/` com o arquivo `0001_initial_schema.sql` contendo o DDL completo de todas as 9 tabelas do sistema e seus respectivos índices de performance.
  2. Adicionado o arquivo `wrangler.toml.example` documentando os bindings para o banco D1 (`env.DB`) e variáveis/secrets necessários para execução local e deploy no Cloudflare Pages.

### 3.5 Limpeza Automática (*Housekeeping*) de Métricas e Rate Limit
* **Prioridade:** 💡 Média
* **Status:** 📋 Planejado
* **Arquivos:** `functions/api/observability.js`, `functions/_lib/rate-limit.js`
* **Problema:** As tabelas `ai_request_metrics` e `rate_limit_counters` crescem a cada requisição sem rotina de purga, onerando o armazenamento do D1.
* **Como será resolvido:**
  1. Criar script ou rotina semanal agendada no Cloudflare Cron Triggers para deletar registros de rate limit com mais de 24 horas e métricas com mais de 60 dias.

### 3.6 Desbloqueio na Renovação de Chaves Expiradas
* **Prioridade:** 💡 Média
* **Status:** ✅ Concluído
* **Arquivos:** `functions/api/activate.js`
* **Problema:** Quando a chave `paid` ou `test` expira (365 dias), o usuário retorna a `free`, mas a chave antiga continua associada à sua conta. Uma nova tentativa de ativação retorna erro `409 Conflict: Conta já possui chave`. O usuário é forçado a excluir manualmente a chave anterior.
* **Como foi resolvido:**
  1. No endpoint `POST /api/activate`, a consulta verifica a validade da chave ativa (`expiresAt` e `created_at`).
  2. Se a chave anterior estiver expirada (> 365 dias), o vínculo é desfeito automaticamente (`used_by = NULL, type = 'expired'`), permitindo ativar a nova chave sem retornar erro 409 nem exigir suporte manual.

---

## 4. Geração de Flashcards por IA

### 4.1 Timeout Granular nas Chamadas Externas aos Provedores de IA
* **Prioridade:** ⚠️ Alta
* **Status:** ✅ Concluído
* **Arquivos:** `functions/api/generate.js` (`callAiWithFallback`)
* **Problema:** As chamadas `fetch` para OpenRouter e DeepSeek não configuram `AbortSignal.timeout(...)`. Se a API do provedor travar, a Function pode ficar congelada até esgotar o limite global do Cloudflare Pages.
* **Como foi resolvido:**
  1. Configurado timeout granular de 25 segundos (`AbortSignal.timeout(25000)`) em cada provedor upstream (`OpenRouter`, `DeepSeek`, `HY3`).
  2. O fallback automático chaveia rapidamente para o próximo provedor em caso de timeout ou código de erro HTTP (ex.: 502/503/429).

### 4.2 Streaming de Cards em Tempo Real (Server-Sent Events)
* **Prioridade:** 💡 Média
* **Status:** 📋 Planejado
* **Arquivos:** `functions/api/generate.js` e `src/hooks/useGeneration.js`
* **Problema:** O usuário precisa aguardar entre 20 a 50 segundos olhando para um spinner sem qualquer retorno visual do que está sendo gerado.
* **Como será resolvido:**
  1. Habilitar `stream: true` na API de LLM e emitir os cards via SSE (`ReadableStream`).
  2. Fazer o frontend renderizar os cards em tempo real na tela conforme cada bloco for completado.

### 4.3 Correção do Ambiente de Desenvolvimento Offline (`mockAuth.js`)
* **Prioridade:** ⚠️ Média
* **Status:** ✅ Concluído
* **Arquivos:** `src/mockAuth.js` (L67)
* **Problema:** O mock de `/api/generate` retornava texto delimitado por `---`, mas o frontend espera um array JSON estruturado. Rodar `npm run dev` offline e tentar gerar cards causava falha de parsing.
* **Como foi resolvido:**
  1. Atualizada a resposta mockada para retornar `JSON.stringify([{ frente: "...", verso_resposta: "...", verso_fundamentacao: "..." }])` com `Content-Type: application/json`.

### 4.4 Inclusão do Header Bearer no Hook `useGeneration`
* **Prioridade:** 💡 Média
* **Status:** ✅ Concluído
* **Arquivos:** `src/hooks/useGeneration.js`
* **Problema:** O `useGeneration` não injeta o header `Authorization: Bearer ${authToken}`, dependendo apenas de cookies. Em navegadores que bloqueiam cookies em determinados contextos, a geração retorna 401.
* **Como foi resolvido:**
  1. O hook `useGeneration` passou a receber `authToken` e a injetar o cabeçalho `Authorization: Bearer ${authToken}` nas chamadas para `/api/generate`, garantindo autenticação robusta tanto por cookie HttpOnly quanto por token Bearer.

---

## 5. Experiência do Usuário (UX) e Funcionalidades

### 5.1 Ações em Massa na Aba Flashcards (Bulk Actions)
* **Prioridade:** 💡 Média
* **Status:** ✅ Concluído
* **Arquivos:** `src/components/tabs/CardsTab.jsx`, `src/components/FlashCard.jsx`, `src/hooks/useCards.js`, `src/App.jsx`
* **Problema:** Não era possível selecionar múltiplos cards para arquivar, excluir ou mudar de matéria de uma vez.
* **Como foi resolvido:**
  1. Adicionado modo de seleção rápida com checkboxes individuais nos cards e botão de marcação em lote.
  2. Implementadas funções em lote no hook `useCards`: `archiveCards`, `deleteCards`, `changeMateriaBatch`.
  3. Criada barra flutuante inferior com ações imediatas (*Mover Matéria*, *Arquivar Selecionados*, *Excluir Selecionados*) e modal de alteração de matéria/submatéria com autocompletar.

### 5.2 Importação e Exportação Flexível (Anki / CSV)
* **Prioridade:** 💡 Média
* **Status:** ✅ Concluído
* **Arquivos:** `src/utils/cardImportExport.js`, `src/components/account/ContaModal.jsx`
* **Problema:** O sistema só aceitava o formato JSON proprietário (v1.9). Estudantes com baralhos pré-existentes no Anki ou planilhas não conseguiam migrar seu conteúdo.
* **Como foi resolvido:**
  1. Criado módulo utilitário `cardImportExport.js` com suporte a RFC 4180 CSV e TSV do Anki (com tags `<br>`).
  2. Implementado parser resiliente que aceita delimitadores por vírgula, ponto-e-vírgula ou tabulação, com ou sem linha de cabeçalho.
  3. Integradas opções de exportação CSV/Anki e importação unificada de arquivos `.json`, `.csv`, `.tsv`, `.txt` no modal de Conta.

### 5.3 Renderização de Fórmulas Matemáticas e Expressões KaTeX
* **Prioridade:** 💡 Média
* **Status:** 📋 Planejado
* **Arquivos:** `src/utils/appCore.js` (`safeHtml`), `src/components/FlashCard.jsx`
* **Problema:** Estudantes das áreas fiscal, contábil, estatística ou TI não conseguem visualizar fórmulas matemáticas com formatação correta.
* **Como será resolvido:**
  1. Integrar renderizador KaTeX leve sob demanda para trechos cercados por `$expressao$`.

### 5.4 Notificação de Atualização do PWA (Service Worker)
* **Prioridade:** 💡 Média
* **Status:** ✅ Concluído
* **Arquivos:** `public/sw.js`, `src/hooks/usePwaUpdate.js`, `src/components/ui/PwaUpdateToast.jsx`, `src/App.jsx`
* **Problema:** O cache é cache-first estático (`efc-v3`). Quando uma nova versão era publicada, o usuário só recebia o novo código se todas as abas fossem fechadas ou cache limpo manualmente.
* **Como foi resolvido:**
  1. Adicionado ouvinte de mensagens em `sw.js` com suporte a `SKIP_WAITING`.
  2. Criado hook `usePwaUpdate.js` que monitora `reg.waiting` e `updatefound`, além de recarregar a página ao detectar `controllerchange`.
  3. Criado componente `PwaUpdateToast.jsx` que exibe aviso visual elegante permitindo atualizar o app com um único clique.

---

## 6. Engenharia de Software e Qualidade

### 6.1 Testes Automatizados e Pipeline de CI/CD
* **Prioridade:** ⚠️ Alta
* **Status:** ✅ Concluído
* **Arquivos:** `package.json`, `tests/appCore.test.js`, `tests/cardImportExport.test.js`
* **Problema:** Não havia testes automatizados unitários no repositório.
* **Como foi resolvido:**
  1. Instalado e configurado `vitest` como runner de testes unitários.
  2. Criada suite de testes completa cobrindo progressão SM-2, status de cards (`isDue`, `isMature`, `isMastered`), sanitização contra XSS em `safeHtml` e importação/exportação de CSV/Anki.
  3. Adicionado comando `npm test` no `package.json`.

### 6.2 Desacoplamento de Componentes Monolíticos
* **Prioridade:** 💡 Média
* **Status:** 📋 Planejado
* **Arquivos:** `src/App.jsx` (758 linhas), `src/components/stats/StatsView.jsx` (591 linhas)
* **Problema:** O `App.jsx` acumula controle de autenticação, persistência, atalhos, modais e sincronização, tornando a manutenção frágil.
* **Como será resolvido:**
  1. Extrair a lógica de sincronização para o hook `useCloudSync`.
  2. Extrair a orquestração de notificações e atalhos globais de teclado para hooks específicos.

### 6.3 Migração Gradual de CSS Inline para Design System / Classes
* **Prioridade:** 💡 Média
* **Status:** 📋 Planejado
* **Arquivos:** Componentes em `src/components/`
* **Problema:** Objetos de estilo inline (`style={{ ... }}`) são recriados a cada render, sobrecarregando o Garbage Collector e impedindo o uso de media queries nativas.
* **Como será resolvido:**
  1. Mover padrões repetidos (cards, botões, modais) para classes CSS em `src/design-system.css` utilizando variáveis CSS já existentes.

### 6.4 Centralização dos Limites de Planos (Single Source of Truth)
* **Prioridade:** 💡 Baixa
* **Status:** 📋 Planejado
* **Arquivos:** `functions/api/activate.js`, `functions/api/generate.js`, `src/components/tabs/CardsTab.jsx`, `src/components/account/ContaModal.jsx`
* **Problema:** O mapa de cotas diárias (`free: 3, paid: 30, test: 50, dev: null`) está duplicado em múltiplos arquivos no frontend e backend.
* **Como será resolvido:**
  1. Fazer o frontend consumir os limites estritamente a partir do payload retornado por `GET /api/activate` ou `/api/entitlements`.
