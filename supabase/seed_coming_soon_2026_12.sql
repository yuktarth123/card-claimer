-- Incoming Pokémon TCG shipment (18 SKUs) inserted as "coming_soon" (visible,
-- non-purchasable). To flip any item live later:
--   UPDATE public.cards SET status = 'in_stock' WHERE id = '<card-id>';
-- or click "Go Live" next to the item in /admin.

INSERT INTO public.cards (
  name, item_type, category, card_set, card_number, rarity,
  language, condition, price, quantity_total, quantity_available,
  grading_company, grade, status, visual_tier
) VALUES
  ('30th Celebration Ultra-Premium Collection (Day Edition)', 'sealed_product', 'Sealed Box / UPC', '30th Celebration', NULL, NULL, 'English', 'Near Mint', 38000, 1, 1, NULL, NULL, 'coming_soon', 'standard'),
  ('30th Celebration Ultra-Premium Collection (Night Edition)', 'sealed_product', 'Sealed Box / UPC', '30th Celebration', NULL, NULL, 'English', 'Near Mint', 44000, 1, 1, NULL, NULL, 'coming_soon', 'standard'),
  ('30th Celebration Elite Trainer Box (ETB)', 'sealed_product', 'ETB', '30th Celebration', NULL, NULL, 'English', 'Near Mint', 15500, 5, 5, NULL, NULL, 'coming_soon', 'standard'),
  ('30th Celebration Binder Collection', 'sealed_product', 'Collection Box', '30th Celebration', NULL, NULL, 'English', 'Near Mint', 8500, 2, 2, NULL, NULL, 'coming_soon', 'standard'),
  ('Delta Reign Booster Box (36 Packs)', 'sealed_product', 'Booster Box', 'Delta Reign', NULL, NULL, 'English', 'Near Mint', 19999, 4, 4, NULL, NULL, 'coming_soon', 'standard'),
  ('Delta Reign Booster Pack (Loose, Sealed)', 'sealed_product', 'Booster Pack', 'Delta Reign', NULL, NULL, 'English', 'Near Mint', 750, 30, 30, NULL, NULL, 'coming_soon', 'standard'),
  ('Chaos Rising Booster Pack (Loose, Sealed)', 'sealed_product', 'Booster Pack', 'Chaos Rising', NULL, NULL, 'English', 'Near Mint', 750, 30, 30, NULL, NULL, 'coming_soon', 'standard'),
  ('Pitch Black Booster Pack (Loose, Sealed)', 'sealed_product', 'Booster Pack', 'Pitch Black', NULL, NULL, 'English', 'Near Mint', 750, 10, 10, NULL, NULL, 'coming_soon', 'standard'),
  ('Mega Evolution 3-Pack Blister (Golduck / Psyduck)', 'sealed_product', 'Blister Pack', 'Mega Evolution', NULL, NULL, 'English', 'Near Mint', 3750, 6, 6, NULL, NULL, 'coming_soon', 'standard'),
  ('2026 Pokémon Day Box', 'sealed_product', 'Collection Box', '2026 Pokémon Day', NULL, NULL, 'English', 'Near Mint', 4250, 3, 3, NULL, NULL, 'coming_soon', 'standard'),
  ('First Partner Series 3 Box', 'sealed_product', 'Collection Box', 'First Partner Series 3', NULL, NULL, 'English', 'Near Mint', 2750, 1, 1, NULL, NULL, 'coming_soon', 'standard'),
  ('First Partner Deluxe Pin Collection', 'sealed_product', 'Collection Box', 'First Partner', NULL, NULL, 'English', 'Near Mint', 8500, 1, 1, NULL, NULL, 'coming_soon', 'standard'),
  ('Ascended Heroes Booster Bundle (6 Packs)', 'sealed_product', 'Booster Bundle', 'Ascended Heroes', NULL, NULL, 'English', 'Near Mint', 9500, 1, 1, NULL, NULL, 'coming_soon', 'standard'),
  ('Prismatic Evolutions Booster Bundle (6 Packs)', 'sealed_product', 'Booster Bundle', 'Prismatic Evolutions', NULL, NULL, 'English', 'Near Mint', 9800, 2, 2, NULL, NULL, 'coming_soon', 'standard'),
  ('Giratina EX (93 Full Art) — Ancient Origins — PSA 9', 'slab', 'Graded Slab', 'Ancient Origins', '93', 'Full Art', 'English', 'Near Mint', 46000, 1, 1, 'PSA', '9', 'coming_soon', 'standard'),
  ('N''s Zekrom (Pokémon Center Exclusive #031) — PSA 8', 'slab', 'Graded Slab', 'Pokémon Center Exclusive', '031', NULL, 'English', 'Near Mint', 4500, 1, 1, 'PSA', '8', 'coming_soon', 'standard'),
  ('Gem 6 Box (Sealed)', 'sealed_product', 'Sealed Box', 'Gem Pack 6', NULL, NULL, 'English', 'Near Mint', 2200, 2, 2, NULL, NULL, 'coming_soon', 'standard'),
  ('Chasing Glory Coin Set (Chinese)', 'sealed_product', 'Accessories / Coin Set', 'Chasing Glory', NULL, NULL, 'Chinese', 'Near Mint', 500, 1, 1, NULL, NULL, 'coming_soon', 'standard');
