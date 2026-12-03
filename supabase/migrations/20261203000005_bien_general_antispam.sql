-- Protección anti-spam para Bien General.
-- Regla: máximo 5 mensajes por usuario en 60 segundos y no repetir el mismo
-- texto dentro de 30 segundos. Se aplica en la base de datos para que no se
-- pueda saltar desde otra pestaña o una llamada directa.
CREATE OR REPLACE FUNCTION public.prevent_bien_general_spam()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recent_count INTEGER;
BEGIN
  SELECT count(*)::INTEGER
    INTO recent_count
  FROM public.bien_general_messages
  WHERE sender_id = NEW.sender_id
    AND created_at >= now() - interval '60 seconds';

  IF recent_count >= 5 THEN
    RAISE EXCEPTION 'ANTI_SPAM_RATE_LIMIT: espera antes de enviar más mensajes.' USING ERRCODE = 'P0001';
  END IF;

  IF char_length(trim(NEW.message)) > 0 AND EXISTS (
    SELECT 1
    FROM public.bien_general_messages
    WHERE sender_id = NEW.sender_id
      AND lower(trim(message)) = lower(trim(NEW.message))
      AND created_at >= now() - interval '30 seconds'
  ) THEN
    RAISE EXCEPTION 'ANTI_SPAM_DUPLICATE: este mensaje ya fue enviado.' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_bien_general_spam ON public.bien_general_messages;
CREATE TRIGGER trg_prevent_bien_general_spam
  BEFORE INSERT ON public.bien_general_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_bien_general_spam();

REVOKE ALL ON FUNCTION public.prevent_bien_general_spam() FROM PUBLIC;
