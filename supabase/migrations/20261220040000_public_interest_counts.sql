-- Privacy-safe aggregate counts of interested buyers for coming_soon items.
-- Returns counts only (never names, phone numbers, or session IDs).
CREATE OR REPLACE FUNCTION public.get_coming_soon_interest_counts()
RETURNS TABLE(card_id uuid, interested_count bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    n.card_id,
    COUNT(DISTINCT COALESCE(NULLIF(TRIM(n.buyer_phone), ''), NULLIF(TRIM(n.buyer_session_id), ''), n.id::text))::bigint AS interested_count
  FROM public.coming_soon_notifications n
  JOIN public.cards c ON c.id = n.card_id
  WHERE c.status = 'coming_soon'
  GROUP BY n.card_id;
$function$;

CREATE OR REPLACE FUNCTION public.get_coming_soon_interest_count(_card_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    COUNT(DISTINCT COALESCE(NULLIF(TRIM(n.buyer_phone), ''), NULLIF(TRIM(n.buyer_session_id), ''), n.id::text))::bigint
  FROM public.coming_soon_notifications n
  JOIN public.cards c ON c.id = n.card_id
  WHERE n.card_id = _card_id
    AND c.status = 'coming_soon';
$function$;

REVOKE EXECUTE ON FUNCTION public.get_coming_soon_interest_counts() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_coming_soon_interest_count(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_coming_soon_interest_counts() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_coming_soon_interest_count(uuid) TO anon, authenticated;
