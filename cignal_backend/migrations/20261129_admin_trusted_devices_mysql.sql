-- FD-02: run manually only after a verified backup and staging review.
-- No HTTP handler or server startup applies this migration.
CREATE TABLE IF NOT EXISTS admin_trusted_devices (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  user_id INT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  session_version INT NOT NULL,
  expires_at_ms BIGINT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at TIMESTAMP NULL DEFAULT NULL,
  INDEX idx_admin_trusted_user_expiry (user_id, expires_at_ms),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
