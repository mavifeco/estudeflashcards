# EstudeFlashcards
<!-- README.md
	Documento de apresentação do projeto. Cabeçalho adicionado automaticamente.
-->

Plataforma de estudo jurídico com IA para transformar leitura passiva em revisão ativa, com foco em retenção de longo prazo, rotina diária e ganho real de desempenho em provas.

## Proposta de Valor

O EstudeFlashcards une três motores em um único fluxo:

- Gerador de flashcards com IA: converte textos, lei seca e comentários em perguntas de alto valor de memorização.
- Modo de estudo com repetição espaçada (SRS): mostra o card certo na hora certa para reduzir esquecimento.
- Caderno de Lei Seca com explicações estruturadas: organiza dispositivos por artigo e permite gerar novos flashcards a partir da explicação.

Resultado prático: menos tempo organizando material e mais tempo estudando com método.

## Como o Sistema Funciona

### 1. Entrada
O usuário cola conteúdo jurídico, define disciplina/categoria e escolhe entre gerar cards ou explicar lei seca.

### 2. Processamento com IA
A API interpreta o conteúdo e retorna estrutura de estudo pronta:

- cards (frente, verso e fundamentação)
- explicações didáticas por dispositivo
- exemplos práticos
- jurisprudência quando aplicável

### 3. Organização
Os dados ficam em três espaços de trabalho:

- Cards: banco principal de revisão
- Estudar: sessão com filtros e controle de volume
- Cadernos: material consolidado por artigo para revisão temática

### 4. Retenção
No modo estudo, cada resposta atualiza o intervalo de revisão. O algoritmo prioriza o que está vencido e reduz revisões desnecessárias.

## Diferenciais para Alunos e Cursos

- Fluxo completo de ponta a ponta: gerar, organizar, revisar, medir.
- UX preparada para uso diário (desktop e mobile).
- Segmentação por disciplina e categoria.
- Indicadores de desempenho para acompanhamento de evolução.
- Base pronta para monetização por plano e limites de uso.

## Casos de Uso

- Aluno de concurso: revisão diária orientada por pendências.
- OAB/faculdade: transformação de lei seca em explicação + cards.
- Mentorias e cursos: plataforma de reforço com rotina guiada.

## Arquitetura (Resumo)

- Frontend: React + Vite
- Backend: Cloudflare Functions (Workers)
- Persistência: Cloudflare D1 + sincronização
- Auth: Google OAuth + JWT
- IA: pipeline com múltiplos provedores e failover

## Endpoints Principais

- `POST /api/auth/login` - autenticação
- `GET|POST|DELETE /api/activate` - gestão de chave/plano
- `POST /api/generate` - geração de flashcards
- `POST /api/explain` - explicação de lei seca (SSE)
- `GET|POST /api/sync` - sincronização de estado
- `GET|POST /api/flags` - feature flags por usuário atreladas ao tipo de chave
- `GET /api/v1/openapi` - contrato oficial da API (OpenAPI v1)

## Segmentação de Acesso por Perfil

O sistema já opera com segmentação por chave e recursos por perfil:

- Usuário Gratuito: sem chave
- Usuário Pago: com chave paid
- Usuário Teste: com chave test específica (não comercial)
- Usuário Dev: com chave dev (uso interno)

As feature flags podem ser personalizadas por usuário, mas sempre partem do perfil definido pela chave ativa.

## Billing em Modo Sombra

O backend já possui integração inicial de billing com Stripe em modo sombra:

- criação de sessão de checkout
- recepção de webhooks
- registro do status de assinatura no banco

No modo sombra, os dados de cobrança são coletados para validação operacional sem bloquear funcionalidades dos usuários.

## Entitlements por Plano (Preparação de Escala)

O sistema também conta com resolução de entitlements por plano em modo sombra, comparando plano atual (enforced) e plano simulado por billing. Isso permite validar regras de acesso antes da ativação comercial de bloqueios.

## Confiabilidade do Motor de IA (Operação Comercial)

O pipeline multi-IA foi reforçado para reduzir falhas sem perder redundância:

- disciplina/tipo de direito informado pelo usuário (sem classificação automática por IA)
- orquestração de fallback com múltiplos provedores e priorização de estabilidade
- monitoramento operacional por endpoint e por provider
- estimativa de tempo exibida para geração de cards e explicações

Isso melhora previsibilidade para o usuário e reduz impacto de instabilidade em provedores gratuitos.

## Inteligência de Produto e Escala

O backend já conta com base de observabilidade e analytics de funil:

- request_id por requisição para rastreabilidade
- logs estruturados para diagnóstico
- captura de exceções com Sentry (opcional)
- eventos de funil: ativação, primeira sessão, geração de card e conversão

Esse conjunto permite gestão comercial orientada por dados sem alterar a experiência do usuário final.

Também foi adicionada uma camada de proteção de tráfego por IP e usuário em modo monitoramento, para identificar abuso sem interromper uso legítimo. O perfil dev permanece sem limitações, garantindo liberdade total para testes internos.

Para operação comercial, o produto também passou a exibir estimativa de tempo para ações de IA e inclui painel operacional de saúde de providers para monitoramento interno.

Além disso, o produto já suporta rollout controlado de recursos por perfil (free, paid, test, dev) com feature flags por usuário. Isso permite testar novidades com grupos pequenos antes da liberação ampla, reduzindo risco de regressão em produção.

## Compliance Inicial (LGPD)

Implementações já ativas:

- Termos de Uso públicos (`/termos.html`)
- Política de Privacidade pública (`/privacidade.html`)
- Banner de consentimento de analytics no app
- Coleta de eventos de analytics condicionada ao consentimento

Com isso, o produto passa a operar com base mínima de transparência e governança para evolução comercial.

## Documentação Comercial e Técnica

- Este arquivo (`README.md`) descreve proposta comercial, capacidades e posicionamento do produto.
- O guia técnico-operacional está em `README-DEV.md`, com implementação, operação e manutenção para desenvolvimento.

## Planos e Acesso (Modelo Comercial)

O produto já está estruturado para operar com tiers de uso por chave ativada.

Exemplo de estratégia comercial:

- Free: entrada para aquisição
- Test/Starter: validação rápida com limite intermediário
- Paid/Pro: volume alto e recursos premium

## Execução Local

```bash
npm install
npm run dev
```

Build de produção:

```bash
npm run build
npm run preview
```

Lint:

```bash
npm run lint
```

## Variáveis de Ambiente

Configure as chaves no ambiente do Cloudflare e no frontend conforme necessidade do projeto.

## Roadmap Recomendado para Escala Comercial

- cobrança recorrente e gestão de assinatura
- trilha de onboarding para aumentar ativação
- analytics de funil (cadastro -> geração -> sessão -> retenção)
- automação de recuperação de usuários inativos
- plano institucional para cursinhos

## Licença

Defina a licença e os termos comerciais antes da publicação pública.
