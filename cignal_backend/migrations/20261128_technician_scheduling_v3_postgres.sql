BEGIN;

-- CignalCare+ Technician Scheduling v2: same column contract as the MySQL migration.
-- Appointment values are Manila local wall-clock timestamps (without timezone).

ALTER TABLE public.technician_requests
  ADD COLUMN IF NOT EXISTS service_type VARCHAR(80),
  ADD COLUMN IF NOT EXISTS scheduled_start TIMESTAMP WITHOUT TIME ZONE,
  ADD COLUMN IF NOT EXISTS scheduled_end TIMESTAMP WITHOUT TIME ZONE,
  ADD COLUMN IF NOT EXISTS service_duration_minutes INTEGER,
  ADD COLUMN IF NOT EXISTS travel_to_customer_minutes INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS travel_to_next_minutes INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS route_distance_km NUMERIC(9,2),
  ADD COLUMN IF NOT EXISTS route_provider VARCHAR(40),
  ADD COLUMN IF NOT EXISTS schedule_override_reason TEXT,
  ADD COLUMN IF NOT EXISTS schedule_approved_by BIGINT,
  ADD COLUMN IF NOT EXISTS schedule_approved_at TIMESTAMP WITHOUT TIME ZONE;

-- V1 used TIMESTAMPTZ. Convert legacy values to Manila wall-clock timestamps;
-- if V2 columns are already timestamp-without-time-zone, this is a no-shift cast.
ALTER TABLE public.technician_requests
  ALTER COLUMN scheduled_start TYPE TIMESTAMP WITHOUT TIME ZONE USING
    CASE WHEN pg_typeof(scheduled_start)::text = 'timestamp with time zone'
      THEN (scheduled_start AT TIME ZONE 'Asia/Manila')::timestamp without time zone
      ELSE scheduled_start::timestamp without time zone END,
  ALTER COLUMN scheduled_end TYPE TIMESTAMP WITHOUT TIME ZONE USING
    CASE WHEN pg_typeof(scheduled_end)::text = 'timestamp with time zone'
      THEN (scheduled_end AT TIME ZONE 'Asia/Manila')::timestamp without time zone
      ELSE scheduled_end::timestamp without time zone END,
  ALTER COLUMN schedule_approved_at TYPE TIMESTAMP WITHOUT TIME ZONE USING
    CASE WHEN pg_typeof(schedule_approved_at)::text = 'timestamp with time zone'
      THEN (schedule_approved_at AT TIME ZONE 'Asia/Manila')::timestamp without time zone
      ELSE schedule_approved_at::timestamp without time zone END;

CREATE INDEX IF NOT EXISTS idx_technician_requests_schedule
  ON public.technician_requests (scheduled_start, status);

CREATE TABLE IF NOT EXISTS public.technician_schedule_settings (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  opening_time TIME NOT NULL DEFAULT '07:00',
  closing_time TIME NOT NULL DEFAULT '18:00',
  slot_interval_minutes INTEGER NOT NULL DEFAULT 30,
  travel_buffer_minutes INTEGER NOT NULL DEFAULT 15,
  daily_capacity INTEGER NOT NULL DEFAULT 8,
  office_address TEXT NOT NULL DEFAULT 'Descallar Cignal TV Partner Store, WQW4+77X, Palico-Balayan-Batangas Rd, Balayan, Batangas, Philippines',
  office_latitude NUMERIC(9,6),
  office_longitude NUMERIC(9,6),
  routing_provider VARCHAR(40) NOT NULL DEFAULT 'osrm',
  updated_by BIGINT,
  updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
);

ALTER TABLE public.technician_schedule_settings
  ADD COLUMN IF NOT EXISTS office_address TEXT NOT NULL DEFAULT 'Descallar Cignal TV Partner Store, WQW4+77X, Palico-Balayan-Batangas Rd, Balayan, Batangas, Philippines',
  ADD COLUMN IF NOT EXISTS office_latitude NUMERIC(9,6),
  ADD COLUMN IF NOT EXISTS office_longitude NUMERIC(9,6),
  ADD COLUMN IF NOT EXISTS routing_provider VARCHAR(40) NOT NULL DEFAULT 'osrm',
  ADD COLUMN IF NOT EXISTS updated_by BIGINT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW();

ALTER TABLE public.technician_schedule_settings
  DROP CONSTRAINT IF EXISTS technician_schedule_settings_daily_capacity_check;
UPDATE public.technician_schedule_settings
  SET daily_capacity = 8
  WHERE daily_capacity IS NULL OR daily_capacity < 1 OR daily_capacity > 10;
ALTER TABLE public.technician_schedule_settings
  ALTER COLUMN daily_capacity SET DEFAULT 8,
  ALTER COLUMN daily_capacity SET NOT NULL;
