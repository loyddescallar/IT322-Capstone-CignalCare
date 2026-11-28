-- CignalCare+ Technician Scheduling foundation.
-- Operator-controlled migration: back up and apply to staging first.
-- Appointment timestamps use Asia/Manila local wall-clock time (TIMESTAMP WITHOUT TIME ZONE).

ALTER TABLE technician_requests
  ADD COLUMN IF NOT EXISTS service_type VARCHAR(80) NULL,
  ADD COLUMN IF NOT EXISTS scheduled_start TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS scheduled_end TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS service_duration_minutes INTEGER NULL,
  ADD COLUMN IF NOT EXISTS travel_to_customer_minutes INTEGER NULL,
  ADD COLUMN IF NOT EXISTS travel_to_next_minutes INTEGER NULL,
  ADD COLUMN IF NOT EXISTS route_distance_km DECIMAL(9,2) NULL,
  ADD COLUMN IF NOT EXISTS route_provider VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS schedule_override_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS schedule_approved_by BIGINT NULL,
  ADD COLUMN IF NOT EXISTS schedule_approved_at TIMESTAMP NULL;

CREATE INDEX IF NOT EXISTS idx_technician_requests_schedule
  ON technician_requests (scheduled_start, status);

CREATE TABLE IF NOT EXISTS technician_schedule_settings (
  id SMALLINT PRIMARY KEY,
  opening_time TIME NOT NULL DEFAULT '07:00:00',
  closing_time TIME NOT NULL DEFAULT '18:00:00',
  slot_interval_minutes INTEGER NOT NULL DEFAULT 30,
  travel_buffer_minutes INTEGER NOT NULL DEFAULT 15,
  daily_capacity INTEGER NULL,
  office_address TEXT NOT NULL DEFAULT 'Descallar Cignal TV Partner Store, Balayan',
  office_latitude DECIMAL(9,6) NULL,
  office_longitude DECIMAL(9,6) NULL,
  routing_provider VARCHAR(40) NOT NULL DEFAULT 'osrm',
  updated_by BIGINT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

INSERT INTO technician_schedule_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS technician_service_durations (
  service_type VARCHAR(80) PRIMARY KEY,
  duration_minutes INTEGER NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by BIGINT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

INSERT INTO technician_service_durations (service_type)
VALUES
  ('Signal / Dish Repair'),
  ('Dish Realignment'),
  ('Cable Replacement'),
  ('Box Replacement'),
  ('New Installation'),
  ('Relocation'),
  ('Other')
ON CONFLICT (service_type) DO NOTHING;

CREATE TABLE IF NOT EXISTS technician_schedule_blocks (
  id BIGSERIAL PRIMARY KEY,
  blocked_date DATE NOT NULL UNIQUE,
  reason VARCHAR(240) NOT NULL,
  created_by BIGINT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE public.technician_schedule_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technician_service_durations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technician_schedule_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.technician_schedule_settings,
  public.technician_service_durations,
  public.technician_schedule_blocks FROM PUBLIC, anon, authenticated;
