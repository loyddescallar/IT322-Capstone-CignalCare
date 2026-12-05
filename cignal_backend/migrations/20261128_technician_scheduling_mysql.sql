-- CignalCare+ Technician Scheduling foundation.
-- Operator-controlled migration: back up and apply to staging first.
-- Appointment timestamps use Asia/Manila local wall-clock time.

ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS service_type VARCHAR(80) NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS scheduled_start DATETIME NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS scheduled_end DATETIME NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS service_duration_minutes INT NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS travel_to_customer_minutes INT NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS travel_to_next_minutes INT NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS route_distance_km DECIMAL(9,2) NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS route_provider VARCHAR(40) NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS schedule_override_reason TEXT NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS schedule_approved_by BIGINT NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS schedule_approved_at DATETIME NULL;

CREATE INDEX IF NOT EXISTS idx_technician_requests_schedule
  ON technician_requests (scheduled_start, status);

CREATE TABLE IF NOT EXISTS technician_schedule_settings (
  id SMALLINT NOT NULL PRIMARY KEY,
  opening_time TIME NOT NULL DEFAULT '07:00:00',
  closing_time TIME NOT NULL DEFAULT '18:00:00',
  slot_interval_minutes INT NOT NULL DEFAULT 30,
  travel_buffer_minutes INT NOT NULL DEFAULT 15,
  daily_capacity INT NULL,
  office_address TEXT NOT NULL,
  office_latitude DECIMAL(9,6) NULL,
  office_longitude DECIMAL(9,6) NULL,
  routing_provider VARCHAR(40) NOT NULL DEFAULT 'osrm',
  updated_by BIGINT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO technician_schedule_settings
  (id, office_address)
VALUES
  (1, 'Descallar Cignal TV Partner Store, Balayan');

CREATE TABLE IF NOT EXISTS technician_service_durations (
  service_type VARCHAR(80) NOT NULL PRIMARY KEY,
  duration_minutes INT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  updated_by BIGINT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO technician_service_durations (service_type)
VALUES
  ('Signal / Dish Repair'),
  ('Dish Realignment'),
  ('Cable Replacement'),
  ('Box Replacement'),
  ('New Installation'),
  ('Relocation'),
  ('Other');

CREATE TABLE IF NOT EXISTS technician_schedule_blocks (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  blocked_date DATE NOT NULL UNIQUE,
  reason VARCHAR(240) NOT NULL,
  created_by BIGINT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
