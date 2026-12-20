-- Record buyer opt-ins when they click "Notify Me on WhatsApp" for a coming_soon item,
-- and expose aggregate + recent opt-in analytics strictly to authenticated admins.
CREATE TABLE IF NOT EXISTS public.coming_soon_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id uuid NOT NULL REFERENCES public.cards(id) ON DELETE CASCADE,
  card_name text NOT NULL,
  buyer_name text,
  buyer_phone text,
  buyer_session_id text,
  source text NOT NULL DEFAULT 'card_tile' CHECK (source = ANY (ARRAY['card_tile'::text, 'detail_page'::text])),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coming_soon_notifications_created_at
  ON public.coming_soon_notifications (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_coming_soon_notifications_card_created
  ON public.coming_soon_notifications (card_id, created_at DESC);

ALTER TABLE public.coming_soon_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated can view coming soon notifications" ON public.coming_soon_notifications;
CREATE POLICY "Authenticated can view coming soon notifications"
  ON public.coming_soon_notifications
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated can delete coming soon notifications" ON public.coming_soon_notifications;
CREATE POLICY "Authenticated can delete coming soon notifications"
  ON public.coming_soon_notifications
  FOR DELETE
  TO authenticated
  USING (true);

GRANT SELECT, DELETE ON public.coming_soon_notifications TO authenticated;
REVOKE ALL ON public.coming_soon_notifications FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.record_notify_opt_in(
  _card_id uuid,
  _buyer_name text DEFAULT NULL::text,
  _buyer_phone text DEFAULT NULL::text,
  _session_id text DEFAULT NULL::text,
  _source text DEFAULT 'card_tile'::text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_card_name text;
  v_card_status text;
  v_source text;
  v_session text;
BEGIN
  SELECT name, status INTO v_card_name, v_card_status
  FROM public.cards
  WHERE id = _card_id;

  IF v_card_name IS NULL OR v_card_status <> 'coming_soon' THEN
    RETURN;
  END IF;

  v_source := CASE WHEN _source IN ('card_tile', 'detail_page') THEN _source ELSE 'card_tile' END;
  v_session := NULLIF(TRIM(COALESCE(_session_id, '')), '');

  IF v_session IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.coming_soon_notifications
    WHERE card_id = _card_id
      AND buyer_session_id = v_session
      AND created_at >= now() - interval '5 minutes'
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.coming_soon_notifications (
    card_id, card_name, buyer_name, buyer_phone, buyer_session_id, source
  ) VALUES (
    _card_id,
    v_card_name,
    NULLIF(TRIM(COALESCE(_buyer_name, '')), ''),
    NULLIF(TRIM(COALESCE(_buyer_phone, '')), ''),
    v_session,
    v_source
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.record_notify_opt_in(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_notify_opt_in(uuid, text, text, text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_notify_opt_in_summary(_days integer DEFAULT 30)
RETURNS TABLE(total_opt_ins bigint, unique_users bigint, unique_items bigint, opt_ins_today bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    COUNT(*)::bigint AS total_opt_ins,
    COUNT(DISTINCT COALESCE(NULLIF(TRIM(buyer_phone), ''), NULLIF(TRIM(buyer_session_id), ''), id::text))::bigint AS unique_users,
    COUNT(DISTINCT card_id)::bigint AS unique_items,
    COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now()))::bigint AS opt_ins_today
  FROM public.coming_soon_notifications
  WHERE created_at >= now() - (_days || ' days')::interval;
$function$;

CREATE OR REPLACE FUNCTION public.get_notify_opt_in_by_item(_days integer DEFAULT 30)
RETURNS TABLE(card_id uuid, card_name text, total_opt_ins bigint, unique_users bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    card_id,
    MAX(card_name) AS card_name,
    COUNT(*)::bigint AS total_opt_ins,
    COUNT(DISTINCT COALESCE(NULLIF(TRIM(buyer_phone), ''), NULLIF(TRIM(buyer_session_id), ''), id::text))::bigint AS unique_users
  FROM public.coming_soon_notifications
  WHERE created_at >= now() - (_days || ' days')::interval
  GROUP BY card_id
  ORDER BY total_opt_ins DESC, unique_users DESC
  LIMIT 30;
$function$;

CREATE OR REPLACE FUNCTION public.get_recent_notify_opt_ins(_days integer DEFAULT 30, _limit integer DEFAULT 50)
RETURNS TABLE(id uuid, card_id uuid, card_name text, buyer_name text, buyer_phone text, source text, created_at timestamptz)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT id, card_id, card_name, buyer_name, buyer_phone, source, created_at
  FROM public.coming_soon_notifications
  WHERE created_at >= now() - (_days || ' days')::interval
  ORDER BY created_at DESC
  LIMIT LEAST(GREATEST(_limit, 1), 200);
$function$;

REVOKE EXECUTE ON FUNCTION public.get_notify_opt_in_summary(integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_notify_opt_in_by_item(integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_recent_notify_opt_ins(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_notify_opt_in_summary(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_notify_opt_in_by_item(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_recent_notify_opt_ins(integer, integer) TO authenticated;
