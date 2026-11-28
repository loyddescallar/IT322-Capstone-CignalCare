-- CignalCare+ technician scheduling foundation.
-- Operator-controlled migration: back up first and apply to STAGING before production.
BEGIN;

ALTER TABLE public.technician_requests
  ADD COLUMN IF NOT EXISTS service_type VARCHAR(80),
  ADD COLUMN IF NOT EXISTS service_duration_minutes INTEGER,
  ADD COLUMN IF NOT EXISTS scheduled_start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS scheduled_end_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS travel_minutes_before INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS travel_minutes_after INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS schedule_override_reason TEXT;

CREATE TABLE IF NOT EXISTS public.technician_schedule_settings (
 id SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 1),
 opening_time TIME NOT NULL DEFAULT '07:00',
 closing_time TIME NOT NULL DEFAULT '18:00',
 slot_interval_minutes INTEGER NOT NULL DEFAULT 30 CHECK (slot_interval_minutes BETWEEN 5 AND 120),
 travel_buffer_minutes INTEGER NOT NULL DEFAULT 15 CHECK (travel_buffer_minutes BETWEEN 0 AND 180),
 daily_capacity INTEGER NOT NULL DEFAULT 8 CHECK (daily_capacity BETWEEN 5 AND 10),
 schedule_enabled BOOLEAN NOT NULL DEFAULT TRUE,
 route_provider VARCHAR(30) NOT NULL DEFAULT 'osrm',
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_by BIGINT NULL
);

INSERT INTO public.technician_schedule_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.technician_service_durations (
 service_type VARCHAR(80) PRIMARY KEY,
 duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 15 AND 480),
 active BOOLEAN NOT NULL DEFAULT TRUE,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.technician_service_durations (service_type, duration_minutes) VALUES
 ('Signal / Dish Repair', 90),
 ('Dish Realignment', 60),
 ('Cable Replacement', 60),
 ('Box Replacement', 45),
 ('New Installation', 120),
 ('Relocation', 120),
 ('Other', 60)
ON CONFLICT (service_type) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_technician_requests_schedule
  ON public.technician_requests (scheduled_start_at, scheduled_end_at)
  WHERE status = 'Scheduled';

ALTER TABLE public.technician_schedule_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technician_service_durations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.technician_schedule_settings,
 public.technician_service_durations FROM PUBLIC, anon, authenticated;

COMMIT;
