-- Saved buyer addresses (multi-address book per buyer_session_id)
-- and order_shipping table for Delhivery One auto-manifesting & AWB tracking.

CREATE TABLE IF NOT EXISTS public.buyer_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_session_id text NOT NULL,
  buyer_phone text,
  label text NOT NULL DEFAULT 'Home',
  recipient_name text NOT NULL,
  phone text NOT NULL,
  address_line1 text NOT NULL,
  address_line2 text,
  city text NOT NULL,
  state text NOT NULL,
  pincode text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_buyer_addresses_pincode CHECK (pincode ~ '^[1-9][0-9]{5}$')
);

CREATE INDEX IF NOT EXISTS idx_buyer_addresses_session
  ON public.buyer_addresses (buyer_session_id, is_default DESC, created_at DESC);

ALTER TABLE public.buyer_addresses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage buyer_addresses" ON public.buyer_addresses;
CREATE POLICY "Admins manage buyer_addresses"
  ON public.buyer_addresses
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE TABLE IF NOT EXISTS public.order_shipping (
  order_id uuid PRIMARY KEY,
  buyer_session_id text,
  recipient_name text NOT NULL,
  phone text NOT NULL,
  address_line1 text NOT NULL,
  address_line2 text,
  city text NOT NULL,
  state text NOT NULL,
  pincode text NOT NULL,
  box_label text,
  weight_grams integer NOT NULL DEFAULT 500,
  shipping_fee numeric(10,2),
  delhivery_awb text,
  delhivery_status text,
  delhivery_error text,
  shipped_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_order_shipping_pincode CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  CONSTRAINT chk_order_shipping_weight CHECK (weight_grams > 0 AND weight_grams <= 25000)
);

CREATE INDEX IF NOT EXISTS idx_order_shipping_awb
  ON public.order_shipping (delhivery_awb)
  WHERE delhivery_awb IS NOT NULL;

ALTER TABLE public.order_shipping ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage order_shipping" ON public.order_shipping;
CREATE POLICY "Admins manage order_shipping"
  ON public.order_shipping
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
