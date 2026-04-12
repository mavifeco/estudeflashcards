-- Useful SQL queries for ai_request_metrics (D1 / SQLite compatible)
-- Save this file for admins/operators to run against the DB (via d1 shell or sqlite3)

-- 1) Top providers by attempts and error rate in the last 24 hours
-- Columns: provider_final, attempts, errors, error_rate
SELECT provider_final,
       COUNT(*) AS attempts,
       SUM(CASE WHEN status != 'success' THEN 1 ELSE 0 END) AS errors,
       ROUND(CAST(SUM(CASE WHEN status != 'success' THEN 1 ELSE 0 END) AS FLOAT) / COUNT(*), 4) AS error_rate
FROM ai_request_metrics
WHERE created_at >= datetime('now', '-24 hours')
GROUP BY provider_final
ORDER BY attempts DESC;

-- 2) Counts by endpoint in the last 24 hours
SELECT endpoint, COUNT(*) AS attempts, SUM(CASE WHEN status='success' THEN 1 ELSE 0 END) AS successes
FROM ai_request_metrics
WHERE created_at >= datetime('now', '-24 hours')
GROUP BY endpoint
ORDER BY attempts DESC;

-- 3) Top slow requests (duration_ms) in last 7 days
SELECT id, created_at, endpoint, duration_ms, provider_final, error_code, error_message
FROM ai_request_metrics
WHERE created_at >= datetime('now', '-7 days')
ORDER BY duration_ms DESC
LIMIT 200;

-- 4) Recent distinct errors (most frequent) in last 72 hours
SELECT error_code, error_message, COUNT(*) AS occurrences
FROM ai_request_metrics
WHERE created_at >= datetime('now', '-72 hours') AND error_code IS NOT NULL
GROUP BY error_code, error_message
ORDER BY occurrences DESC
LIMIT 100;

-- 5) P50 / P90 latency per endpoint in last 1 hour (approx using window functions)
WITH ordered AS (
  SELECT endpoint, duration_ms,
         row_number() OVER (PARTITION BY endpoint ORDER BY duration_ms) AS rn,
         count(*) OVER (PARTITION BY endpoint) AS cnt
  FROM ai_request_metrics
  WHERE created_at >= datetime('now', '-1 hours')
)
SELECT endpoint,
       MAX(CASE WHEN rn = CAST((cnt+1)/2 AS INTEGER) THEN duration_ms END) AS p50,
       MAX(CASE WHEN rn = CAST(cnt*0.9 AS INTEGER) THEN duration_ms END) AS p90,
       MAX(cnt) AS sample_size
FROM ordered
GROUP BY endpoint
ORDER BY sample_size DESC;

-- 6) Provider attempt breakdown for a single request id (inspect providers_json)
-- Replace :REQUEST_ID with the actual id
SELECT id, created_at, endpoint, provider_final, providers_json
FROM ai_request_metrics
WHERE id = ':REQUEST_ID';

-- 7) Count by key_type (dev/standard) in last 30 days
SELECT key_type, COUNT(*) AS attempts
FROM ai_request_metrics
WHERE created_at >= datetime('now', '-30 days')
GROUP BY key_type
ORDER BY attempts DESC;

-- 8) Retention cleanup pattern (example): delete very old rows older than 180 days
-- WARNING: only run if you have backups and retention policy.
-- DELETE FROM ai_request_metrics WHERE created_at < datetime('now', '-180 days');
