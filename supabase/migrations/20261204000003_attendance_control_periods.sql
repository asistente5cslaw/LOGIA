CREATE TABLE IF NOT EXISTS public.attendance_control_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  start_date DATE NOT NULL,
  end_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT attendance_period_dates_check CHECK (end_date IS NULL OR end_date >= start_date)
);

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS attendance_period_id UUID REFERENCES public.attendance_control_periods(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_events_attendance_period_id ON public.events(attendance_period_id);

ALTER TABLE public.attendance_control_periods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users read attendance periods" ON public.attendance_control_periods;
CREATE POLICY "Authenticated users read attendance periods"
  ON public.attendance_control_periods FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Managers manage attendance periods" ON public.attendance_control_periods;
CREATE POLICY "Managers manage attendance periods"
  ON public.attendance_control_periods FOR ALL TO authenticated
  USING (public.is_venerable_or_admin_secretary())
  WITH CHECK (public.is_venerable_or_admin_secretary());

INSERT INTO public.attendance_control_periods (name, start_date, end_date, is_active)
VALUES ('2026-2027', '2026-08-18', NULL, TRUE)
ON CONFLICT (name) DO NOTHING;

UPDATE public.events AS e
SET attendance_period_id = p.id,
    updated_at = timezone('utc'::text, now())
FROM public.attendance_control_periods AS p
WHERE p.name = '2026-2027'
  AND e.body_id = 'uf21'
  AND e.event_category = 'tenida'
  AND e.start_date >= p.start_date
  AND (p.end_date IS NULL OR e.start_date <= p.end_date)
  AND e.attendance_period_id IS NULL;
