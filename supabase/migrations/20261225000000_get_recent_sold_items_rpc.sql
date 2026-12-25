CREATE OR REPLACE FUNCTION public.get_recent_sold_items(_limit integer DEFAULT 12)
RETURNS TABLE(
  card_name text,
  photo_url text,
  final_price numeric,
  quantity integer,
  sold_at timestamptz,
  original_card_id uuid,
  buyer_first_name text
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    t.card_name,
    t.photo_url,
    t.final_price,
    t.quantity,
    t.transaction_date AS sold_at,
    CASE WHEN c.id IS NOT NULL THEN t.original_card_id ELSE NULL END AS original_card_id,
    NULLIF(split_part(trim(t.buyer_name), ' ', 1), '') AS buyer_first_name
  FROM public.transactions t
  LEFT JOIN public.cards c ON c.id = t.original_card_id
  WHERE lower(trim(coalesce(t.buyer_name, ''))) <> 'yanks'
    AND nullif(trim(coalesce(t.card_name, '')), '') IS NOT NULL
  ORDER BY t.transaction_date DESC
  LIMIT GREATEST(1, LEAST(_limit, 24));
$function$;

GRANT EXECUTE ON FUNCTION public.get_recent_sold_items(integer) TO anon, authenticated;