ALTER TABLE public.technician_schedule_settings
  ADD CONSTRAINT technician_schedule_settings_daily_capacity_check
  CHECK (daily_capacity BETWEEN 1 AND 10);

-- Normalize legacy V1 timestamp columns on the settings table as well.
ALTER TABLE public.technician_schedule_settings
  ALTER COLUMN updated_at TYPE TIMESTAMP WITHOUT TIME ZONE USING
    CASE WHEN pg_typeof(updated_at)::text = 'timestamp with time zone'
      THEN (updated_at AT TIME ZONE 'Asia/Manila')::timestamp without time zone
      ELSE updated_at::timestamp without time zone END;

INSERT INTO public.technician_schedule_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

UPDATE public.technician_schedule_settings
SET office_address = 'Descallar Cignal TV Partner Store, WQW4+77X, Palico-Balayan-Batangas Rd, Balayan, Batangas, Philippines'
WHERE id = 1
  AND (office_address IS NULL OR office_address = '' OR office_address = 'Descallar Cignal TV Partner Store, Balayan');

CREATE TABLE IF NOT EXISTS public.technician_service_durations (
  service_type VARCHAR(80) PRIMARY KEY,
  duration_minutes INTEGER NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by BIGINT,
  updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
);

ALTER TABLE public.technician_service_durations
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS updated_by BIGINT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW();

INSERT INTO public.technician_service_durations (service_type, duration_minutes, is_active) VALUES
  ('Signal / Dish Repair', 90, TRUE),
  ('Dish Realignment', 60, TRUE),
  ('Cable Replacement', 60, TRUE),
  ('Box Replacement', 45, TRUE),
  ('New Installation', 120, TRUE),
  ('Relocation', 120, TRUE),
  ('Other', 60, TRUE)
ON CONFLICT (service_type) DO NOTHING;

ALTER TABLE public.technician_service_durations
  ALTER COLUMN updated_at TYPE TIMESTAMP WITHOUT TIME ZONE USING
    CASE WHEN pg_typeof(updated_at)::text = 'timestamp with time zone'
      THEN (updated_at AT TIME ZONE 'Asia/Manila')::timestamp without time zone
      ELSE updated_at::timestamp without time zone END;

UPDATE public.technician_service_durations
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

CREATE TABLE IF NOT EXISTS public.technician_schedule_blocks (
  id BIGSERIAL PRIMARY KEY,
  blocked_date DATE NOT NULL UNIQUE,
  reason VARCHAR(240) NOT NULL,
  created_by BIGINT,
  created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
);

ALTER TABLE public.technician_schedule_blocks
  ALTER COLUMN created_at TYPE TIMESTAMP WITHOUT TIME ZONE USING
    CASE WHEN pg_typeof(created_at)::text = 'timestamp with time zone'
      THEN (created_at AT TIME ZONE 'Asia/Manila')::timestamp without time zone
      ELSE created_at::timestamp without time zone END;


-- Keep the scheduling tables private to the trusted backend, including on a V2-only install.
ALTER TABLE public.technician_schedule_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technician_service_durations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technician_schedule_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE
  public.technician_schedule_settings,
  public.technician_service_durations,
  public.technician_schedule_blocks
FROM PUBLIC, anon, authenticated;


-- V3 re-normalization for databases that previously recorded V2 with the legacy defaults.
UPDATE public.technician_schedule_settings
SET office_address = 'Descallar Cignal TV Partner Store, WQW4+77X, Palico-Balayan-Batangas Rd, Balayan, Batangas, Philippines'
WHERE id = 1
  AND (office_address IS NULL OR office_address = '' OR office_address = 'Descallar Cignal TV Partner Store, Balayan');
UPDATE public.technician_schedule_settings
SET daily_capacity = 8
WHERE daily_capacity IS NULL OR daily_capacity < 1 OR daily_capacity > 10;
ALTER TABLE public.technician_schedule_settings
  DROP CONSTRAINT IF EXISTS technician_schedule_settings_daily_capacity_check;
ALTER TABLE public.technician_schedule_settings
  ALTER COLUMN daily_capacity SET DEFAULT 8,
  ALTER COLUMN daily_capacity SET NOT NULL;
ALTER TABLE public.technician_schedule_settings
  ADD CONSTRAINT technician_schedule_settings_daily_capacity_check
  CHECK (daily_capacity BETWEEN 1 AND 10);
ALTER TABLE public.technician_schedule_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technician_service_durations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technician_schedule_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE
  public.technician_schedule_settings,
  public.technician_service_durations,
  public.technician_schedule_blocks
FROM PUBLIC, anon, authenticated;

COMMIT;
