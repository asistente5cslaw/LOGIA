-- El número base se conserva en minutes.number para búsquedas y reportes.
-- La unicidad se aplica al código visible completo (20, 20-2, 20-3).
DROP INDEX IF EXISTS public.uq_minutes_number_year_active;
ALTER TABLE public.minutes DROP CONSTRAINT IF EXISTS uq_minutes_number_year;
DROP INDEX IF EXISTS public.uq_minutes_format_number_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_minutes_format_number_active
  ON public.minutes (format_number)
  WHERE deleted_at IS NULL;
