-- Conserva el rastro de los mensajes eliminados sin exponer su contenido.
ALTER TABLE public.bien_general_messages
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.bien_general_deleted_messages (
  message_id UUID PRIMARY KEY REFERENCES public.bien_general_messages(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  original_message TEXT NOT NULL DEFAULT '',
  attachment_path TEXT,
  attachment_name TEXT,
  attachment_type TEXT,
  attachment_size INTEGER,
  original_created_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  deleted_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT
);

ALTER TABLE public.bien_general_deleted_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Administrators read deleted Bien General messages" ON public.bien_general_deleted_messages;
CREATE POLICY "Administrators read deleted Bien General messages"
  ON public.bien_general_deleted_messages FOR SELECT TO authenticated
  USING (public.is_admin_or_secretary() AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.technical_role = 'admin'
  ));

CREATE OR REPLACE FUNCTION public.delete_bien_general_message(target_message_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  message_row public.bien_general_messages%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_verified_identity() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO message_row
  FROM public.bien_general_messages
  WHERE id = target_message_id AND deleted_at IS NULL
    AND sender_id = auth.uid()
  FOR UPDATE;

  IF message_row IS NULL THEN
    RAISE EXCEPTION 'El mensaje no existe o no puede eliminarse' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.bien_general_deleted_messages (
    message_id, sender_id, sender_name, original_message,
    attachment_path, attachment_name, attachment_type, attachment_size,
    original_created_at, deleted_by
  ) VALUES (
    message_row.id, message_row.sender_id, message_row.sender_name, message_row.message,
    message_row.attachment_path, message_row.attachment_name, message_row.attachment_type, message_row.attachment_size,
    message_row.created_at, auth.uid()
  );

  UPDATE public.bien_general_messages
  SET message = 'Mensaje eliminado',
      attachment_path = NULL,
      attachment_name = NULL,
      attachment_type = NULL,
      attachment_size = NULL,
      deleted_at = timezone('utc'::text, now()),
      deleted_by = auth.uid()
  WHERE id = message_row.id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_bien_general_message(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_bien_general_message(UUID) TO authenticated;

DROP POLICY IF EXISTS "Users delete own Bien General messages" ON public.bien_general_messages;
