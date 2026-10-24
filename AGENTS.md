# Regras do projeto EstudeFlashcards

## Documentação viva do sistema (obrigatório)

- `docs/SISTEMA.md` é o documento-mestre do funcionamento do sistema.
- Toda vez que você alterar, criar ou remover código, **ou descobrir algo novo** sobre como o sistema funciona, atualize `docs/SISTEMA.md` seguindo a skill `documentador-sistema` (`.agents/skills/documentador-sistema/SKILL.md`).
- Um hook `Stop` (`.agents/hooks.json` → `.agents/scripts/docs-sync.mjs`) impede encerrar o trabalho enquanto o código estiver fora de sincronia com a documentação.
- Ao terminar de documentar, rode `node .agents/scripts/docs-sync.mjs --mark`.
- Para checar manualmente: `node .agents/scripts/docs-sync.mjs --check`.
