# Índice de Arquivos

Gerado em: 2026-10-10

Este documento lista todos os arquivos e módulos do projeto **EstudeFlashcards**, descrevendo sua função exata e responsabilidade técnica.

---

## 1. Frontend (`src/`)

### Entrada e Aplicação Raiz
- `src/main.jsx`: Ponto de entrada da aplicação — monta o React DOM no elemento `#root`, injeta `GoogleOAuthProvider` e importa `index.css`.
- `src/App.jsx`: Componente raiz pós-login — gerencia estado principal, rotas por abas (Estudar, Flashcards, Estatísticas), atalhos de teclado globais, sincronização com a nuvem e modais auxiliares.
- `src/LoginScreen.jsx`: Tela de login / landing page com Google OAuth, cards de demonstração de flashcards e proposta de valor.
- `src/mockAuth.js`: Mock da camada de rede para desenvolvimento local offline (`/api/auth/login`, `/api/generate`).

### Estilos Globais
- `src/index.css`: Reset CSS, fontes, temas (dark/light) e utilitários globais.
- `src/design-system.css`: Tokens de design system (cores, tipografia, espaçamento, sombras).

### Camada de Rede e Estado Global
- `src/api/client.js`: Cliente HTTP centralizado com tratamento de erros, injeção de tokens JWT e `X-Request-Id`.
- `src/store/useAppStore.js`: Store global de UI com Zustand (gerencia modais, filtros e estado visual efêmero).

### Hooks Customizados (`src/hooks/`)
- `src/hooks/useCards.js`: Gerenciamento do estado e operações CRUD dos flashcards (adicionar, editar, arquivar, restaurar, deletar).
- `src/hooks/useGeneration.js`: Orquestração da geração automática de flashcards por IA a partir de texto ou tópicos.
- `src/hooks/usePersist.js`: Gerenciamento de persistência local (`localStorage`) e sincronização com Cloudflare D1 via `/api/sync`.
- `src/hooks/useStats.js`: Cálculo dinâmico de estatísticas de estudo (acertos, erros, retenção por matéria, sequência).
- `src/hooks/useStudy.js`: Fila de estudo inteligente e algoritmo SRS (priorização de vencidos e erros, filtros por matéria).
- `src/hooks/useWindowWidth.js`: Utilitário com debounce para responsividade e adaptação de layout a dimensões da tela.

### Componentes de Interface (`src/components/`)
- `src/components/FlashCard.jsx`: Card interativo de flashcard com animação de flip (frente/verso) e botões de classificação SRS.
- `src/components/ArchivedCard.jsx`: Linha de exibição de card arquivado com ação de restauração ou exclusão definitiva.
- `src/components/CardFormModal.jsx`: Modal para criação manual ou edição de flashcards.
- `src/components/ModalBase.jsx`: Componente base acessível para modais com backdrop e foco gerenciado.
- `src/components/Icons.jsx`: Biblioteca de ícones SVG estilizados e padronizados para o aplicativo.

#### Layout (`src/components/layout/`)
- `src/components/layout/Header.jsx`: Cabeçalho superior com logo, contador de cards a revisar, botão de sincronização e avatar do usuário.
- `src/components/layout/NavTabs.jsx`: Barra de navegação por abas (Estudar, Flashcards, Estatísticas).

#### Abas (`src/components/tabs/`)
- `src/components/tabs/StudyTab.jsx`: Aba principal de estudo com seleção de filtros e acionamento do Modo Foco.
- `src/components/tabs/CardsTab.jsx`: Gerenciador de flashcards com busca textual, paginação, filtros por matéria e geração por IA.

#### Estudo e Estatísticas
- `src/components/study/FocusMode.jsx`: Sessão imersiva de estudo em tela cheia com navegação por teclado e feedback SRS.
- `src/components/stats/StatsView.jsx`: Painel analítico de desempenho, taxa de retenção global, streak diário e gráficos por disciplina.

#### Conta e Ativação (`src/components/account/`)
- `src/components/account/ContaModal.jsx`: Modal de configurações da conta do usuário, status do plano e ativação de chave.
- `src/components/account/ActivationScreen.jsx`: Tela de inserção e validação de chaves de ativação.

#### UI Auxiliar (`src/components/ui/`)
- `src/components/ui/SmartFilter.jsx`: Filtro dinâmico por matéria e subcategoria com contadores de cards.
- `src/components/ui/ArchiveModal.jsx`: Modal de gerenciamento e restauração de cards arquivados.
- `src/components/ui/BalancaIcon.jsx`: Ícone temático institucional em SVG.
- `src/components/ui/DevLogPanel.jsx`: Painel de telemetria e métricas operacionais para administradores/modo dev.

### Utilitários (`src/utils/`)
- `src/utils/appCore.js`: Lógica de repetição espaçada (SRS), persistência local segura, formatação de datas e helpers de tema.
- `src/utils/srsConfig.js`: Configurações de intervalos SRS (Repetição Espaçada) e classificações de dificuldade.
- `src/utils/analytics.js`: Rastreamento de eventos analíticos com respeito a privacidade e consentimento de cookies.

---

## 2. Backend Cloudflare Workers (`functions/`)

### Bibliotecas Compartilhadas (`functions/_lib/`)
- `functions/_lib/ai-metrics.js`: Coleta, persistência em D1 (`ai_request_metrics`) e agregações estatísticas (p50/p90, sucesso por provedor).
- `functions/_lib/entitlements.js`: Definição de planos (`free`, `paid`, `test`, `dev`), limites diários e resolução de overrides.
- `functions/_lib/rate-limit.js`: Controle de taxa de requisições por IP e usuário com modos `monitor` e `enforce`.

### Endpoints da API (`functions/api/`)
- `functions/api/activate.js`: Gestão de chaves de ativação (vincular chave, consultar status e limites).
- `functions/api/analytics.js`: Ingestão de eventos de telemetria e funil de conversão.
- `functions/api/entitlements.js`: Consulta e override administrativo de entitlements por usuário.
- `functions/api/flags.js`: Consulta e controle de feature flags por usuário.
- `functions/api/generate.js`: Geração de flashcards por IA com pipeline multi-provider (DeepSeek, Groq, Mistral, OpenRouter).
- `functions/api/observability.js`: Middleware de rastreabilidade (`X-Request-Id`), logs estruturados e integração com Sentry.
- `functions/api/sync.js`: Sincronização e persistência do estado completo do usuário em Cloudflare D1 (`app_state`).

#### Autenticação (`functions/api/auth/`)
- `functions/api/auth/login.js`: Validação do token Google OAuth e emissão de JWT da aplicação.
- `functions/api/auth/jwt-utils.js`: Utilitários criptográficos para assinatura e verificação de JWT usando Web Crypto API.

#### Métricas de IA (`functions/api/metrics/`)
- `functions/api/metrics/ai.js`: Dashboard operacional de IA para administradores (requer `x-admin-secret`).
- `functions/api/metrics/estimate.js`: Estimativa de tempo de resposta da IA em percentis para feedback no frontend.
- `functions/api/metrics/export.js`: Exportação de histórico de métricas em formato CSV para análise.
- `functions/api/metrics/reset.js`: Limpeza controlada de métricas operacionais para testes.
- `functions/api/metrics/summary.js`: Resumo de latência e saúde de provedores para usuários autenticados.

#### OpenAPI (`functions/api/v1/`)
- `functions/api/v1/openapi.js`: Contrato OpenAPI v1 em formato JSON detalhando todas as rotas e esquemas da API.
