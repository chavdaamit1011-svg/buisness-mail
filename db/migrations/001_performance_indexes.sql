-- Migration 001: Targeted Performance Indexes for High-Frequency Read Queries
-- NOTE: Executed statement-by-statement (outside a transaction block) so CONCURRENTLY
-- never blocks live writes/saves on production tables.
--
-- ROLLBACK (Undo):
--   DROP INDEX CONCURRENTLY IF EXISTS idx_virtual_users_lower_email;
--   DROP INDEX CONCURRENTLY IF EXISTS idx_virtual_domains_lower_name;
--   DROP INDEX CONCURRENTLY IF EXISTS idx_user_preferences_lower_email;
--   DROP INDEX CONCURRENTLY IF EXISTS idx_sent_mail_tracking_sender_sent;
--   DROP INDEX CONCURRENTLY IF EXISTS idx_user_sessions_email_active;
--   DROP INDEX CONCURRENTLY IF EXISTS idx_login_approval_pending;
--   DROP INDEX CONCURRENTLY IF EXISTS idx_user_reports_block_lookup;
--   DROP INDEX CONCURRENTLY IF EXISTS idx_scheduled_emails_pending;
--   DROP INDEX CONCURRENTLY IF EXISTS idx_user_labels_lower_email;

-- 1. Speeds up login, session checks, and send-mail quota lookup (WHERE LOWER(email) = $1)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_virtual_users_lower_email
  ON virtual_users (LOWER(email));

-- 2. Speeds up domain lookup & /api/domains/logo/[domain] (WHERE LOWER(name) = $1)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_virtual_domains_lower_name
  ON virtual_domains (LOWER(name));

-- 3. Speeds up /api/settings GET/PATCH (WHERE LOWER(user_email) = $1)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_user_preferences_lower_email
  ON user_preferences (LOWER(user_email));

-- 4. Speeds up /api/mail/track?action=list (WHERE LOWER(sender_email) = ANY($1) ORDER BY sent_at DESC)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_sent_mail_tracking_sender_sent
  ON sent_mail_tracking (LOWER(sender_email), sent_at DESC);

-- 5. Speeds up /api/account/security active devices (WHERE LOWER(email) = $1 AND revoked = FALSE ORDER BY device_label, last_active_at DESC)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_user_sessions_email_active
  ON user_sessions (LOWER(email), device_label, last_active_at DESC)
  WHERE revoked = FALSE;

-- 6. Speeds up /api/auth/login-approval polling (WHERE LOWER(email) = $1 AND status = 'pending' AND expires_at > NOW() ORDER BY created_at DESC)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_login_approval_pending
  ON login_approval_challenges (LOWER(email), status, expires_at, created_at DESC);

-- 7. Speeds up /api/settings blocked senders & /api/reports (WHERE report_type = 'block' AND LOWER(reported_by) = $1)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_user_reports_block_lookup
  ON user_reports (report_type, LOWER(reported_by), LOWER(reported_sender), id DESC);

-- 8. Speeds up /api/mail/schedule (WHERE LOWER(user_email) = $1 AND status = ... ORDER BY scheduled_at)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_scheduled_emails_pending
  ON scheduled_emails (LOWER(user_email), status, scheduled_at);

-- 9. Speeds up /api/labels GET (WHERE LOWER(user_email) = $1)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_user_labels_lower_email
  ON user_labels (LOWER(user_email));
