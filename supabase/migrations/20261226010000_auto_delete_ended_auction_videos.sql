-- Auto-delete Supabase Storage auction videos (`card-videos` bucket)
-- whenever an auction ends/cancels (immediate trigger) or passes end_time
-- (hourly pg_cron sweep). Zero HTTP calls are made if no videos need cleanup.

CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE OR REPLACE FUNCTION public.trigger_cleanup_ended_auction_videos()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  webhook_secret text;
  has_pending boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.auction_items
    WHERE video_url LIKE '%/storage/v1/object/public/card-videos/%'
      AND (status IN ('ended', 'cancelled') OR end_time <= now())
  ) INTO has_pending;

  IF NOT has_pending THEN
    RETURN;
  END IF;

  SELECT internal_webhook_secret INTO webhook_secret
  FROM private.webhook_config
  WHERE id = 1;

  IF webhook_secret IS NOT NULL AND webhook_secret <> '' THEN
    PERFORM net.http_post(
      url := 'https://govervcxumkbpmnnotpr.supabase.co/functions/v1/cleanup-ended-auction-videos',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-internal-secret', webhook_secret
      ),
      body := '{}'::jsonb
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.on_auction_ended_cleanup_video()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM public.trigger_cleanup_ended_auction_videos();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cleanup_ended_auction_video ON public.auction_items;
CREATE TRIGGER trg_cleanup_ended_auction_video
AFTER UPDATE ON public.auction_items
FOR EACH ROW
WHEN (
  NEW.status IN ('ended', 'cancelled')
  AND OLD.status IS DISTINCT FROM NEW.status
  AND NEW.video_url IS NOT NULL
)
EXECUTE FUNCTION public.on_auction_ended_cleanup_video();

-- Ensure idempotent cron schedule
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cleanup-ended-auction-videos-hourly') THEN
    PERFORM cron.unschedule('cleanup-ended-auction-videos-hourly');
  END IF;
END;
$$;

SELECT cron.schedule(
  'cleanup-ended-auction-videos-hourly',
  '17 * * * *',
  $$SELECT public.trigger_cleanup_ended_auction_videos();$$
);
