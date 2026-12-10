CREATE TABLE IF NOT EXISTS public.attendance_permanent_visitors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL UNIQUE REFERENCES public.attendance_control_periods(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.attendance_permanent_visitor_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  permanent_visitor_id UUID NOT NULL REFERENCES public.attendance_permanent_visitors(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  attended BOOLEAN NOT NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (permanent_visitor_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_permanent_visitor_records_event
  ON public.attendance_permanent_visitor_records(event_id);

ALTER TABLE public.attendance_permanent_visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_permanent_visitor_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users view permanent visitors" ON public.attendance_permanent_visitors;
CREATE POLICY "Authenticated users view permanent visitors"
  ON public.attendance_permanent_visitors FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Managers manage permanent visitors" ON public.attendance_permanent_visitors;
CREATE POLICY "Managers manage permanent visitors"
  ON public.attendance_permanent_visitors FOR ALL TO authenticated
  USING (public.is_venerable_or_admin_secretary())
  WITH CHECK (public.is_venerable_or_admin_secretary());

DROP POLICY IF EXISTS "Authenticated users view permanent visitor records" ON public.attendance_permanent_visitor_records;
CREATE POLICY "Authenticated users view permanent visitor records"
  ON public.attendance_permanent_visitor_records FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Managers manage permanent visitor records" ON public.attendance_permanent_visitor_records;
CREATE POLICY "Managers manage permanent visitor records"
  ON public.attendance_permanent_visitor_records FOR ALL TO authenticated
  USING (public.is_venerable_or_admin_secretary())
  WITH CHECK (public.is_venerable_or_admin_secretary());

CREATE TRIGGER trg_attendance_permanent_visitors_updated_at
  BEFORE UPDATE ON public.attendance_permanent_visitors
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

