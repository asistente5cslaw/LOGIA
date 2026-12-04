CREATE TABLE IF NOT EXISTS public.bien_general_reads (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.bien_general_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own Bien General state" ON public.bien_general_reads;
CREATE POLICY "Users read own Bien General state"
  ON public.bien_general_reads FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_venerable_or_admin_secretary());

DROP POLICY IF EXISTS "Users write own Bien General state" ON public.bien_general_reads;
CREATE POLICY "Users write own Bien General state"
  ON public.bien_general_reads FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users update own Bien General state" ON public.bien_general_reads;
CREATE POLICY "Users update own Bien General state"
  ON public.bien_general_reads FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
