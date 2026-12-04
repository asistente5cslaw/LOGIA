-- Permite varios documentos con el mismo número base usando códigos como 12-1, 12-2.
DROP INDEX IF EXISTS public.uq_minutes_number_year_active;

-- format_number sigue siendo único entre documentos activos y conserva el código completo.
