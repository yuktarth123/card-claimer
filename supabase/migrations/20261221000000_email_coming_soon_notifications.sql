-- Switch Coming Soon notifications from manual WhatsApp messages to Email opt-ins
-- while preserving existing WhatsApp opt-in rows as channel = 'whatsapp'.

ALTER TABLE public.coming_soon_notifications
  ADD COLUMN IF NOT EXISTS buyer_email text,
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'email';

-- Tag existing pre-migration phone-only rows as legacy WhatsApp opt-ins.
UPDATE public.coming_soon_notifications
SET channel = 'whatsapp'
WHERE buyer_email IS NULL
  AND buyer_phone IS NOT NULL
  AND TRIM(buyer_phone) <> ''
  AND channel = 'email';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'coming_soon_notifications_channel_check'
      AND conrelid = 'public.coming_soon_notifications'::regclass
  ) THEN
    ALTER TABLE public.coming_soon_notifications
      ADD CONSTRAINT coming_soon_notifications_channel_check
      CHECK (channel IN ('email', 'whatsapp'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'coming_soon_notifications_email_check'
      AND conrelid = 'public.coming_soon_notifications'::regclass
  ) THEN
    ALTER TABLE public.coming_soon_notifications
      ADD CONSTRAINT coming_soon_notifications_email_check
      CHECK (
        buyer_email IS NULL OR (
          char_length(buyer_email) BETWEEN 5 AND 254
          AND buyer_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
        )
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_coming_soon_notifications_card_email
  ON public.coming_soon_notifications (card_id, lower(buyer_email))
  WHERE buyer_email IS NOT NULL;

-- Drop old RPC signatures before recreating with email support.
DROP FUNCTION IF EXISTS public.record_notify_opt_in(uuid, text, text, text, text);
DROP FUNCTION IF EXISTS public.get_recent_notify_opt_ins(integer, integer);
DROP FUNCTION IF EXISTS public.get_opt_ins_for_card(uuid);
DROP FUNCTION IF EXISTS public.mark_opt_ins_notified(uuid, text[]);

CREATE OR REPLACE FUNCTION public.record_notify_opt_in(
  _card_id uuid,
  _buyer_email text,
  _buyer_name text DEFAULT NULL::text,
  _buyer_phone text DEFAULT NULL::text,
  _session_id text DEFAULT NULL::text,
  _source text DEFAULT 'card_tile'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_card_name text;
  v_card_status text;
  v_source text;
  v_session text;
  v_email text;
  v_name text;
  v_phone text;
BEGIN
  SELECT name, status INTO v_card_name, v_card_status
  FROM public.cards
  WHERE id = _card_id;

  IF v_card_name IS NULL OR v_card_status <> 'coming_soon' THEN
    RAISE EXCEPTION 'This item is not accepting coming soon notifications.';
  END IF;

  v_email := lower(TRIM(COALESCE(_buyer_email, '')));
  IF v_email = '' OR char_length(v_email) > 254 OR v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Please enter a valid email address.';
  END IF;

  v_source := CASE WHEN _source IN ('card_tile', 'detail_page') THEN _source ELSE 'card_tile' END;
  v_session := NULLIF(TRIM(COALESCE(_session_id, '')), '');
  v_name := NULLIF(left(TRIM(COALESCE(_buyer_name, '')), 120), '');
  v_phone := NULLIF(left(TRIM(COALESCE(_buyer_phone, '')), 30), '');

  -- Deduplicate repeat opt-ins for the same email and item.
  IF EXISTS (
    SELECT 1 FROM public.coming_soon_notifications
    WHERE card_id = _card_id
      AND lower(buyer_email) = v_email
      AND notified_at IS NULL
  ) THEN
    RETURN jsonb_build_object('ok', true, 'already_subscribed', true);
  END IF;

  -- Guard against rapid repeat submissions from the same browser session.
  IF v_session IS NOT NULL AND (
    SELECT COUNT(*) FROM public.coming_soon_notifications
    WHERE buyer_session_id = v_session
      AND created_at >= now() - interval '1 minute'
  ) >= 10 THEN
    RAISE EXCEPTION 'Please wait a moment before subscribing to more items.';
  END IF;

  INSERT INTO public.coming_soon_notifications (
    card_id, card_name, buyer_name, buyer_email, buyer_phone, buyer_session_id, channel, source
  ) VALUES (
    _card_id,
    v_card_name,
    v_name,
    v_email,
    v_phone,
    v_session,
    'email',
    v_source
  );

  RETURN jsonb_build_object('ok', true, 'already_subscribed', false);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.record_notify_opt_in(uuid, text, text, text, text, text) TO anon, authenticated;

-- Interest counters include both new email opt-ins and legacy WhatsApp opt-ins.
CREATE OR REPLACE FUNCTION public.get_coming_soon_interest_counts()
RETURNS TABLE(card_id uuid, interested_count bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    n.card_id,
    COUNT(DISTINCT COALESCE(NULLIF(lower(TRIM(n.buyer_email)), ''), NULLIF(TRIM(n.buyer_phone), ''), NULLIF(TRIM(n.buyer_session_id), ''), n.id::text))::bigint AS interested_count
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
    COUNT(DISTINCT COALESCE(NULLIF(lower(TRIM(n.buyer_email)), ''), NULLIF(TRIM(n.buyer_phone), ''), NULLIF(TRIM(n.buyer_session_id), ''), n.id::text))::bigint
  FROM public.coming_soon_notifications n
  JOIN public.cards c ON c.id = n.card_id
  WHERE n.card_id = _card_id
    AND c.status = 'coming_soon';
$function$;

GRANT EXECUTE ON FUNCTION public.get_coming_soon_interest_counts() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_coming_soon_interest_count(uuid) TO anon, authenticated;

-- Admin-only notification analytics & management RPCs.
CREATE OR REPLACE FUNCTION public.get_notify_opt_in_summary(_days integer DEFAULT 30)
RETURNS TABLE(total_opt_ins bigint, unique_users bigint, unique_items bigint, opt_ins_today bigint)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  RETURN QUERY
  SELECT
    COUNT(*)::bigint AS total_opt_ins,
    COUNT(DISTINCT COALESCE(NULLIF(lower(TRIM(buyer_email)), ''), NULLIF(TRIM(buyer_phone), ''), NULLIF(TRIM(buyer_session_id), ''), id::text))::bigint AS unique_users,
    COUNT(DISTINCT card_id)::bigint AS unique_items,
    COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now()))::bigint AS opt_ins_today
  FROM public.coming_soon_notifications
  WHERE created_at >= now() - (_days || ' days')::interval;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_notify_opt_in_by_item(_days integer DEFAULT 30)
RETURNS TABLE(card_id uuid, card_name text, total_opt_ins bigint, unique_users bigint)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  RETURN QUERY
  SELECT
    n.card_id,
    MAX(n.card_name) AS card_name,
    COUNT(*)::bigint AS total_opt_ins,
    COUNT(DISTINCT COALESCE(NULLIF(lower(TRIM(n.buyer_email)), ''), NULLIF(TRIM(n.buyer_phone), ''), NULLIF(TRIM(n.buyer_session_id), ''), n.id::text))::bigint AS unique_users
  FROM public.coming_soon_notifications n
  WHERE n.created_at >= now() - (_days || ' days')::interval
  GROUP BY n.card_id
  ORDER BY total_opt_ins DESC, unique_users DESC
  LIMIT 30;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_recent_notify_opt_ins(_days integer DEFAULT 30, _limit integer DEFAULT 50)
RETURNS TABLE(
  id uuid,
  card_id uuid,
  card_name text,
  buyer_name text,
  buyer_email text,
  buyer_phone text,
  channel text,
  source text,
  notified_at timestamp with time zone,
  created_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  RETURN QUERY
  SELECT
    n.id, n.card_id, n.card_name, n.buyer_name, n.buyer_email, n.buyer_phone,
    n.channel, n.source, n.notified_at, n.created_at
  FROM public.coming_soon_notifications n
  WHERE n.created_at >= now() - (_days || ' days')::interval
  ORDER BY n.created_at DESC
  LIMIT LEAST(GREATEST(_limit, 1), 200);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_opt_ins_for_card(_card_id uuid)
RETURNS TABLE(
  id uuid,
  buyer_name text,
  buyer_email text,
  buyer_phone text,
  channel text,
  notified_at timestamp with time zone,
  created_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  RETURN QUERY
  SELECT DISTINCT ON (COALESCE(NULLIF(lower(TRIM(n.buyer_email)), ''), NULLIF(TRIM(n.buyer_phone), ''), n.id::text))
    n.id,
    NULLIF(TRIM(n.buyer_name), '') AS buyer_name,
    NULLIF(lower(TRIM(n.buyer_email)), '') AS buyer_email,
    NULLIF(TRIM(n.buyer_phone), '') AS buyer_phone,
    n.channel,
    n.notified_at,
    n.created_at
  FROM public.coming_soon_notifications n
  WHERE n.card_id = _card_id
    AND (
      (n.buyer_email IS NOT NULL AND TRIM(n.buyer_email) <> '')
      OR (n.buyer_phone IS NOT NULL AND TRIM(n.buyer_phone) <> '')
    )
  ORDER BY
    COALESCE(NULLIF(lower(TRIM(n.buyer_email)), ''), NULLIF(TRIM(n.buyer_phone), ''), n.id::text),
    (n.notified_at IS NULL) DESC,
    n.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_opt_ins_notified(_card_id uuid, _ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  updated_count integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  UPDATE public.coming_soon_notifications
  SET notified_at = now()
  WHERE card_id = _card_id
    AND id = ANY(_ids)
    AND notified_at IS NULL;
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN updated_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_notify_opt_in_summary(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_notify_opt_in_by_item(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_recent_notify_opt_ins(integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_opt_ins_for_card(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_opt_ins_notified(uuid, uuid[]) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_notify_opt_in_summary(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_notify_opt_in_by_item(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_recent_notify_opt_ins(integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_opt_ins_for_card(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_opt_ins_notified(uuid, uuid[]) TO authenticated;
