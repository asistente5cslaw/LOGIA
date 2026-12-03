-- Guarda la tenida en la que el Taller aprobó cada acta.
ALTER TABLE public.minutes
  ADD COLUMN IF NOT EXISTS approval_event_id UUID REFERENCES public.events(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approval_event_title TEXT,
  ADD COLUMN IF NOT EXISTS approval_event_date DATE;

CREATE INDEX IF NOT EXISTS idx_minutes_approval_event_id
  ON public.minutes(approval_event_id);

CREATE OR REPLACE FUNCTION public.approve_minute_at_tenida(
  target_minute_id UUID,
  approval_event_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  selected_event RECORD;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND (
        role_id IN ('sec', 'vm', 'adm')
        OR technical_role IN ('admin', 'secretary')
      )
      AND COALESCE(access_disabled, FALSE) = FALSE
  ) THEN
    RAISE EXCEPTION 'No tienes autorización para aprobar la comunicación.' USING ERRCODE = '42501';
  END IF;

  SELECT id, title, start_date
    INTO selected_event
  FROM public.events
  WHERE id = approval_event_id
    AND event_category = 'tenida'
    AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La aprobación debe asociarse a una tenida válida.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.minutes
  SET status = 'aprobada',
      approval_event_id = selected_event.id,
      approval_event_title = selected_event.title,
      approval_event_date = selected_event.start_date,
      updated_at = now()
  WHERE id = target_minute_id
    AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró la comunicación.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_minute_at_tenida(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_minute_at_tenida(UUID, UUID) TO authenticated;
