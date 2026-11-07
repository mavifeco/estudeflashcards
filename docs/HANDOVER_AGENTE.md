# GUIA DE HANDOVER & CONTEXTO COMPLETO PARA O PRÓXIMO AGENTE DE IA
**Projeto:** EstudeFlashcards (Flashcards Jurídicos)  
**Data:** 2026-11-07  
**Repositório:** `mavifeco/estudeflashcards` | **Branch:** `main` (limpo e sincronizado com `origin/main`)  
**Último Commit:** `df84e40` — *style: aplicar aprimoramentos visuais de artesanato StageShow*

---

## 1. O Que É o EstudeFlashcards
O **EstudeFlashcards** é um ecossistema progressivo e mobile-first para criação, estudo e retenção de flashcards jurídicos (concursos, OAB e prática profissional).
Ele combina:
1. **Algoritmo SRS (Spaced Repetition System)** baseado no **SuperMemo SM-2** refinado com `easeFactor`, repetições consecutivas e teto de intervalo máximo de 365 dias.
2. **Geração por Inteligência Artificial** com streaming SSE em tempo real, utilizando uma cadeia de fallback multi-provedor (OpenRouter DeepSeek V4 Flash → DeepSeek Direto → OpenRouter Tencent HY3 Free).
3. **Sincronização em Nuvem** com banco de dados distribuído **Cloudflare D1** (SQLite) e autenticação segura via Google OAuth (com cookies `HttpOnly` e tokens JWT).
4. **Design System Artesanal (StageShow Craft)** com anéis perimétricos de contorno (`0 0 0 1px`), sombras multicamadas, microinterações táteis elásticas (`.btn-press`), layout bento e suporte completo aos modos Claro, Escuro e Preto Puro (AMOLED).

---

## 2. Stack Tecnológica & Arquitetura

### 2.1 Frontend
- **Framework:** React 19 (`19.1.0`) + Vite 8 (`8.0.0`) com minificador nativo `oxc`.
- **Gerenciador de Estado:** Zustand 5 (`^5.0.14`).
- **Autenticação:** `@react-oauth/google` (`^0.13.4`) em fluxo implícito com JWT próprio emitido pelo backend.
- **Renderização Matemática:** KaTeX (`^0.19.1`) com suporte a fórmulas inline `$fx$` e bloco `$$fx$$` encapsuladas em contêineres de rolagem horizontal inercial protegidos para mobile.
- **PWA:** Service Worker registrado em `public/sw.js`, manifesto em `public/manifest.json`, hook `usePwaUpdate` e componente `PwaUpdateToast`.
- **Estilos:** `src/design-system.css`, `src/index.css` e gerador de paleta de cores `src/utils/appCore.js` (`mkC`). Tipografia: *Cormorant Garamond* (display/marca), *Lora* (corpo de texto jurídico/cards) e *Inter/DM Sans* (UI/botões/labels).

### 2.2 Backend & Infraestrutura Serverless
- **Runtime:** Cloudflare Pages Functions (roteamento baseado em arquivos em `functions/api/*`).
- **Banco de Dados:** Cloudflare D1 (SQLite), schemas definidos em `migrations/0001_initial_schema.sql` (9 tabelas):
  - `users`: Usuários cadastrados via Google OAuth.
  - `user_keys`: Chaves de acesso, cotas de geração e expiração (`free`, `vip`, etc.).
  - `generations`: Histórico de gerações realizadas por IA com metadados.
  - `cards_sync`: Sincronização do baralho e estado com merge inteligente por `_updatedAt`.
  - `daily_goals`: Histórico e configuração de metas diárias de revisão.
  - `srs_reviews`: Registro de logs de avaliação SRS individuais.
  - `ai_metrics`: Telemetria de latência, tokens e custos de IA.
  - `rate_limits`: Controle de taxa de requisições por IP e usuário.
  - `audit_logs`: Trilhas de auditoria administrativa.
- **Timeout de IA:** `AI_TIMEOUT_MS = 25000` (25 segundos) com abort controller por tentativa.

---

## 3. Regra Inegociável: Documentação Viva do Sistema

