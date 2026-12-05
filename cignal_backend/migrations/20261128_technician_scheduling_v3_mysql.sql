-- CignalCare+ Technician Scheduling v2: aligned MySQL schema contract.
-- This migration is operator-controlled and is never run by HTTP startup.

ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS service_type VARCHAR(80) NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS scheduled_start DATETIME NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS scheduled_end DATETIME NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS service_duration_minutes INT NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS travel_to_customer_minutes INT NOT NULL DEFAULT 0;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS travel_to_next_minutes INT NOT NULL DEFAULT 0;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS route_distance_km DECIMAL(9,2) NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS route_provider VARCHAR(40) NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS schedule_override_reason TEXT NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS schedule_approved_by BIGINT NULL;
ALTER TABLE technician_requests ADD COLUMN IF NOT EXISTS schedule_approved_at DATETIME NULL;

CREATE INDEX idx_technician_requests_schedule
  ON technician_requests (scheduled_start, status);

CREATE TABLE IF NOT EXISTS technician_schedule_settings (
  id SMALLINT NOT NULL PRIMARY KEY,
  opening_time TIME NOT NULL DEFAULT '07:00:00',
  closing_time TIME NOT NULL DEFAULT '18:00:00',
  slot_interval_minutes INT NOT NULL DEFAULT 30,
  travel_buffer_minutes INT NOT NULL DEFAULT 15,
  daily_capacity INT NOT NULL DEFAULT 8,
  office_address TEXT NOT NULL,
  office_latitude DECIMAL(9,6) NULL,
  office_longitude DECIMAL(9,6) NULL,
  routing_provider VARCHAR(40) NOT NULL DEFAULT 'osrm',
  updated_by BIGINT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO technician_schedule_settings (id, office_address)
VALUES (1, 'Descallar Cignal TV Partner Store, WQW4+77X, Palico-Balayan-Batangas Rd, Balayan, Batangas, Philippines');

UPDATE technician_schedule_settings
SET office_address = 'Descallar Cignal TV Partner Store, WQW4+77X, Palico-Balayan-Batangas Rd, Balayan, Batangas, Philippines'
WHERE id = 1 AND (office_address IS NULL OR office_address = '' OR office_address = 'Descallar Cignal TV Partner Store, Balayan');

CREATE TABLE IF NOT EXISTS technician_service_durations (
  service_type VARCHAR(80) NOT NULL PRIMARY KEY,
  duration_minutes INT NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  updated_by BIGINT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO technician_service_durations (service_type, duration_minutes, is_active) VALUES
  ('Signal / Dish Repair', 90, 1),
  ('Dish Realignment', 60, 1),
  ('Cable Replacement', 60, 1),
  ('Box Replacement', 45, 1),
  ('New Installation', 120, 1),
  ('Relocation', 120, 1),
  ('Other', 60, 1);

UPDATE technician_service_durations
SET duration_minutes = CASE service_type
  WHEN 'Signal / Dish Repair' THEN 90
  WHEN 'Dish Realignment' THEN 60
  WHEN 'Cable Replacement' THEN 60
  WHEN 'Box Replacement' THEN 45
  WHEN 'New Installation' THEN 120
  WHEN 'Relocation' THEN 120
  ELSE 60
END
WHERE duration_minutes IS NULL OR duration_minutes < 15;

UPDATE technician_schedule_settings
SET daily_capacity = 8
WHERE daily_capacity IS NULL OR daily_capacity < 1 OR daily_capacity > 10;

ALTER TABLE technician_schedule_settings MODIFY daily_capacity INT NOT NULL DEFAULT 8;

CREATE TABLE IF NOT EXISTS technician_schedule_blocks (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  blocked_date DATE NOT NULL UNIQUE,
  reason VARCHAR(240) NOT NULL,
  created_by BIGINT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


-- V3 re-normalization for databases that previously recorded V2 with the legacy defaults.
UPDATE technician_schedule_settings
SET office_address = 'Descallar Cignal TV Partner Store, WQW4+77X, Palico-Balayan-Batangas Rd, Balayan, Batangas, Philippines'
WHERE id = 1
  AND (office_address IS NULL OR office_address = '' OR office_address = 'Descallar Cignal TV Partner Store, Balayan');
UPDATE technician_schedule_settings
SET daily_capacity = 8
WHERE daily_capacity IS NULL OR daily_capacity < 1 OR daily_capacity > 10;
ALTER TABLE technician_schedule_settings MODIFY daily_capacity INT NOT NULL DEFAULT 8;
