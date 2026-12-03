-- Permite a cada hermano editar sus propios mensajes de Bien General sin límite de tiempo.
ALTER TABLE public.bien_general_messages
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

DROP POLICY IF EXISTS "Users update own Bien General messages" ON public.bien_general_messages;
CREATE POLICY "Users update own Bien General messages"
  ON public.bien_general_messages FOR UPDATE TO authenticated
  USING (public.has_verified_identity() AND sender_id = auth.uid())
  WITH CHECK (public.has_verified_identity() AND sender_id = auth.uid());
