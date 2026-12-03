-- Chat general de la Logia: Bien General.
CREATE TABLE IF NOT EXISTS public.bien_general_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  attachment_path TEXT,
  attachment_name TEXT,
  attachment_type TEXT,
  attachment_size INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT bien_general_message_content_check CHECK (char_length(trim(message)) > 0 OR attachment_path IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_bien_general_messages_created_at
  ON public.bien_general_messages(created_at DESC);

ALTER TABLE public.bien_general_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Verified users read Bien General" ON public.bien_general_messages;
CREATE POLICY "Verified users read Bien General"
  ON public.bien_general_messages FOR SELECT TO authenticated
  USING (public.has_verified_identity());

DROP POLICY IF EXISTS "Verified users send Bien General" ON public.bien_general_messages;
CREATE POLICY "Verified users send Bien General"
  ON public.bien_general_messages FOR INSERT TO authenticated
  WITH CHECK (public.has_verified_identity() AND sender_id = auth.uid());

DROP POLICY IF EXISTS "Users delete own Bien General messages" ON public.bien_general_messages;
CREATE POLICY "Users delete own Bien General messages"
  ON public.bien_general_messages FOR DELETE TO authenticated
  USING (public.has_verified_identity() AND sender_id = auth.uid());

INSERT INTO storage.buckets (id, name, public)
VALUES ('bien-general-attachments', 'bien-general-attachments', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Verified users read Bien General attachments" ON storage.objects;
CREATE POLICY "Verified users read Bien General attachments"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'bien-general-attachments' AND public.has_verified_identity());

DROP POLICY IF EXISTS "Verified users upload Bien General attachments" ON storage.objects;
CREATE POLICY "Verified users upload Bien General attachments"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'bien-general-attachments' AND public.has_verified_identity() AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users delete own Bien General attachments" ON storage.objects;
CREATE POLICY "Users delete own Bien General attachments"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'bien-general-attachments' AND owner_id = auth.uid()::text);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'bien_general_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bien_general_messages;
  END IF;
END $$;
