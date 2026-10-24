-- migrations/0001_initial_schema.sql
-- Schema inicial completo do banco Cloudflare D1 (SQLite) do EstudeFlashcards

-- 1. Usuários
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  name TEXT,
  google_id TEXT UNIQUE,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id);

-- 2. Chaves de Ativação
CREATE TABLE IF NOT EXISTS activation_keys (
  key TEXT PRIMARY KEY,
  type TEXT NOT NULL, -- 'paid', 'test', 'dev', 'expired', 'deleted'
  used_by TEXT,       -- user_id que ativou a chave
  activated_at TEXT,  -- data/hora ISO da ativação
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_activation_keys_used_by ON activation_keys(used_by);
CREATE INDEX IF NOT EXISTS idx_activation_keys_type ON activation_keys(type);

-- 3. Log de Gerações Diárias (Controle de Cota de IA)
CREATE TABLE IF NOT EXISTS generation_log (
  user_id TEXT NOT NULL,
  log_date TEXT NOT NULL, -- formato YYYY-MM-DD
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, log_date)
);

CREATE INDEX IF NOT EXISTS idx_generation_log_user_date ON generation_log(user_id, log_date);

-- 4. Estado da Aplicação (Sincronização na Nuvem)
CREATE TABLE IF NOT EXISTS app_state (
  id TEXT PRIMARY KEY, -- 'state-<user_id>'
  data TEXT NOT NULL,  -- JSON serializado contendo cards, reviews, streak, etc.
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 5. Métricas Operacionais de IA
CREATE TABLE IF NOT EXISTS ai_request_metrics (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  status TEXT NOT NULL,
  user_id TEXT,
  key_type TEXT,
  mode TEXT,
  request_id TEXT,
  duration_ms INTEGER NOT NULL,
  provider_final TEXT,
  providers_json TEXT,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_metrics_user_created ON ai_request_metrics(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_metrics_created ON ai_request_metrics(created_at);

-- 6. Contadores de Rate Limiting
CREATE TABLE IF NOT EXISTS rate_limit_counters (
  scope TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (scope, scope_id, endpoint, window_start)
);

-- 7. Overrides de Entitlements (Limites/Permissões)
CREATE TABLE IF NOT EXISTS user_entitlement_overrides (
  user_id TEXT NOT NULL,
  entitlement_key TEXT NOT NULL,
  entitlement_value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, entitlement_key)
);

-- 8. Feature Flags por Usuário
CREATE TABLE IF NOT EXISTS user_feature_flags (
  user_id TEXT NOT NULL,
  flag_name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, flag_name)
);

-- 9. Eventos de Telemetria / Analytics
CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  event_ts TEXT NOT NULL,
  once_key TEXT,
  metadata TEXT
);

CREATE INDEX IF NOT EXISTS idx_analytics_user_event ON analytics_events(user_id, event_name);
CREATE INDEX IF NOT EXISTS idx_analytics_once_key ON analytics_events(once_key);
