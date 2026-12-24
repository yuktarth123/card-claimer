CREATE TABLE IF NOT EXISTS public.analytics_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id text NOT NULL CHECK (char_length(visitor_id) BETWEEN 1 AND 100),
  visit_id uuid,
  event_name text NOT NULL CHECK (event_name IN (
    'page_view',
    'item_view',
    'claim_click',
    'cart_open',
    'pincode_quote',
    'checkout_click',
    'notify_open',
    'notify_submit',
    'search',
    'filter_change',
    'address_open',
    'share_click'
  )),
  path text CHECK (path IS NULL OR char_length(path) <= 250),
  card_id uuid REFERENCES public.cards(id) ON DELETE SET NULL,
  card_name text CHECK (card_name IS NULL OR char_length(card_name) <= 250),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(metadata) <= 2048),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at
  ON public.analytics_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_name_created
  ON public.analytics_events (event_name, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_card_created
  ON public.analytics_events (card_id, created_at DESC)
  WHERE card_id IS NOT NULL;

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can insert analytics events" ON public.analytics_events;
CREATE POLICY "Public can insert analytics events"
  ON public.analytics_events
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can read analytics events" ON public.analytics_events;
CREATE POLICY "Admins can read analytics events"
  ON public.analytics_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.is_real_storefront_visit(
  p_entry_path text,
  p_user_agent text,
  p_browser text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    COALESCE(p_entry_path, '') NOT LIKE '/admin%'
    AND COALESCE(p_browser, '') NOT ILIKE '%headless%'
    AND COALESCE(p_user_agent, '') NOT ILIKE '%headless%'
    AND COALESCE(p_user_agent, '') NOT ILIKE '%bot%'
    AND COALESCE(p_user_agent, '') NOT ILIKE '%crawler%'
    AND COALESCE(p_user_agent, '') NOT ILIKE '%spider%';
$$;

CREATE OR REPLACE FUNCTION public.get_visitor_overview(_days integer DEFAULT 30)
RETURNS TABLE(total_visits bigint, unique_visitors bigint, avg_duration_seconds numeric, visits_today bigint, visits_last_7_days bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    COUNT(*)::bigint AS total_visits,
    COUNT(DISTINCT visitor_id)::bigint AS unique_visitors,
    COALESCE(AVG(EXTRACT(EPOCH FROM (last_seen_at - created_at))), 0)::numeric AS avg_duration_seconds,
    COUNT(*) FILTER (WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date)::bigint AS visits_today,
    COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days')::bigint AS visits_last_7_days
  FROM public.site_visits
  WHERE created_at >= now() - (_days || ' days')::interval
    AND public.is_real_storefront_visit(entry_path, user_agent, browser);
$function$;

CREATE OR REPLACE FUNCTION public.get_daily_visits(_days integer DEFAULT 30)
RETURNS TABLE(visit_date date, visits bigint, unique_visitors bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    (created_at AT TIME ZONE 'Asia/Kolkata')::date AS visit_date,
    COUNT(*)::bigint AS visits,
    COUNT(DISTINCT visitor_id)::bigint AS unique_visitors
  FROM public.site_visits
  WHERE created_at >= now() - (_days || ' days')::interval
    AND public.is_real_storefront_visit(entry_path, user_agent, browser)
  GROUP BY 1
  ORDER BY 1;
$function$;

CREATE OR REPLACE FUNCTION public.get_device_breakdown(_days integer DEFAULT 30)
RETURNS TABLE(device_type text, visits bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT device_type, COUNT(*)::bigint AS visits
  FROM public.site_visits
  WHERE created_at >= now() - (_days || ' days')::interval
    AND public.is_real_storefront_visit(entry_path, user_agent, browser)
  GROUP BY device_type
  ORDER BY visits DESC;
$function$;

CREATE OR REPLACE FUNCTION public.get_browser_breakdown(_days integer DEFAULT 30)
RETURNS TABLE(browser text, visits bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(NULLIF(browser, ''), 'Unknown') AS browser, COUNT(*)::bigint AS visits
  FROM public.site_visits
  WHERE created_at >= now() - (_days || ' days')::interval
    AND public.is_real_storefront_visit(entry_path, user_agent, browser)
  GROUP BY 1
  ORDER BY visits DESC
  LIMIT 10;
$function$;

CREATE OR REPLACE FUNCTION public.get_os_breakdown(_days integer DEFAULT 30)
RETURNS TABLE(os text, visits bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(NULLIF(os, ''), 'Unknown') AS os, COUNT(*)::bigint AS visits
  FROM public.site_visits
  WHERE created_at >= now() - (_days || ' days')::interval
    AND public.is_real_storefront_visit(entry_path, user_agent, browser)
  GROUP BY 1
  ORDER BY visits DESC
  LIMIT 10;
$function$;

CREATE OR REPLACE FUNCTION public.get_referrer_breakdown(_days integer DEFAULT 30)
RETURNS TABLE(referrer text, visits bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(NULLIF(referrer, ''), 'Direct') AS referrer, COUNT(*)::bigint AS visits
  FROM public.site_visits
  WHERE created_at >= now() - (_days || ' days')::interval
    AND public.is_real_storefront_visit(entry_path, user_agent, browser)
  GROUP BY 1
  ORDER BY visits DESC
  LIMIT 10;
$function$;

CREATE OR REPLACE FUNCTION public.get_top_entry_pages(_days integer DEFAULT 30)
RETURNS TABLE(entry_path text, visits bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT entry_path, COUNT(*)::bigint AS visits
  FROM public.site_visits
  WHERE created_at >= now() - (_days || ' days')::interval
    AND public.is_real_storefront_visit(entry_path, user_agent, browser)
  GROUP BY entry_path
  ORDER BY visits DESC
  LIMIT 10;
$function$;

CREATE OR REPLACE FUNCTION public.get_filtered_visit_counts(_days integer DEFAULT 30)
RETURNS TABLE(bot_visits bigint, admin_visits bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    COUNT(*) FILTER (
      WHERE COALESCE(entry_path, '') NOT LIKE '/admin%'
        AND NOT public.is_real_storefront_visit(entry_path, user_agent, browser)
    )::bigint AS bot_visits,
    COUNT(*) FILTER (WHERE COALESCE(entry_path, '') LIKE '/admin%')::bigint AS admin_visits
  FROM public.site_visits
  WHERE created_at >= now() - (_days || ' days')::interval;
$function$;

CREATE OR REPLACE FUNCTION public.get_event_summary(_days integer DEFAULT 30)
RETURNS TABLE(event_name text, events bigint, unique_visitors bigint)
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
    e.event_name,
    COUNT(*)::bigint AS events,
    COUNT(DISTINCT e.visitor_id)::bigint AS unique_visitors
  FROM public.analytics_events e
  WHERE e.created_at >= now() - (_days || ' days')::interval
  GROUP BY e.event_name
  ORDER BY events DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_top_viewed_items(_days integer DEFAULT 30, _limit integer DEFAULT 10)
RETURNS TABLE(card_id uuid, card_name text, views bigint, claim_clicks bigint, notify_opens bigint)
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
    e.card_id,
    COALESCE(MAX(c.name), MAX(e.card_name), 'Unknown item') AS card_name,
    COUNT(*) FILTER (WHERE e.event_name = 'item_view')::bigint AS views,
    COUNT(*) FILTER (WHERE e.event_name = 'claim_click')::bigint AS claim_clicks,
    COUNT(*) FILTER (WHERE e.event_name = 'notify_open')::bigint AS notify_opens
  FROM public.analytics_events e
  LEFT JOIN public.cards c ON c.id = e.card_id
  WHERE e.created_at >= now() - (_days || ' days')::interval
    AND e.card_id IS NOT NULL
    AND e.event_name IN ('item_view', 'claim_click', 'notify_open')
  GROUP BY e.card_id
  ORDER BY views DESC, claim_clicks DESC, notify_opens DESC
  LIMIT GREATEST(1, LEAST(_limit, 50));
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_top_searches(_days integer DEFAULT 30, _limit integer DEFAULT 10)
RETURNS TABLE(query text, searches bigint)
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
    LOWER(TRIM(e.metadata ->> 'query')) AS query,
    COUNT(*)::bigint AS searches
  FROM public.analytics_events e
  WHERE e.created_at >= now() - (_days || ' days')::interval
    AND e.event_name = 'search'
    AND NULLIF(TRIM(e.metadata ->> 'query'), '') IS NOT NULL
  GROUP BY 1
  ORDER BY searches DESC
  LIMIT GREATEST(1, LEAST(_limit, 50));
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_recent_events(_days integer DEFAULT 30, _limit integer DEFAULT 50)
RETURNS TABLE(
  id uuid,
  event_name text,
  path text,
  card_id uuid,
  card_name text,
  metadata jsonb,
  visitor_id text,
  created_at timestamptz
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
    e.id,
    e.event_name,
    e.path,
    e.card_id,
    COALESCE(c.name, e.card_name) AS card_name,
    e.metadata,
    e.visitor_id,
    e.created_at
  FROM public.analytics_events e
  LEFT JOIN public.cards c ON c.id = e.card_id
  WHERE e.created_at >= now() - (_days || ' days')::interval
  ORDER BY e.created_at DESC
  LIMIT GREATEST(1, LEAST(_limit, 200));
END;
$function$;

GRANT EXECUTE ON FUNCTION public.is_real_storefront_visit(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_filtered_visit_counts(integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_event_summary(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_top_viewed_items(integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_top_searches(integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_recent_events(integer, integer) TO authenticated;