> [!IMPORTANT]
> **OBRIGATÓRIO:** O repositório possui uma regra estrita definida em `AGENTS.md` e fiscalizada por hooks automáticos:
> 1. `docs/SISTEMA.md` é a Bíblia e o documento-mestre absoluto do sistema.
> 2. Sempre que você alterar, criar ou remover código (ou descobrir comportamentos novos), **deve atualizar `docs/SISTEMA.md`** seguindo a skill `.agents/skills/documentador-sistema/SKILL.md`.
> 3. Um hook `Stop` em `.agents/hooks.json` executa `.agents/scripts/docs-sync.mjs` e **impede que você encerre o turno se o código estiver fora de sincronia com a documentação**.
> 4. Comandos fundamentais:
>    - Checar sincronia: `node .agents/scripts/docs-sync.mjs --check`
>    - Registrar sincronia: `node .agents/scripts/docs-sync.mjs --mark`

---

## 4. O Que Fizemos Recentemente (Histórico Detalhado)

### 4.1 Correção de Bug Crítico na Aba Estatísticas
- **Problema:** Erro `Uncaught TypeError: Cannot read properties of undefined (reading 'fail')` ao acessar a aba Estatísticas quando o histórico de revisões continha avaliações antigas ou formatos legados.
- **Causa:** O agrupador de métricas tentava acessar propriedades de chave (`fail`, `hard`, `good`, `easy`) em objetos onde `byKey` não estava garantido como inicializado.
- **Solução:** Aplicada inicialização defensiva com `byKey = { fail: 0, hard: 0, good: 0, easy: 0 }` em `src/hooks/useStats.js` e validações em `StatsView.jsx`.

### 4.2 Pacote 2.0 de Experiência do Usuário & Mobile-First
1. **Síntese de Voz (TTS):**
   - Criado `src/utils/speech.js` usando a Web Speech API. Suporta leitura limpa de cards na frente e no verso, expurgando comandos KaTeX e tags HTML antes da reprodução com voz em português do Brasil (`pt-BR`).
2. **Vibração Háptica (Haptics API):**
   - Criado `src/utils/haptics.js` com feedback tátil para virar cards, registrar respostas (*fail, hard, good, easy*), toques e celebração ao término da fila.
3. **Gestos Touch em Celular:**
   - Adicionados controles por gesto no `FocusMode.jsx`: arraste horizontal (⬅ Errei | Fácil ➡) e toque central para virar o card com animação 3D suave.
4. **Modo Simulado / Cronômetro Regressivo:**
   - Adicionada opção no topo do Modo Foco para estudos cronometrados (30s, 60s ou desligado), com barra regressiva dinâmica e aviso sonoro/háptico nos 5 segundos finais.
5. **Desfazer Avaliação (*Undo Rating*):**
   - Implementado atalho `Z` e botão visual `↩ Desfazer` no Modo Foco, restaurando o snapshot exato do card e do agendamento SRS anterior.
6. **Barra de Formatação Rica e Tags nos Cards:**
   - `CardFormModal.jsx` recebeu barra de ferramentas rápida (Negrito, Itálico, `$fx$` matemático TeX, Marca-texto, Listas) e seletor/sugestor de tags `#`.
7. **Filtro por Tags:**
   - `CardsTab.jsx` recebeu filtro rápido por tags `#tag`, além de filtros por matéria, subcategoria e status de aprendizado.
8. **Ações em Lote (*Bulk Actions*):**
   - Modo de seleção múltipla com checkboxes nos cards: mover matéria em lote, arquivar em lote e exclusão em lote.
9. **Importação e Exportação Flexível:**
   - Criado `src/utils/cardImportExport.js` com importação e exportação em **CSV** e **Anki (TSV)**, suportando mapeamento de campos (Frente, Verso, Matéria, Tags, Citação).
10. **Compartilhamento de Baralhos (*Deck Share*):**
    - Opção no `ContaModal.jsx` para exportar baralhos segmentados por disciplina em arquivos JSON leves para importação em outros aparelhos.
11. **Meta Diária Sincronizada:**
    - Indicador de meta diária de estudos no `Header.jsx` (`🎯 revisados/meta`), sincronizado na tabela `daily_goals` do Cloudflare D1.

