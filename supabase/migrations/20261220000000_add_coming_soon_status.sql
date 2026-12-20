-- Add inventory availability status so incoming shipments can be previewed
-- as "coming_soon" (visible in catalog/detail pages, non-purchasable) and
-- flipped to "in_stock" in a single update when ready to sell.
ALTER TABLE public.cards
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'in_stock';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.cards'::regclass
      AND conname = 'cards_status_check'
  ) THEN
    ALTER TABLE public.cards
      ADD CONSTRAINT cards_status_check
      CHECK (status = ANY (ARRAY['in_stock'::text, 'coming_soon'::text]));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_cards_coming_soon
  ON public.cards (item_type, created_at DESC)
  WHERE status = 'coming_soon';

-- Guard server-side claiming so coming_soon items can never be added to cart
-- via direct RPC calls, URL parameters, or client-side tampering.
CREATE OR REPLACE FUNCTION public.claim_units(_card_id uuid, _buyer_name text, _session_id text, _quantity integer, _buyer_phone text DEFAULT NULL::text)
 RETURNS claims
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  card_row public.cards;
  new_claim public.claims;
BEGIN
  IF _quantity IS NULL OR _quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;

  PERFORM public.release_expired_claims();

  SELECT * INTO card_row FROM public.cards WHERE id = _card_id FOR UPDATE;
  IF card_row.id IS NULL THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;

  IF card_row.status = 'coming_soon' THEN
    RAISE EXCEPTION 'This item is coming soon and not yet available to claim';
  END IF;

  IF card_row.quantity_available < _quantity THEN
    RAISE EXCEPTION 'Only % left in stock', card_row.quantity_available;
  END IF;

  UPDATE public.cards SET quantity_available = quantity_available - _quantity WHERE id = _card_id;

  INSERT INTO public.claims (card_id, buyer_name, buyer_phone, buyer_session_id, quantity, unit_price, status, claimed_at)
  VALUES (_card_id, _buyer_name, _buyer_phone, _session_id, _quantity, COALESCE(card_row.sale_price, card_row.price), 'claimed', now())
  RETURNING * INTO new_claim;

  RETURN new_claim;
END;
$function$;

-- Also prevent coming_soon items from being reserved into auctions.
CREATE OR REPLACE FUNCTION public.reserve_card_for_auction(_card_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  card_row public.cards;
BEGIN
  SELECT * INTO card_row FROM public.cards WHERE id = _card_id FOR UPDATE;
  IF card_row.id IS NULL THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;
  IF card_row.status = 'coming_soon' THEN
    RAISE EXCEPTION 'Coming soon items cannot be auctioned yet';
  END IF;
  IF card_row.quantity_available < 1 THEN
    RAISE EXCEPTION 'No stock left on this listing to auction';
  END IF;
  UPDATE public.cards SET quantity_available = quantity_available - 1 WHERE id = _card_id;
END;
$function$;
