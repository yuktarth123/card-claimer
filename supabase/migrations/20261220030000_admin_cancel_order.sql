-- Atomic order cancellation for Admin Sales History: deletes the order's
-- transactions and linked claims, and restocks each still-existing card's
-- quantity_available (clamped to quantity_total).
CREATE OR REPLACE FUNCTION public.admin_cancel_order(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  tx_row public.transactions;
  card_found boolean;
  deleted_items integer := 0;
  restocked_items integer := 0;
  restocked_units integer := 0;
  missing_items integer := 0;
  claim_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.transactions WHERE order_id = _order_id) THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  FOR tx_row IN
    SELECT * FROM public.transactions
    WHERE order_id = _order_id
    FOR UPDATE
  LOOP
    deleted_items := deleted_items + 1;

    IF tx_row.claim_id IS NOT NULL THEN
      claim_ids := array_append(claim_ids, tx_row.claim_id);
    END IF;

    IF tx_row.original_card_id IS NOT NULL THEN
      card_found := false;
      UPDATE public.cards
      SET quantity_available = LEAST(quantity_available + tx_row.quantity, quantity_total)
      WHERE id = tx_row.original_card_id
      RETURNING true INTO card_found;

      IF COALESCE(card_found, false) THEN
        restocked_items := restocked_items + 1;
        restocked_units := restocked_units + tx_row.quantity;
      ELSE
        missing_items := missing_items + 1;
      END IF;
    ELSE
      missing_items := missing_items + 1;
    END IF;
  END LOOP;

  DELETE FROM public.transactions WHERE order_id = _order_id;

  IF array_length(claim_ids, 1) IS NOT NULL THEN
    DELETE FROM public.claims WHERE id = ANY(claim_ids);
  END IF;

  RETURN jsonb_build_object(
    'deleted_items', deleted_items,
    'restocked_items', restocked_items,
    'restocked_units', restocked_units,
    'missing_items', missing_items
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_cancel_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancel_order(uuid) TO authenticated;