### 4.3 Artesanato Visual StageShow (*StageShow Craft*) — Último Commit `df84e40`
Baseado na skill de design `C:\Users\Marcos\OneDrive\Projetos\skills\stageshow`:
1. **Anéis de Contorno Perimétrico (*Perimeter Rings*) & Elevação:**
   - Adicionada a técnica de `box-shadow: 0 0 0 1px ...` em conjunto com desfoques suaves em multicamadas (`--shadow-sm`, `--shadow-md`, `--shadow-card`, `--shadow-raised`, `--shadow-hover`, `--shadow-float`).
   - Evita que cards claros sangrem no fundo neutro e garante superfícies escalonadas em fundos escuros e AMOLED sem manchas cinzas pesadas.
2. **Microinterações Táteis & Curvas Spring:**
   - Utilitário `.btn-press` com curva elástica `cubic-bezier(0.16, 1, 0.3, 1)` e compressão tátil `active: transform scale(0.97)`.
3. **Redesenho da Aba Estudar (`StudyTab.jsx`) — Bento Deck:**
   - Modos de estudo ("A Revisar", "Sinalizados", "Todos") transformados em tiles *Bento* com tipografia proporcional (*"One number gets to be big, the rest lines"*): número em destaque com fonte serifada `Lora`, rótulos em caixa-alta e badges com anéis perimétricos.
   - Quantidade de sessão (`10`, `20`, `50`, `Todos`) desenhada como controle segmentado em pílula (*Segmented Pill Control*).
   - Botão de ação primária "Iniciar Sessão" com chanfro luminoso superior (`inset 0 1px 0 rgba(...)`) e gradiente dourado.
4. **Modo Foco (`FocusMode.jsx`) — Palco e Spotlight:**
   - Vinheta de iluminação sutil centralizada (`radial-gradient(circle at 50% 32%, ...)`) focando o olhar no card.
   - Botões de avaliação (*Errei, Difícil, Média, Fácil*) em formato de cards táteis translúcidos com indicação precisa do intervalo de repetição em dias.
5. **Acabamento Vidro Fosco:**
   - Cabeçalho (`Header.jsx`) e barra de navegação inferior mobile (`NavTabs.jsx`) receberam `backdrop-filter: blur(16px)` e divisores ultra-finos.

---

## 5. Estrutura de Pastas Chave

```
estudeflashcards/
├── .agents/                    # Scripts de hooks e skills para agentes de IA
│   ├── hooks.json              # Hook Stop chamando docs-sync.mjs
│   ├── scripts/docs-sync.mjs   # Script de verificação de integridade documental
│   └── skills/                 # Skills locais (ex: documentador-sistema)
├── docs/                       # Documentação Viva
│   ├── SISTEMA.md              # DOCUMENTO-MESTRE DO SISTEMA (ler sempre)
│   ├── .sistema-sync.json      # Hashes de sincronia vigiados pelo hook Stop
│   ├── HANDOVER_AGENTE.md      # Este guia de handover
│   ├── analytics-funnel.md     # Métricas SQL do funil de conversão
│   └── planejamento-melhorias.md
├── functions/                  # Cloudflare Pages Functions (Backend)
│   ├── _lib/                   # Auth JWT, D1 client, rate limiters, AI providers
│   └── api/                    # Rotas: /auth/*, /generate, /sync, /admin/*, /metrics/*
├── migrations/                 # Migrations SQL do Cloudflare D1
│   └── 0001_initial_schema.sql # 9 tabelas do SQLite distribuído
├── public/                     # Assets estáticos, manifest.json e sw.js (PWA)
├── src/                        # Código Fonte Frontend (React 19)
│   ├── components/             # Componentes React
│   │   ├── account/            # ContaModal, planos, backups
│   │   ├── layout/             # Header, NavTabs (desktop e bottom bar mobile)
│   │   ├── stats/              # StatsView, StatsHeatmap, StatsRetentionKpis
│   │   ├── study/              # FocusMode (Modo Foco 3D com gestos)
│   │   ├── tabs/               # CardsTab (listagem/geração), StudyTab (bento)
│   │   └── ui/                 # SmartFilter, BalancaIcon, PwaUpdateToast
│   ├── hooks/                  # Hooks customizados (useCards, useStats, usePwaUpdate, etc.)
│   ├── store/                  # useAppStore (Zustand)
│   ├── utils/                  # appCore.js (SM-2, mkC, safeHtml), speech.js, haptics.js, etc.
│   ├── design-system.css       # Tokens, tipografia, elevação StageShow
│   ├── index.css               # Animações globais, grelhas e estilos de apoio
│   ├── App.jsx                 # Orquestrador central da aplicação
│   └── main.jsx                # Entrypoint React
└── tests/                      # Suite Vitest (31 testes unitários)
    ├── appCore.test.js         # Validação do SM-2, safeHtml, KaTeX e temas
    ├── cardImportExport.test.js# Validação de importação/exportação CSV/Anki
    ├── stats.test.js           # Validação dos cálculos de retenção e métricas
    └── syncMerge.test.js       # Validação de merge e resolução de conflitos de cards
```

