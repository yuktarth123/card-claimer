-- Track when opted-in buyers have been notified so admins can run bulk
-- WhatsApp follow-ups without double-messaging anyone.
ALTER TABLE public.coming_soon_notifications
  ADD COLUMN IF NOT EXISTS notified_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_coming_soon_notifications_unnotified
  ON public.coming_soon_notifications (card_id, created_at DESC)
  WHERE notified_at IS NULL AND buyer_phone IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_opt_ins_for_card(_card_id uuid)
RETURNS TABLE(id uuid, buyer_name text, buyer_phone text, notified_at timestamptz, created_at timestamptz)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT DISTINCT ON (TRIM(buyer_phone))
    id,
    NULLIF(TRIM(buyer_name), '') AS buyer_name,
    TRIM(buyer_phone) AS buyer_phone,
    notified_at,
    created_at
  FROM public.coming_soon_notifications
  WHERE card_id = _card_id
    AND buyer_phone IS NOT NULL
    AND TRIM(buyer_phone) <> ''
  ORDER BY TRIM(buyer_phone), (notified_at IS NULL) DESC, created_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.mark_opt_ins_notified(_card_id uuid, _buyer_phones text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  updated_count integer;
BEGIN
  UPDATE public.coming_soon_notifications
  SET notified_at = now()
  WHERE card_id = _card_id
    AND TRIM(buyer_phone) = ANY(_buyer_phones)
    AND notified_at IS NULL;
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN updated_count;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.get_opt_ins_for_card(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_opt_ins_notified(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_opt_ins_for_card(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_opt_ins_notified(uuid, text[]) TO authenticated;
