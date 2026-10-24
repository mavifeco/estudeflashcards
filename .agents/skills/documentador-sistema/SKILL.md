---
name: documentador-sistema
description: Cria e mantém a documentação viva do sistema EstudeFlashcards em docs/SISTEMA.md. Use SEMPRE que o código (src/, functions/, public/, scripts/, package.json, configs) for criado, alterado ou removido, quando você descobrir algo novo sobre o funcionamento do sistema (regra de negócio, fluxo, bug, limitação, variável de ambiente), ou quando o hook "documentador-sistema" avisar que a documentação está desatualizada.
---

# Documentador do Sistema

Objetivo: **todo o funcionamento do sistema fica registrado em `docs/SISTEMA.md`**. Esse é o documento-mestre; ele deve refletir o código real, não o que se imagina que ele faça.

## Quando rodar

- Após qualquer mudança em código (criação, edição, remoção, renomeação).
- Quando descobrir algo ao ler o código (comportamento não óbvio, regra implícita, inconsistência, dívida técnica).
- Quando o hook Stop retornar "O código mudou desde a última atualização de docs/SISTEMA.md".

## Procedimento

1. Rode `node .agents/scripts/docs-sync.mjs --check` para listar arquivos novos/modificados/removidos desde a última sincronização.
2. **Leia os arquivos listados** (não documente de memória). Para mudanças grandes, leia também quem os chama/consome.
3. Atualize apenas as seções afetadas de `docs/SISTEMA.md`, mantendo a estrutura abaixo. Remova o que deixou de existir (ex.: endpoints, flags, variáveis, abas removidas).
4. Adicione uma entrada no topo da seção **Histórico de mudanças** (data `AAAA-MM-DD`, o que mudou, arquivos).
5. Registre descobertas na seção **Descobertas e pontos de atenção**; mova para o histórico quando resolvidas.
6. Atualize a data em "Última atualização" no topo.
7. Finalize com `node .agents/scripts/docs-sync.mjs --mark` para registrar que a documentação está em dia.

## Estrutura obrigatória de `docs/SISTEMA.md`

1. Visão geral e objetivo do produto
2. Stack e arquitetura (frontend, backend, banco, IA, hospedagem)
3. Estrutura de pastas e arquivos (função de cada módulo)
4. Fluxos principais (login, ativação de chave, geração de cards por IA, estudo/SRS, sincronização, estatísticas)
5. Frontend: componentes, hooks, store, estado e persistência local
6. Backend: endpoints (método, auth, entrada, saída, erros), libs compartilhadas
7. Modelo de dados (tabelas D1, campos, criação automática)
8. Regras de negócio (tipos de usuário/chave, SRS, limites, rate limit, entitlements, feature flags)
9. Integrações externas (Google OAuth, provedores de IA, analytics, Sentry)
10. Variáveis de ambiente (nome, obrigatória?, efeito) — **nunca incluir valores reais/segredos**
11. Build, execução local, deploy e scripts
12. Descobertas e pontos de atenção
13. Histórico de mudanças

## Regras

- Documente em português, de forma objetiva, com caminhos de arquivo em `crases`.
- Verifique antes de afirmar: se um README/doc antigo contradiz o código, o código vence — corrija o doc e registre a divergência.
- Nunca copie segredos de `.env`, `.dev.vars` ou chaves no documento.
- Não crie documentos paralelos; docs específicos (ex.: `docs/analytics-funnel.md`) são apenas referenciados a partir do SISTEMA.md.
- Mudança só em comentários/formatação sem efeito funcional: basta rodar `--mark`.
