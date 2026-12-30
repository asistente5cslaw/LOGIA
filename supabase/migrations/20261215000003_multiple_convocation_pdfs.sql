CREATE TABLE IF NOT EXISTS public.event_convocation_pdfs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  file_size INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_event_convocation_pdfs_event ON public.event_convocation_pdfs(event_id, created_at);
ALTER TABLE public.event_convocation_pdfs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authorized users view convocation attachments" ON public.event_convocation_pdfs;
CREATE POLICY "Authorized users view convocation attachments" ON public.event_convocation_pdfs
  FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.events e WHERE e.id = event_id AND e.deleted_at IS NULL));

DROP POLICY IF EXISTS "Secretaries manage convocation attachments" ON public.event_convocation_pdfs;
CREATE POLICY "Secretaries manage convocation attachments" ON public.event_convocation_pdfs
  FOR ALL TO authenticated USING (public.is_admin_or_secretary()) WITH CHECK (public.is_admin_or_secretary());

INSERT INTO public.event_convocation_pdfs (event_id, path, file_name, file_size)
SELECT id, convocation_pdf_url, COALESCE(convocation_pdf_file_name, 'convocatoria.pdf'), convocation_pdf_file_size
FROM public.events WHERE convocation_pdf_url IS NOT NULL ON CONFLICT (path) DO NOTHING;
