-- La edición de mensajes de Bien General solo está permitida durante los
-- primeros tres minutos desde su creación.
DROP POLICY IF EXISTS "Users update own Bien General messages" ON public.bien_general_messages;
CREATE POLICY "Users update own Bien General messages"
  ON public.bien_general_messages FOR UPDATE TO authenticated
  USING (
    public.has_verified_identity()
    AND sender_id = auth.uid()
    AND created_at >= now() - interval '3 minutes'
  )
  WITH CHECK (
    public.has_verified_identity()
    AND sender_id = auth.uid()
    AND created_at >= now() - interval '3 minutes'
  );
