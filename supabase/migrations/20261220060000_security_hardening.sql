-- Security hardening migration for Yanks TCG (govervcxumkbpmnnotpr)
-- Addresses findings from the 2026-12-20 defensive security audit.

BEGIN;

-- 1. Admin role helper (checks auth.users live so existing sessions work immediately
--    and cannot be spoofed via user-editable raw_user_meta_data).
UPDATE auth.users
SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
WHERE id = 'b934455d-0a94-4d19-b4c1-90cf83b3cdd4';

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = auth.uid()
      AND (u.raw_app_meta_data ->> 'role') = 'admin'
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 2. Private schema for internal webhook secret (never exposed via PostgREST/GraphQL).
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.webhook_config (
  id integer PRIMARY KEY CHECK (id = 1),
  internal_webhook_secret text
);
REVOKE ALL ON TABLE private.webhook_config FROM PUBLIC, anon, authenticated;
INSERT INTO private.webhook_config (id, internal_webhook_secret)
VALUES (1, NULL)
ON CONFLICT (id) DO NOTHING;

-- 3. Lock down admin SECURITY DEFINER RPCs (revoke PUBLIC/anon + enforce is_admin()).
CREATE OR REPLACE FUNCTION public.admin_mark_break_slot_sold(_claim_id uuid)
RETURNS break_slot_claims
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  updated public.break_slot_claims;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  UPDATE public.break_slot_claims SET status = 'checked_out'
  WHERE id = _claim_id
  RETURNING * INTO updated;

  IF updated.id IS NULL THEN
    RAISE EXCEPTION 'Claim not found';
  END IF;

  RETURN updated;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_release_break_slot_claim(_claim_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  DELETE FROM public.break_slot_claims WHERE id = _claim_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_auction_sale(_auction_item_id uuid)
RETURNS transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  item public.auction_items;
  winner_phone text;
  active_sale uuid;
  new_txn public.transactions;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  SELECT * INTO item FROM public.auction_items WHERE id = _auction_item_id FOR UPDATE;
  IF item.id IS NULL THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;
  IF item.status <> 'ended' OR item.winner_name IS NULL OR item.winner_amount IS NULL THEN
    RAISE EXCEPTION 'This auction has no confirmed winner yet';
  END IF;
  IF EXISTS (SELECT 1 FROM public.transactions WHERE auction_item_id = _auction_item_id) THEN
    RAISE EXCEPTION 'This auction sale is already recorded';
  END IF;

  SELECT buyer_phone INTO winner_phone FROM public.auction_bids
  WHERE auction_item_id = _auction_item_id AND buyer_session_id = item.winner_session_id
  ORDER BY created_at DESC LIMIT 1;

  active_sale := public.get_active_sale_id();

  INSERT INTO public.transactions (
    buyer_name, buyer_phone, buyer_session_id, card_name, final_price, quantity,
    original_card_id, sale_id, order_id, photo_url, auction_item_id
  )
  VALUES (
    item.winner_name, winner_phone, item.winner_session_id, item.title, item.winner_amount, 1,
    item.source_card_id, active_sale, gen_random_uuid(), item.photo_url, item.id
  )
  RETURNING * INTO new_txn;

  RETURN new_txn;
END;
$function$;

CREATE OR REPLACE FUNCTION public.unrecord_auction_sale(_auction_item_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  DELETE FROM public.transactions WHERE auction_item_id = _auction_item_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_empty_sale(_sale_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF EXISTS (SELECT 1 FROM public.transactions WHERE sale_id = _sale_id) THEN
    RAISE EXCEPTION 'Cannot delete a sale that has recorded transactions';
  END IF;
  DELETE FROM public.sales WHERE id = _sale_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_site_wide_sale(_percent numeric, _exclude_coming_soon boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF _percent IS NULL OR _percent <= 0 OR _percent >= 100 THEN
    RAISE EXCEPTION 'Discount percent must be between 0 and 100';
  END IF;

  UPDATE public.cards
  SET pre_sale_price = sale_price
  WHERE NOT EXISTS (SELECT 1 FROM public.app_settings WHERE id = 1 AND site_wide_sale_active = true)
    AND (NOT _exclude_coming_soon OR status <> 'coming_soon');

  UPDATE public.cards
  SET sale_price = ROUND(price * (1 - _percent / 100.0))
  WHERE (NOT _exclude_coming_soon OR status <> 'coming_soon');

  UPDATE public.app_settings
  SET site_wide_sale_active = true, site_wide_sale_percent = _percent
  WHERE id = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_all_preorders_ready_stock()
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

  UPDATE public.cards
  SET is_preorder = false
  WHERE is_preorder = true;

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN updated_count;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_mark_break_slot_sold(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_break_slot_sold(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.admin_release_break_slot_claim(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_release_break_slot_claim(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.finalize_auction_sale(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_auction_sale(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.unrecord_auction_sale(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unrecord_auction_sale(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.admin_delete_empty_sale(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_empty_sale(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.apply_site_wide_sale(numeric, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_site_wide_sale(numeric, boolean) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.mark_all_preorders_ready_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_all_preorders_ready_stock() TO authenticated;

-- 4. Stop buyer PII leaks via get_my_bids / get_my_claims.
REVOKE EXECUTE ON FUNCTION public.get_my_bids(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_bids(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_claims(_session_id text)
RETURNS SETOF claims
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    id,
    card_id,
    buyer_name,
    NULL::text AS buyer_phone,
    buyer_session_id,
    quantity,
    unit_price,
    status,
    claimed_at,
    created_at
  FROM public.claims
  WHERE buyer_session_id = _session_id;
$function$;

-- 5. Fix notify_auction_winner() wrong project URL (flhdjlzpjmewrqiblctd -> govervcxumkbpmnnotpr)
--    and authenticate internal webhooks using private.webhook_config (no hardcoded anon key).
CREATE OR REPLACE FUNCTION public.notify_auction_winner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  webhook_secret text;
BEGIN
  SELECT internal_webhook_secret INTO webhook_secret
  FROM private.webhook_config
  WHERE id = 1;

  IF webhook_secret IS NOT NULL AND webhook_secret <> '' THEN
    PERFORM net.http_post(
      url := 'https://govervcxumkbpmnnotpr.supabase.co/functions/v1/notify-auction-winner',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-internal-secret', webhook_secret
      ),
      body := jsonb_build_object(
        'auction_item_id', NEW.id,
        'winner_session_id', NEW.winner_session_id,
        'winner_name', NEW.winner_name,
        'winner_amount', NEW.winner_amount,
        'title', NEW.title
      )
    );
  END IF;
  RETURN NEW;
END;
$function$;

-- Revoke RPC execute on trigger functions from API roles.
REVOKE EXECUTE ON FUNCTION public.handle_new_card_during_site_wide_sale() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_auction_winner() FROM PUBLIC, anon, authenticated;

-- 6. Harden place_bid and buy_now_auction:
--    - Require a valid 10+ digit phone number
--    - Normalize phone numbers (last 10 digits) when checking blocked_bidders
--    - Send internal webhook secret header on outbid notifications (no hardcoded anon key)
CREATE OR REPLACE FUNCTION public.place_bid(
  _auction_item_id uuid,
  _session_id text,
  _buyer_name text,
  _buyer_phone text,
  _amount numeric
)
RETURNS auction_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  item public.auction_items;
  min_amount numeric;
  prev_session_id text;
  norm_phone text;
  webhook_secret text;
BEGIN
  IF _buyer_name IS NULL OR TRIM(_buyer_name) = '' THEN
    RAISE EXCEPTION 'Name is required to bid';
  END IF;
  IF _session_id IS NULL OR TRIM(_session_id) = '' THEN
    RAISE EXCEPTION 'Missing session';
  END IF;
  norm_phone := right(regexp_replace(coalesce(_buyer_phone, ''), '\D', '', 'g'), 10);
  IF char_length(norm_phone) < 10 THEN
    RAISE EXCEPTION 'A valid phone number is required to bid';
  END IF;
  IF _amount IS NULL OR _amount < 100 THEN
    RAISE EXCEPTION 'Minimum bid is ₹100';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.blocked_bidders
    WHERE right(regexp_replace(phone, '\D', '', 'g'), 10) = norm_phone
  ) THEN
    RAISE EXCEPTION 'This phone number is blocked from bidding — contact the seller.';
  END IF;

  PERFORM public.sync_auction_statuses();

  SELECT * INTO item FROM public.auction_items WHERE id = _auction_item_id FOR UPDATE;
  IF item.id IS NULL THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;
  IF item.status <> 'live' THEN
    RAISE EXCEPTION 'This auction is not live';
  END IF;

  min_amount := COALESCE(item.current_bid + item.bid_increment, item.starting_price);
  IF _amount < min_amount THEN
    RAISE EXCEPTION 'Bid must be at least %', min_amount;
  END IF;

  prev_session_id := item.current_bid_session_id;

  INSERT INTO public.auction_bids (auction_item_id, buyer_name, buyer_phone, buyer_session_id, amount)
  VALUES (_auction_item_id, TRIM(_buyer_name), norm_phone, _session_id, _amount);

  UPDATE public.auction_items
  SET current_bid = _amount,
      current_bid_name = TRIM(_buyer_name),
      current_bid_session_id = _session_id,
      bid_count = bid_count + 1,
      end_time = end_time + interval '15 seconds'
  WHERE id = _auction_item_id
  RETURNING * INTO item;

  IF prev_session_id IS NOT NULL AND prev_session_id <> _session_id THEN
    SELECT internal_webhook_secret INTO webhook_secret
    FROM private.webhook_config
    WHERE id = 1;

    IF webhook_secret IS NOT NULL AND webhook_secret <> '' THEN
      PERFORM net.http_post(
        url := 'https://govervcxumkbpmnnotpr.supabase.co/functions/v1/notify-outbid',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-internal-secret', webhook_secret
        ),
        body := jsonb_build_object(
          'outbid_session_id', prev_session_id,
          'new_amount', item.current_bid,
          'title', item.title
        )
      );
    END IF;
  END IF;

  RETURN item;
END;
$function$;

CREATE OR REPLACE FUNCTION public.buy_now_auction(
  _auction_item_id uuid,
  _session_id text,
  _buyer_name text,
  _buyer_phone text
)
RETURNS auction_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  item public.auction_items;
  card_row public.cards;
  buy_now_price numeric;
  norm_phone text;
BEGIN
  IF _buyer_name IS NULL OR TRIM(_buyer_name) = '' THEN
    RAISE EXCEPTION 'Name is required to buy now';
  END IF;
  IF _session_id IS NULL OR TRIM(_session_id) = '' THEN
    RAISE EXCEPTION 'Missing session';
  END IF;
  norm_phone := right(regexp_replace(coalesce(_buyer_phone, ''), '\D', '', 'g'), 10);
  IF char_length(norm_phone) < 10 THEN
    RAISE EXCEPTION 'A valid phone number is required to buy now';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.blocked_bidders
    WHERE right(regexp_replace(phone, '\D', '', 'g'), 10) = norm_phone
  ) THEN
    RAISE EXCEPTION 'This phone number is blocked from bidding';
  END IF;

  PERFORM public.sync_auction_statuses();

  SELECT * INTO item FROM public.auction_items WHERE id = _auction_item_id FOR UPDATE;
  IF item.id IS NULL THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;
  IF item.status <> 'live' THEN
    RAISE EXCEPTION 'This auction is not live';
  END IF;
  IF item.source_card_id IS NULL THEN
    RAISE EXCEPTION 'Buy Now is not available for this item';
  END IF;

  SELECT * INTO card_row FROM public.cards WHERE id = item.source_card_id;
  IF card_row.id IS NULL THEN
    RAISE EXCEPTION 'Buy Now is not available for this item';
  END IF;
  buy_now_price := COALESCE(card_row.sale_price, card_row.price);

  IF item.current_bid IS NOT NULL AND item.current_bid >= buy_now_price THEN
    RAISE EXCEPTION 'Buy Now is no longer available';
  END IF;

  INSERT INTO public.auction_bids (auction_item_id, buyer_name, buyer_phone, buyer_session_id, amount)
  VALUES (_auction_item_id, TRIM(_buyer_name), norm_phone, _session_id, buy_now_price);

  UPDATE public.auction_items
  SET status = 'ended',
      end_time = now(),
      ended_via_buy_now = true,
      current_bid = buy_now_price,
      current_bid_name = TRIM(_buyer_name),
      current_bid_session_id = _session_id,
      bid_count = bid_count + 1,
      winner_session_id = _session_id,
      winner_name = TRIM(_buyer_name),
      winner_amount = buy_now_price
  WHERE id = _auction_item_id
  RETURNING * INTO item;

  RETURN item;
END;
$function$;

-- 7. Enforce public.is_admin() on all Yanks TCG admin RLS policies.
DROP POLICY IF EXISTS "Authenticated can write app_settings" ON public.app_settings;
CREATE POLICY "Admin can write app_settings" ON public.app_settings
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can view bids" ON public.auction_bids;
CREATE POLICY "Admin can view bids" ON public.auction_bids
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can insert auction items" ON public.auction_items;
DROP POLICY IF EXISTS "Authenticated can update auction items" ON public.auction_items;
DROP POLICY IF EXISTS "Authenticated can delete auction items" ON public.auction_items;
CREATE POLICY "Admin can insert auction items" ON public.auction_items
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "Admin can update auction items" ON public.auction_items
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admin can delete auction items" ON public.auction_items
  FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can manage blocked bidders" ON public.blocked_bidders;
CREATE POLICY "Admin can manage blocked bidders" ON public.blocked_bidders
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can insert breaks" ON public.box_breaks;
DROP POLICY IF EXISTS "Authenticated can update breaks" ON public.box_breaks;
DROP POLICY IF EXISTS "Authenticated can delete breaks" ON public.box_breaks;
CREATE POLICY "Admin can insert breaks" ON public.box_breaks
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "Admin can update breaks" ON public.box_breaks
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admin can delete breaks" ON public.box_breaks
  FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can update slot claims" ON public.break_slot_claims;
DROP POLICY IF EXISTS "Authenticated can delete slot claims" ON public.break_slot_claims;
CREATE POLICY "Admin can update slot claims" ON public.break_slot_claims
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admin can delete slot claims" ON public.break_slot_claims
  FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can insert cards" ON public.cards;
DROP POLICY IF EXISTS "Authenticated can update cards" ON public.cards;
DROP POLICY IF EXISTS "Authenticated can delete cards" ON public.cards;
CREATE POLICY "Admin can insert cards" ON public.cards
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "Admin can update cards" ON public.cards
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admin can delete cards" ON public.cards
  FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can view claims" ON public.claims;
DROP POLICY IF EXISTS "Authenticated can update claims" ON public.claims;
DROP POLICY IF EXISTS "Authenticated can delete claims" ON public.claims;
CREATE POLICY "Admin can view claims" ON public.claims
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "Admin can update claims" ON public.claims
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admin can delete claims" ON public.claims
  FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can view coming soon notifications" ON public.coming_soon_notifications;
DROP POLICY IF EXISTS "Authenticated can delete coming soon notifications" ON public.coming_soon_notifications;
CREATE POLICY "Admin can view coming soon notifications" ON public.coming_soon_notifications
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "Admin can delete coming soon notifications" ON public.coming_soon_notifications
  FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can delete chat" ON public.live_chat_messages;
CREATE POLICY "Admin can delete chat" ON public.live_chat_messages
  FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can write sales" ON public.sales;
CREATE POLICY "Admin can write sales" ON public.sales
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can view visits" ON public.site_visits;
CREATE POLICY "Admin can view visits" ON public.site_visits
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated can write transactions" ON public.transactions;
CREATE POLICY "Admin can write transactions" ON public.transactions
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Storage policies: restrict uploads/deletes to admin users only.
DROP POLICY IF EXISTS "Authenticated can upload break images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can delete break images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can upload card images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can delete card images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can upload card videos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can delete card videos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can upload prize images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can delete prize images" ON storage.objects;

CREATE POLICY "Admin can upload break images" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'break-images' AND public.is_admin());
CREATE POLICY "Admin can delete break images" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'break-images' AND public.is_admin());
CREATE POLICY "Admin can upload card images" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'card-images' AND public.is_admin());
CREATE POLICY "Admin can delete card images" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'card-images' AND public.is_admin());
CREATE POLICY "Admin can upload card videos" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'card-videos' AND public.is_admin());
CREATE POLICY "Admin can delete card videos" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'card-videos' AND public.is_admin());
CREATE POLICY "Admin can upload prize images" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'prize-images' AND public.is_admin());
CREATE POLICY "Admin can delete prize images" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'prize-images' AND public.is_admin());

-- 8. Replace wide-open public UPDATE policy on site_visits with a scoped heartbeat RPC.
DROP POLICY IF EXISTS "Public can heartbeat visits" ON public.site_visits;

CREATE OR REPLACE FUNCTION public.heartbeat_site_visit(_visit_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.site_visits
  SET last_seen_at = now()
  WHERE id = _visit_id;
$$;

REVOKE EXECUTE ON FUNCTION public.heartbeat_site_visit(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.heartbeat_site_visit(uuid) TO anon, authenticated;

-- 9. Constrain live_chat_messages lengths and validate push subscription endpoints.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'live_chat_messages_message_len_chk'
  ) THEN
    ALTER TABLE public.live_chat_messages
      ADD CONSTRAINT live_chat_messages_message_len_chk
      CHECK (char_length(trim(message)) BETWEEN 1 AND 500);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'live_chat_messages_name_len_chk'
  ) THEN
    ALTER TABLE public.live_chat_messages
      ADD CONSTRAINT live_chat_messages_name_len_chk
      CHECK (char_length(trim(display_name)) BETWEEN 1 AND 60);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.save_push_subscription(
  _session_id text,
  _endpoint text,
  _p256dh text,
  _auth text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF _session_id IS NULL OR char_length(trim(_session_id)) NOT BETWEEN 8 AND 128 THEN
    RAISE EXCEPTION 'Invalid session';
  END IF;
  IF _endpoint IS NULL OR _endpoint NOT LIKE 'https://%' OR char_length(_endpoint) > 2048 THEN
    RAISE EXCEPTION 'Invalid push endpoint';
  END IF;
  IF _p256dh IS NULL OR char_length(_p256dh) NOT BETWEEN 16 AND 512 THEN
    RAISE EXCEPTION 'Invalid push key';
  END IF;
  IF _auth IS NULL OR char_length(_auth) NOT BETWEEN 8 AND 256 THEN
    RAISE EXCEPTION 'Invalid push auth secret';
  END IF;

  INSERT INTO public.push_subscriptions (buyer_session_id, endpoint, p256dh, auth)
  VALUES (trim(_session_id), _endpoint, _p256dh, _auth)
  ON CONFLICT (endpoint) DO UPDATE
  SET buyer_session_id = EXCLUDED.buyer_session_id,
      p256dh = EXCLUDED.p256dh,
      auth = EXCLUDED.auth;
END;
$function$;

-- 10. Storage bucket file size & MIME type restrictions (no SVG/HTML uploads).
UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id IN ('card-images', 'break-images', 'prize-images');

UPDATE storage.buckets
SET file_size_limit = 52428800,
    allowed_mime_types = ARRAY['video/mp4', 'video/webm', 'video/quicktime']
WHERE id = 'card-videos';

COMMIT;
