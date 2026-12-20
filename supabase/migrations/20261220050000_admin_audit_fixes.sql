-- Admin audit fixes:
-- 1. Lock mark_all_preorders_ready_stock strictly to authenticated.
-- 2. Exclude coming_soon items from site-wide sales by default.
-- 3. Allow deleting empty (0-transaction) sale events.

REVOKE EXECUTE ON FUNCTION public.mark_all_preorders_ready_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_all_preorders_ready_stock() TO authenticated;

DROP FUNCTION IF EXISTS public.apply_site_wide_sale(numeric);
CREATE OR REPLACE FUNCTION public.apply_site_wide_sale(_percent numeric, _exclude_coming_soon boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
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

REVOKE EXECUTE ON FUNCTION public.apply_site_wide_sale(numeric, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_site_wide_sale(numeric, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.handle_new_card_during_site_wide_sale()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  settings_row public.app_settings;
BEGIN
  IF NEW.status = 'coming_soon' THEN
    RETURN NEW;
  END IF;
  SELECT * INTO settings_row FROM public.app_settings WHERE id = 1;
  IF settings_row.site_wide_sale_active THEN
    NEW.pre_sale_price := NEW.sale_price;
    NEW.sale_price := ROUND(NEW.price * (1 - settings_row.site_wide_sale_percent / 100.0));
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_empty_sale(_sale_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.transactions WHERE sale_id = _sale_id) THEN
    RAISE EXCEPTION 'Cannot delete a sale that has recorded transactions';
  END IF;
  DELETE FROM public.sales WHERE id = _sale_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_delete_empty_sale(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_empty_sale(uuid) TO authenticated;