---

## 6. Comandos Essenciais para o Dia a Dia

```bash
# Rodar todos os testes unitários (obrigatório manter 100% passando):
npm test

# Verificar linting de código (zero warnings / zero errors):
npm run lint

# Executar build de produção para validação do Vite/oxc:
npm run build

# Verificar se a documentação viva está sincronizada com o código:
node .agents/scripts/docs-sync.mjs --check

# Marcar a documentação viva como sincronizada após atualizar docs/SISTEMA.md:
node .agents/scripts/docs-sync.mjs --mark
```

---

## 7. Diretrizes Críticas para Novas Tarefas

1. **Mobile-First Real:** Qualquer novo componente ou tela DEVE ser testado e pensado primariamente para telas pequenas de smartphones. Garanta:
   - Tap targets mínimos de $44 \times 44\text{ px}$.
   - Tratamento de `env(safe-area-inset-bottom)` e `env(safe-area-inset-top)`.
   - Elementos interativos na zona natural de alcance do polegar (*thumb zone*).
   - Ausência de quebra horizontal de viewport (*horizontal overflow*).
2. **Integridade de Fórmulas e KaTeX:** O sistema renderiza fórmulas matemáticas e jurídicas usando KaTeX. Sempre preserve o wrapper seguro com rolagem inercial (`katex-inline-wrapper` e `katex-display-wrapper`).
3. **Não Quebre o Algoritmo SRS:** A lógica do SuperMemo SM-2 com `easeFactor`, repetições consecutivas e cálculo de `nextReview` em `src/utils/appCore.js` é coberta por testes rigorosos em `tests/appCore.test.js`.
4. **StageShow Design Philosophy:**
   - Prefira **anéis perimétricos de contorno sutil** (`0 0 0 1px var(--border)`) a sombras escuras pesadas.
   - Em modo escuro/AMOLED, crie profundidade aumentando a claridade da superfície (`--bg` → `--surface` → `--card` → `--raised`), nunca adicionando sombras pretas que não aparecem no escuro.
   - Use curvas de transição suaves: `cubic-bezier(0.16, 1, 0.3, 1)`.

---

## 8. Backlog & Oportunidades Futuras (Para Onde Ir a Seguir)

Caso o usuário pergunte o que pode ser melhorado em seguida, as seguintes melhorias foram identificadas como de alto valor agregado:
1. **Armazenamento Offline-First via IndexedDB:** O `localStorage` tem limite padrão de ~5MB nos navegadores. Migrar o cache local de cards para IndexedDB (ou biblioteca leve como `idb-keyval`) permitirá coleções com dezenas de milhares de cards sem risco de `QuotaExceededError`.
2. **Modo Digitação de Resposta (*Active Recall Typing*):** Permitir que o estudante digite a resposta (ou número do artigo de lei) antes de virar o card, com destaque de diferenças (diff) entre o que ele digitou e o texto do verso.
3. **Suporte a Vozes Neurais (Edge TTS / Cloudflare Workers AI):** Adicionar opção de áudio pré-renderizado em alta fidelidade caso o dispositivo do usuário tenha vozes nativas robóticas.
4. **Gamificação & Conquistas:** Criação de badges desbloqueáveis por sequência de dias (*streak* de 7, 30, 100 dias), número de cards dominados e retenção semanal.
5. **Sincronização em Segundo Plano (Background Sync API):** Permitir que cards revisados offline sincronizem automaticamente com o Cloudflare D1 assim que a conexão retornar, mesmo se a aba estiver em segundo plano.

---
*Documento gerado para permitir continuidade transparente entre agentes de IA.*
