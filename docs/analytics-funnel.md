// analytics-funnel.md - file purpose: .md code
# Analytics Funnel: consultas praticas

Este guia usa os eventos salvos em `analytics_events`.

Eventos atualmente coletados:
- `activation_success`
- `first_session`
- `card_generation`
- `paid_conversion`

## 1) Volume de eventos por dia

```sql
SELECT
  substr(event_ts, 1, 10) AS dia,
  event_name,
  COUNT(*) AS total
FROM analytics_events
GROUP BY dia, event_name
ORDER BY dia DESC, event_name;
```

## 2) Funil basico (usuarios unicos)

```sql
SELECT
  COUNT(DISTINCT CASE WHEN event_name = 'activation_success' THEN user_id END) AS ativados,
  COUNT(DISTINCT CASE WHEN event_name = 'first_session' THEN user_id END) AS primeira_sessao,
  COUNT(DISTINCT CASE WHEN event_name = 'card_generation' THEN user_id END) AS geraram_card,
  COUNT(DISTINCT CASE WHEN event_name = 'paid_conversion' THEN user_id END) AS pagos
FROM analytics_events;
```

## 3) Taxas de conversao do funil

```sql
WITH f AS (
  SELECT
    COUNT(DISTINCT CASE WHEN event_name = 'activation_success' THEN user_id END) AS ativados,
    COUNT(DISTINCT CASE WHEN event_name = 'first_session' THEN user_id END) AS primeira_sessao,
    COUNT(DISTINCT CASE WHEN event_name = 'card_generation' THEN user_id END) AS geraram_card,
    COUNT(DISTINCT CASE WHEN event_name = 'paid_conversion' THEN user_id END) AS pagos
  FROM analytics_events
)
SELECT
  ativados,
  primeira_sessao,
  geraram_card,
  pagos,
  ROUND(CASE WHEN ativados > 0 THEN (primeira_sessao * 100.0 / ativados) ELSE 0 END, 2) AS taxa_ativacao_para_primeira_sessao,
  ROUND(CASE WHEN primeira_sessao > 0 THEN (geraram_card * 100.0 / primeira_sessao) ELSE 0 END, 2) AS taxa_primeira_sessao_para_geracao,
  ROUND(CASE WHEN geraram_card > 0 THEN (pagos * 100.0 / geraram_card) ELSE 0 END, 2) AS taxa_geracao_para_pago
FROM f;
```

## 4) Usuarios com mais geracoes (top 20)

```sql
SELECT
  user_id,
  COUNT(*) AS geracoes
FROM analytics_events
WHERE event_name = 'card_generation'
GROUP BY user_id
ORDER BY geracoes DESC
LIMIT 20;
```

## 5) Serie temporal de conversoes pagas

```sql
SELECT
  substr(event_ts, 1, 10) AS dia,
  COUNT(*) AS conversoes_pagas
FROM analytics_events
WHERE event_name = 'paid_conversion'
GROUP BY dia
ORDER BY dia DESC;
```

## Executando no D1 (exemplo)

Troque `<NOME_DO_DB>` pelo nome do seu banco D1:

```bash
npx wrangler d1 execute <NOME_DO_DB> --remote --command "SELECT COUNT(*) AS total_eventos FROM analytics_events;"
```

Se quiser rodar uma query maior, salve em arquivo `.sql` e use:

```bash
npx wrangler d1 execute <NOME_DO_DB> --remote --file caminho/consulta.sql
```
