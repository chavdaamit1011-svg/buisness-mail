-- PostgreSQL Schema for SMPT-Server (Postfix + Dovecot + Rspamd + Webmail)

CREATE TABLE IF NOT EXISTS virtual_domains (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS virtual_users (
  id SERIAL PRIMARY KEY,
  domain_id INTEGER NOT NULL REFERENCES virtual_domains(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL UNIQUE,
  password TEXT NOT NULL,
  display_name VARCHAR(255),
  quota_mb INTEGER NOT NULL DEFAULT 5120,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  role VARCHAR(32) NOT NULL DEFAULT 'user', -- 'admin' | 'user'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS virtual_aliases (
  id SERIAL PRIMARY KEY,
  domain_id INTEGER NOT NULL REFERENCES virtual_domains(id) ON DELETE CASCADE,
  source VARCHAR(255) NOT NULL,
  destination VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source, destination)
);

CREATE TABLE IF NOT EXISTS dkim_keys (
  id SERIAL PRIMARY KEY,
  domain_id INTEGER NOT NULL REFERENCES virtual_domains(id) ON DELETE CASCADE,
  selector VARCHAR(64) NOT NULL DEFAULT 'mail',
  public_key TEXT NOT NULL,
  private_key_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (domain_id, selector)
);

CREATE TABLE IF NOT EXISTS mail_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES virtual_users(id) ON DELETE SET NULL,
  sender VARCHAR(255) NOT NULL,
  recipient VARCHAR(255) NOT NULL,
  subject TEXT,
  message_id VARCHAR(255),
  status VARCHAR(32) NOT NULL DEFAULT 'queued', -- 'queued' | 'sent' | 'bounced' | 'failed'
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_virtual_users_email ON virtual_users(email);
CREATE INDEX IF NOT EXISTS idx_virtual_aliases_source ON virtual_aliases(source);
CREATE INDEX IF NOT EXISTS idx_mail_logs_sender_created ON mail_logs(sender, created_at DESC);
