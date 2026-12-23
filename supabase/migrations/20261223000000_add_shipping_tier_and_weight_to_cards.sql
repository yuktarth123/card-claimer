-- Add optional shipping box tier & weight override to public.cards
-- so new listings can configure Delhivery shipping directly in /admin
-- without editing code or redeploying.

ALTER TABLE public.cards
  ADD COLUMN IF NOT EXISTS shipping_tier text,
  ADD COLUMN IF NOT EXISTS weight_grams integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_cards_shipping_tier'
  ) THEN
    ALTER TABLE public.cards
      ADD CONSTRAINT chk_cards_shipping_tier
      CHECK (shipping_tier IS NULL OR shipping_tier = ANY (ARRAY['mailer'::text, 'small'::text, 'large'::text, 'oversized'::text]));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_cards_weight_grams_positive'
  ) THEN
    ALTER TABLE public.cards
      ADD CONSTRAINT chk_cards_weight_grams_positive
      CHECK (weight_grams IS NULL OR (weight_grams > 0 AND weight_grams <= 25000));
  END IF;
END $$;

COMMENT ON COLUMN public.cards.shipping_tier IS 'Optional shipping box tier override: mailer (8x10, 500g), small (7x5.25x4.25, 600g), large (12x10x8, 3150g), oversized (15x11x9, 4870g). Null = auto-detect.';
COMMENT ON COLUMN public.cards.weight_grams IS 'Optional per-unit shipping weight override in grams.';
