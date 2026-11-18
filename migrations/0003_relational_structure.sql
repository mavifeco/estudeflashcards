-- migrations/0003_relational_structure.sql
-- Evolução do schema do D1: tabelas relacionais de cards, logs de revisão e configurações,
-- correção de índices redundantes/únicos e suporte a expiração explícita e tokens de IA.

-- 1. Cards relacionais por usuário (substitui blob único em app_state)
CREATE TABLE IF NOT EXISTS cards (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  citation TEXT NOT NULL DEFAULT '',
  materia TEXT NOT NULL DEFAULT 'Geral',
  submateria TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  card_type TEXT NOT NULL DEFAULT 'basic',
  flagged INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  repetitions INTEGER NOT NULL DEFAULT 0,
  interval INTEGER NOT NULL DEFAULT 0,
  ease_factor REAL NOT NULL DEFAULT 2.5,
  lapses INTEGER NOT NULL DEFAULT 0,
  next_review TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  review_history_json TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_cards_user_updated ON cards(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_cards_user_status ON cards(user_id, status);

-- 2. Histórico completo de revisões (append-only com soft-delete para Desfazer/Reset)
CREATE TABLE IF NOT EXISTS review_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  rating TEXT NOT NULL,
  study_day TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  interval_before INTEGER,
  interval_after INTEGER,
  ease_after REAL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_review_logs_user_reviewed ON review_logs(user_id, reviewed_at);
CREATE INDEX IF NOT EXISTS idx_review_logs_user_day ON review_logs(user_id, study_day);
CREATE INDEX IF NOT EXISTS idx_review_logs_card ON review_logs(user_id, card_id);

-- 3. Configurações, preferências e agregados do aluno
CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY,
  daily_goal INTEGER NOT NULL DEFAULT 20,
  stats_last_goal_edit TEXT,
  dark_theme TEXT NOT NULL DEFAULT 'light',
  streak_count INTEGER NOT NULL DEFAULT 0,
  streak_last_date TEXT,
  last_fails_json TEXT NOT NULL DEFAULT '[]',
  activity_by_day_json TEXT NOT NULL DEFAULT '{}',
  revisoes_json TEXT NOT NULL DEFAULT '[]',
  caderno_json TEXT NOT NULL DEFAULT '[]',
  stats_reset_at TEXT,
  migrated_from_blob INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- 4. Correção de índices de analytics e rate limiting
DROP INDEX IF EXISTS idx_analytics_once_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_once_key ON analytics_events(once_key);
CREATE INDEX IF NOT EXISTS idx_rate_limit_window_start ON rate_limit_counters(window_start);

-- 5. Colunas adicionais em tabelas existentes (validade explícita e consumo de tokens IA)
ALTER TABLE activation_keys ADD COLUMN expires_at TEXT;
ALTER TABLE ai_request_metrics ADD COLUMN model TEXT;
ALTER TABLE ai_request_metrics ADD COLUMN prompt_tokens INTEGER;
ALTER TABLE ai_request_metrics ADD COLUMN completion_tokens INTEGER;
