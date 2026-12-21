-- Auto-send coming soon emails via pg_net when a card transitions into
-- Pre-Order (is_preorder: false -> true) or Live (status: coming_soon -> in_stock).

-- Ensure a strong random internal secret exists in private.webhook_config.
UPDATE private.webhook_config
SET internal_webhook_secret = encode(gen_random_bytes(32), 'hex')
WHERE id = 1
  AND (internal_webhook_secret IS NULL OR internal_webhook_secret = '');

-- Constant-ish secret verifier restricted exclusively to service_role.
CREATE OR REPLACE FUNCTION public.verify_internal_webhook_secret(_secret text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM private.webhook_config
    WHERE id = 1
      AND internal_webhook_secret IS NOT NULL
      AND internal_webhook_secret <> ''
      AND internal_webhook_secret = _secret
  );
$function$;

REVOKE ALL ON FUNCTION public.verify_internal_webhook_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_internal_webhook_secret(text) TO service_role;

CREATE OR REPLACE FUNCTION public.trigger_coming_soon_email_notifications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_mode text := NULL;
  v_secret text;
BEGIN
  IF COALESCE(OLD.is_preorder, false) = false AND COALESCE(NEW.is_preorder, false) = true THEN
    v_mode := 'pre_order';
  ELSIF OLD.status = 'coming_soon' AND NEW.status = 'in_stock' AND COALESCE(NEW.is_preorder, false) = false THEN
    v_mode := 'live';
  END IF;

  IF v_mode IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.coming_soon_notifications
    WHERE card_id = NEW.id
      AND buyer_email IS NOT NULL
      AND TRIM(buyer_email) <> ''
      AND notified_at IS NULL
  ) THEN
    RETURN NEW;
  END IF;

  SELECT internal_webhook_secret INTO v_secret
  FROM private.webhook_config
  WHERE id = 1;

  IF v_secret IS NOT NULL AND v_secret <> '' THEN
    PERFORM net.http_post(
      url := 'https://govervcxumkbpmnnotpr.supabase.co/functions/v1/notify-coming-soon-email',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-internal-secret', v_secret
      ),
      body := jsonb_build_object(
        'card_id', NEW.id,
        'mode', v_mode
      )
    );
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trigger_coming_soon_email_notifications() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_coming_soon_email_notifications ON public.cards;
CREATE TRIGGER trg_coming_soon_email_notifications
  AFTER UPDATE OF status, is_preorder ON public.cards
  FOR EACH ROW
  EXECUTE FUNCTION public.trigger_coming_soon_email_notifications();
