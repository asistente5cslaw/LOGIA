-- Saldos pendientes individuales de los hermanos.
CREATE TABLE IF NOT EXISTS public.member_pending_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL UNIQUE REFERENCES public.members(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('PAB', 'USD')),
  notes TEXT,
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_member_pending_balances_member ON public.member_pending_balances(member_id);

ALTER TABLE public.member_pending_balances ALTER COLUMN currency SET DEFAULT 'USD';
UPDATE public.member_pending_balances SET currency = 'USD' WHERE currency = 'PAB';

ALTER TABLE public.member_pending_balances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members read own pending balance" ON public.member_pending_balances;
CREATE POLICY "Members read own pending balance" ON public.member_pending_balances
  FOR SELECT TO authenticated
  USING (
    member_id = (SELECT member_id FROM public.profiles WHERE id = auth.uid())
  );

DROP POLICY IF EXISTS "Treasurer and admin manage pending balances" ON public.member_pending_balances;
CREATE POLICY "Treasurer and admin manage pending balances" ON public.member_pending_balances
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role_id IN ('tes', 'adm')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role_id IN ('tes', 'adm')
    )
  );

DROP TRIGGER IF EXISTS update_member_pending_balances_updated_at ON public.member_pending_balances;
CREATE TRIGGER update_member_pending_balances_updated_at
  BEFORE UPDATE ON public.member_pending_balances
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
