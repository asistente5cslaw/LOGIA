-- Corrige el vínculo de respuestas personales para cuentas creadas antes
-- de que profiles.member_id quedara sincronizado.
CREATE OR REPLACE FUNCTION public.is_member_owner(target_member_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members m
    LEFT JOIN public.profiles p ON p.id = auth.uid()
    WHERE m.id = target_member_id
      AND m.deleted_at IS NULL
      AND m.is_active = TRUE
      AND (
        m.id = p.member_id
        OR lower(trim(COALESCE(m.email, ''))) = lower(trim(COALESCE(p.email, '')))
        OR lower(trim(COALESCE(m.email, ''))) = lower(trim(COALESCE(auth.jwt() ->> 'email', '')))
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_member_owner(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_member_owner(UUID) TO authenticated;
