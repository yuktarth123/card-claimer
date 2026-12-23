-- Fix race condition in release_expired_claims():
-- Previous implementation ran UPDATE cards then DELETE claims separately,
-- allowing two concurrent claim_units calls right after a 10-minute expiry
-- to read and restock the same expired claim twice.
-- Using FOR UPDATE SKIP LOCKED + DELETE ... RETURNING in one statement
-- guarantees each expired claim is restocked at most once.

CREATE OR REPLACE FUNCTION public.release_expired_claims()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  WITH deleted_claims AS (
    DELETE FROM public.claims
    WHERE id IN (
      SELECT id
      FROM public.claims
      WHERE status = 'claimed'
        AND claimed_at < now() - interval '10 minutes'
      FOR UPDATE SKIP LOCKED
    )
    RETURNING card_id, quantity
  ),
  expired_totals AS (
    SELECT card_id, SUM(quantity)::integer AS total_qty
    FROM deleted_claims
    GROUP BY card_id
    ORDER BY card_id
  )
  UPDATE public.cards c
  SET quantity_available = LEAST(c.quantity_total, c.quantity_available + et.total_qty)
  FROM expired_totals et
  WHERE c.id = et.card_id;
END;
$function$;
