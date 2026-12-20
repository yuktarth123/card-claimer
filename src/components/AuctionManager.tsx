import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { prepareImageForUpload } from "@/lib/imagePrep";
import { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog, type ConfirmState } from "@/components/ConfirmDialog";
import { toast } from "sonner";
import {
  Camera, Loader2, X, Video, Upload, Gavel, Trash2, StopCircle, Ban, ShieldOff, Trophy, Clock, Pencil, Save, MessageCircle, Receipt, Undo2,
  ChevronsUpDown, Check, UserX, Zap, MoreHorizontal,
} from "lucide-react";
import { CURRENCY, DEFAULT_STARTING_PRICE, DEFAULT_BID_INCREMENT } from "@/config";
import { AdditionalPhotosField } from "@/components/AdditionalPhotosField";
import { prepareVideoForUpload, isPayloadTooLargeError } from "@/lib/videoUpload";
import { parseStorageUrl, buildWhatsAppLink, cn } from "@/lib/utils";
import { isPurchasable } from "@/lib/inventory";
import { effectiveAuctionStatus, formatCountdown, AUCTION_RESULT_RETENTION_DAYS, selectPurgeableAuctions } from "@/lib/auction";

type DbCard = Database["public"]["Tables"]["cards"]["Row"];
type AuctionItem = Database["public"]["Tables"]["auction_items"]["Row"];
type BlockedBidder = Database["public"]["Tables"]["blocked_bidders"]["Row"];

function toDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Best-effort deletion of Storage objects backing the given URLs, grouped
 * by bucket. Silently skips anything that isn't one of this project's
 * Storage URLs (e.g. never happens here, but matches parseStorageUrl's
 * contract). Used both when an auction is deleted outright and when an
 * edit replaces/removes a photo or video, so the old file doesn't become
 * an orphan nobody can ever clean up again. */
async function deleteMediaFromStorage(urls: (string | null | undefined)[]) {
  const pathsByBucket = new Map<string, string[]>();
  for (const url of urls) {
    if (!url) continue;
    const parsed = parseStorageUrl(url);
    if (!parsed) continue;
    pathsByBucket.set(parsed.bucket, [...(pathsByBucket.get(parsed.bucket) ?? []), parsed.path]);
  }
  for (const [bucket, paths] of pathsByBucket) {
    const { error } = await supabase.storage.from(bucket).remove(paths);
    if (error) console.error(`Failed to delete ${bucket} files:`, error);
  }
}

export function AuctionManager({ cards }: { cards: DbCard[] }) {
  const [items, setItems] = useState<AuctionItem[]>([]);
  const [blocked, setBlocked] = useState<BlockedBidder[]>([]);
  const [recordedAuctionIds, setRecordedAuctionIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [editingId, setEditingId] = useState<string | null>(null);
  // Snapshot of the item's media + source_card_id at the moment editing
  // started -- lets publish() work out which files got replaced/removed so
  // it can delete the now-orphaned ones from storage (see deleteMedia).
  const [editingOriginal, setEditingOriginal] = useState<{
    photoUrl: string | null;
    videoUrl: string | null;
    extraPhotoUrls: string[];
    sourceCardId: string | null;
  } | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const [mode, setMode] = useState<"new" | "existing">("new");
  const [selectedCardId, setSelectedCardId] = useState("");
  const [cardPickerOpen, setCardPickerOpen] = useState(false);
  const inStockCards = useMemo(() => cards.filter((c) => isPurchasable(c)), [cards]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startingPrice, setStartingPrice] = useState(String(DEFAULT_STARTING_PRICE));
  const [bidIncrement, setBidIncrement] = useState(String(DEFAULT_BID_INCREMENT));
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [existingPhotoUrl, setExistingPhotoUrl] = useState<string | null>(null);
  const [photoUrlInput, setPhotoUrlInput] = useState("");
  const [extraPhotoUrls, setExtraPhotoUrls] = useState<string[]>([]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState<string | null>(null);
  const [existingVideoUrl, setExistingVideoUrl] = useState<string | null>(null);
  const [isProcessingVideo, setIsProcessingVideo] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const photoFileRef = useRef<HTMLInputElement>(null);
  const videoFileRef = useRef<HTMLInputElement>(null);

  const [blockPhone, setBlockPhone] = useState("");
  const [blockReason, setBlockReason] = useState("");
  const [blockBusy, setBlockBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  const fetchItems = async () => {
    const { data, error } = await supabase.from("auction_items").select("*").order("created_at", { ascending: false });
    if (error) {
      console.error(error);
      toast.error("Failed to load auctions");
    } else if (data) setItems(data);
    setLoading(false);
  };

  const fetchBlocked = async () => {
    const { data, error } = await supabase.from("blocked_bidders").select("*").order("blocked_at", { ascending: false });
    if (error) console.error(error);
    else if (data) setBlocked(data);
  };

  // Which auction wins already have a transactions row -- i.e. have been
  // recorded in Sales History -- so the list can show "Record Sale" vs.
  // "Recorded" per item without a separate lookup per row.
  const fetchRecordedSales = async () => {
    const { data, error } = await supabase.from("transactions").select("auction_item_id").not("auction_item_id", "is", null);
    if (error) console.error(error);
    else if (data) setRecordedAuctionIds(new Set(data.map((t) => t.auction_item_id as string)));
  };

  useEffect(() => {
    fetchItems();
    fetchBlocked();
    fetchRecordedSales();
    const tick = setInterval(() => setNow(Date.now()), 1000);

    const itemsChannel = supabase
      .channel("admin-auction-items")
      .on("postgres_changes", { event: "*", schema: "public", table: "auction_items" }, fetchItems)
      .subscribe();
    const blockedChannel = supabase
      .channel("admin-blocked-bidders")
      .on("postgres_changes", { event: "*", schema: "public", table: "blocked_bidders" }, fetchBlocked)
      .subscribe();
    const salesChannel = supabase
      .channel("admin-auction-sales")
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, fetchRecordedSales)
      .subscribe();

    return () => {
      clearInterval(tick);
      supabase.removeChannel(itemsChannel);
      supabase.removeChannel(blockedChannel);
      supabase.removeChannel(salesChannel);
    };
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setEditingOriginal(null);
    setMode("new");
    setSelectedCardId("");
    setTitle("");
    setDescription("");
    setStartingPrice(String(DEFAULT_STARTING_PRICE));
    setBidIncrement(String(DEFAULT_BID_INCREMENT));
    setStartAt("");
    setEndAt("");
    setPhotoFile(null);
    setPhotoPreview(null);
    setExistingPhotoUrl(null);
    setPhotoUrlInput("");
    setExtraPhotoUrls([]);
    setVideoFile(null);
    setVideoPreview(null);
    setExistingVideoUrl(null);
    if (photoFileRef.current) photoFileRef.current.value = "";
    if (videoFileRef.current) videoFileRef.current.value = "";
  };

  const onSelectCard = (cardId: string) => {
    setSelectedCardId(cardId);
    const card = cards.find((c) => c.id === cardId);
    if (!card) return;
    setTitle(card.name);
    setStartingPrice(String(Math.max(DEFAULT_STARTING_PRICE, Math.round(Number(card.price)))));
    setPhotoFile(null);
    setPhotoPreview(card.photo_url);
    setExistingPhotoUrl(card.photo_url);
    setExtraPhotoUrls(card.photo_urls ?? []);
    setVideoFile(null);
    setVideoPreview(card.video_url);
    setExistingVideoUrl(card.video_url);
  };

  const startEdit = (item: AuctionItem) => {
    setEditingId(item.id);
    setEditingOriginal({
      photoUrl: item.photo_url,
      videoUrl: item.video_url,
      extraPhotoUrls: item.photo_urls ?? [],
      sourceCardId: item.source_card_id,
    });
    setMode("new");
    setSelectedCardId("");
    setTitle(item.title);
    setDescription(item.description ?? "");
    setStartingPrice(String(item.starting_price));
    setBidIncrement(String(item.bid_increment));
    setStartAt(toDatetimeLocal(item.start_time));
    setEndAt(toDatetimeLocal(item.end_time));
    setPhotoFile(null);
    setPhotoPreview(item.photo_url);
    setExistingPhotoUrl(item.photo_url);
    setExtraPhotoUrls(item.photo_urls ?? []);
    setVideoFile(null);
    setVideoPreview(item.video_url);
    setExistingVideoUrl(item.video_url);
    if (photoFileRef.current) photoFileRef.current.value = "";
    if (videoFileRef.current) videoFileRef.current.value = "";
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const onPickPhoto = (file: File | null) => {
    setPhotoFile(file);
    setExistingPhotoUrl(null);
    setPhotoPreview(file ? URL.createObjectURL(file) : null);
  };

  const onPickPhotoUrl = (url: string) => {
    setPhotoFile(null);
    setExistingPhotoUrl(url);
    setPhotoPreview(url);
  };

  const onPickVideo = async (file: File | null) => {
    if (!file) {
      setVideoFile(null);
      setExistingVideoUrl(null);
      setVideoPreview(null);
      return;
    }
    setExistingVideoUrl(null);
    setIsProcessingVideo(true);
    const { file: prepared, error } = await prepareVideoForUpload(file);
    setIsProcessingVideo(false);
    if (error) {
      toast.error(error);
      if (videoFileRef.current) videoFileRef.current.value = "";
      return;
    }
    setVideoFile(prepared);
    setVideoPreview(URL.createObjectURL(prepared!));
  };

  const publish = async () => {
    if (!title.trim()) {
      toast.error("Add a title");
      return;
    }
    const parsedStarting = Number(startingPrice);
    const parsedIncrement = Number(bidIncrement);
    if (!parsedStarting || parsedStarting < 100) {
      toast.error("Starting price must be at least ₹100");
      return;
    }
    if (!parsedIncrement || parsedIncrement < 100) {
      toast.error("Bid increment must be at least ₹100");
      return;
    }
    if (!startAt || !endAt) {
      toast.error("Set both a start and end time");
      return;
    }
    const startIso = new Date(startAt).toISOString();
    const endIso = new Date(endAt).toISOString();
    if (new Date(endIso) <= new Date(startIso)) {
      toast.error("End time must be after start time");
      return;
    }

    setPublishing(true);
    let photo_url: string | null = existingPhotoUrl;
    let video_url: string | null = existingVideoUrl;

    if (photoFile) {
      let preparedPhoto: File;
      try {
        preparedPhoto = await prepareImageForUpload(photoFile);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Photo upload failed");
        setPublishing(false);
        return;
      }
      const path = `card-images/${Date.now()}-${Math.random().toString(36).slice(2)}.${preparedPhoto.name.split(".").pop() || "jpg"}`;
      const { error: upErr } = await supabase.storage.from("card-images").upload(path, preparedPhoto, { cacheControl: "31536000", upsert: false });
      if (upErr) {
        toast.error("Photo upload failed");
        setPublishing(false);
        return;
      }
      photo_url = supabase.storage.from("card-images").getPublicUrl(path).data.publicUrl;
    }

    if (videoFile) {
      const path = `card-videos/${Date.now()}-${Math.random().toString(36).slice(2)}.${videoFile.name.split(".").pop() || "mp4"}`;
      const { error: upErr } = await supabase.storage.from("card-videos").upload(path, videoFile, { cacheControl: "31536000", upsert: false });
      if (upErr) {
        toast.error(isPayloadTooLargeError(upErr) ? "Video is too large (max 50MB)." : "Video upload failed");
        setPublishing(false);
        return;
      }
      video_url = supabase.storage.from("card-videos").getPublicUrl(path).data.publicUrl;
    }

    if (editingId) {
      const { error } = await supabase
        .from("auction_items")
        .update({
          title: title.trim(),
          description: description.trim() || null,
          photo_url,
          photo_urls: extraPhotoUrls,
          video_url,
          starting_price: parsedStarting,
          bid_increment: parsedIncrement,
          start_time: startIso,
          end_time: endIso,
        })
        .eq("id", editingId);
      setPublishing(false);
      if (error) {
        console.error(error);
        toast.error("Couldn't save changes");
      } else {
        toast.success(`Auction updated: ${title}`);
        // Clean up whatever media this edit just replaced or removed --
        // otherwise every re-upload leaves the old file orphaned in
        // storage forever. Skipped for items sourced from an existing
        // card, since that media is owned by the card, not this auction.
        if (editingOriginal && !editingOriginal.sourceCardId) {
          const stalePhoto = editingOriginal.photoUrl && editingOriginal.photoUrl !== photo_url ? editingOriginal.photoUrl : null;
          const staleVideo = editingOriginal.videoUrl && editingOriginal.videoUrl !== video_url ? editingOriginal.videoUrl : null;
          const staleExtraPhotos = editingOriginal.extraPhotoUrls.filter((u) => !extraPhotoUrls.includes(u));
          await deleteMediaFromStorage([stalePhoto, staleVideo, ...staleExtraPhotos]);
        }
        resetForm();
      }
      return;
    }

    const sourceCardId = mode === "existing" ? selectedCardId || null : null;

    // Reserve the unit before creating the listing -- otherwise the card
    // stays fully claimable from the storefront for however long it takes
    // this call to complete, and a buyer could still double-sell it in
    // that window.
    if (sourceCardId) {
      const { error: reserveError } = await supabase.rpc("reserve_card_for_auction", { _card_id: sourceCardId });
      if (reserveError) {
        toast.error(reserveError.message || "Couldn't reserve that listing's stock");
        setPublishing(false);
        return;
      }
    }

    const { error } = await supabase.from("auction_items").insert({
      source_card_id: sourceCardId,
      title: title.trim(),
      description: description.trim() || null,
      photo_url,
      photo_urls: extraPhotoUrls,
      video_url,
      starting_price: parsedStarting,
      bid_increment: parsedIncrement,
      start_time: startIso,
      end_time: endIso,
      status: "scheduled",
    });
    setPublishing(false);
    if (error) {
      console.error(error);
      toast.error("Couldn't create auction");
      // The auction never got created, so undo the reservation instead of
      // leaving that unit stranded as unavailable with nothing accounting
      // for it.
      if (sourceCardId) await supabase.rpc("release_card_from_auction", { _card_id: sourceCardId });
    } else {
      toast.success(`Auction created: ${title}`);
      resetForm();
    }
  };

  const cancelAuction = (item: AuctionItem) => {
    setConfirmState({
      title: `Cancel "${item.title}"?`,
      description: "Bids already placed stay on record, but no winner will be declared.",
      confirmLabel: "Cancel auction",
      destructive: true,
      onConfirm: async () => {
        const { error } = await supabase.from("auction_items").update({ status: "cancelled" }).eq("id", item.id);
        if (error) {
          toast.error("Failed to cancel");
          return;
        }
        toast.success("Auction cancelled");
        if (item.source_card_id) await supabase.rpc("release_card_from_auction", { _card_id: item.source_card_id });
      },
    });
  };

  const endNow = (item: AuctionItem) => {
    setConfirmState({
      title: `End "${item.title}" now?`,
      description: "The current highest bidder will be declared the winner immediately.",
      confirmLabel: "End now",
      onConfirm: async () => {
        const { error } = await supabase
          .from("auction_items")
          .update({
            status: "ended",
            end_time: new Date().toISOString(),
            winner_session_id: item.current_bid_session_id,
            winner_name: item.current_bid_name,
            winner_amount: item.current_bid,
          })
          .eq("id", item.id);
        if (error) {
          toast.error("Failed to end auction");
          return;
        }
        toast.success("Auction ended");
        if (item.source_card_id && !item.current_bid_name) {
          await supabase.rpc("release_card_from_auction", { _card_id: item.source_card_id });
        }
      },
    });
  };

  const { stale: staleAuctions, heldBack } = useMemo(
    () => selectPurgeableAuctions(items, recordedAuctionIds, now),
    [items, now, recordedAuctionIds]
  );

  const [purging, setPurging] = useState(false);
  const purgeOldAuctions = () => {
    if (staleAuctions.length === 0) return;
    setConfirmState({
      title: `Delete ${staleAuctions.length} old auction${staleAuctions.length === 1 ? "" : "s"}?`,
      description: `Removes finished auctions older than ${AUCTION_RESULT_RETENTION_DAYS} days and their bid history. Recorded sales stay in Sales History.`,
      confirmLabel: "Clear old auctions",
      destructive: true,
      onConfirm: async () => {
        setPurging(true);
        const ids = staleAuctions.map((i) => i.id);
        const { error } = await supabase.from("auction_items").delete().in("id", ids);
        if (error) {
          setPurging(false);
          toast.error("Couldn't clear old auctions");
          return;
        }
        const media = staleAuctions
          .filter((i) => !i.source_card_id)
          .flatMap((i) => [i.video_url, i.photo_url, ...(i.photo_urls ?? [])]);
        await deleteMediaFromStorage(media);
        for (const item of staleAuctions) {
          if (item.source_card_id && !item.winner_name) {
            await supabase.rpc("release_card_from_auction", { _card_id: item.source_card_id });
          }
        }
        setPurging(false);
        toast.success(`Cleared ${ids.length} old auction${ids.length === 1 ? "" : "s"}`);
        fetchItems();
      },
    });
  };

  const deleteAuction = (item: AuctionItem) => {
    setConfirmState({
      title: `Delete "${item.title}"?`,
      description: "This removes all bid history for this auction. This cannot be undone.",
      confirmLabel: "Delete auction",
      destructive: true,
      onConfirm: async () => {
        const { error } = await supabase.from("auction_items").delete().eq("id", item.id);
        if (error) {
          toast.error("Delete failed");
          return;
        }
        toast("Deleted");
        if (!item.source_card_id) {
          await deleteMediaFromStorage([item.video_url, item.photo_url, ...(item.photo_urls ?? [])]);
        }
        if (item.source_card_id && !item.winner_name) {
          await supabase.rpc("release_card_from_auction", { _card_id: item.source_card_id });
        }
      },
    });
  };

  const addBlock = async () => {
    const digits = blockPhone.replace(/\D/g, "");
    if (digits.length < 10) {
      toast.error("Enter a valid phone number");
      return;
    }
    setBlockBusy(true);
    // Routed through admin_ban_and_undo_bids rather than a raw upsert so a
    // manual block here also sweeps and reverts any live auction this phone
    // is currently winning -- not just per-item bans via the auction list.
    const { data, error } = await supabase.rpc("admin_ban_and_undo_bids", {
      _phone: digits,
      _reason: blockReason.trim() || null,
    });
    setBlockBusy(false);
    if (error) toast.error(error.message || "Failed to block");
    else {
      const affected = data ?? [];
      toast.success(
        affected.length > 0
          ? `Blocked ${digits} — undid their bid on ${affected.length} live auction${affected.length === 1 ? "" : "s"}`
          : `Blocked ${digits}`
      );
      setBlockPhone("");
      setBlockReason("");
    }
  };

  const removeBlock = (b: BlockedBidder) => {
    setConfirmState({
      title: `Unblock ${b.phone}?`,
      description: "They will be able to place bids again.",
      confirmLabel: "Unblock",
      onConfirm: async () => {
        const { error } = await supabase.from("blocked_bidders").delete().eq("id", b.id);
        if (error) toast.error("Failed to unblock");
        else toast.success("Unblocked");
      },
    });
  };

  // Winner phone numbers deliberately never live on auction_items (public
  // SELECT) -- only in auction_bids, which is authenticated-only. Both
  // block-winner and message-winner need it, so they share this lookup.
  const getWinnerPhone = async (item: AuctionItem): Promise<string | null> => {
    if (!item.winner_session_id) return null;
    const { data, error } = await supabase
      .from("auction_bids")
      .select("buyer_phone")
      .eq("auction_item_id", item.id)
      .eq("buyer_session_id", item.winner_session_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data?.buyer_phone) return null;
    return data.buyer_phone;
  };

  // Non-payment flow: ban the winner's phone (place_bid rejects it from
  // here on) and relist the item so it can sell to someone who'll actually
  // pay. Both steps happen even if the admin only meant to ban -- an ended
  // auction stuck with an unpaying winner and no way to sell the item isn't
  // useful, so relisting is the point of this button, not a side effect.
  const banWinnerAndRerun = async (item: AuctionItem) => {
    const phone = await getWinnerPhone(item);
    if (!phone) {
      toast.error("Couldn't find a phone number for this winner");
      return;
    }
    setConfirmState({
      title: `Ban ${item.winner_name} and rerun?`,
      description: `Phone: ${phone}\nBidding on "${item.title}" reopens from ${CURRENCY}${Number(item.starting_price).toFixed(0)} with a fresh timer.`,
      confirmLabel: "Ban & rerun",
      destructive: true,
      onConfirm: async () => {
        const { error: blockError } = await supabase.from("blocked_bidders").upsert(
          { phone, reason: `Didn't pay for "${item.title}"`, blocked_at: new Date().toISOString() },
          { onConflict: "phone" }
        );
        if (blockError) {
          toast.error("Failed to ban winner");
          return;
        }
        const durationMs = Math.max(
          new Date(item.end_time).getTime() - new Date(item.start_time).getTime(),
          60 * 60 * 1000
        );
        const newStart = new Date();
        const newEnd = new Date(newStart.getTime() + durationMs);
        const { error: rerunError } = await supabase
          .from("auction_items")
          .update({
            status: "live",
            start_time: newStart.toISOString(),
            end_time: newEnd.toISOString(),
            current_bid: null,
            current_bid_name: null,
            current_bid_session_id: null,
            bid_count: 0,
            winner_session_id: null,
            winner_name: null,
            winner_amount: null,
          })
          .eq("id", item.id);
        if (rerunError) {
          toast.error(`${item.winner_name} banned, but rerun failed. Relist "${item.title}" manually.`);
          return;
        }
        toast.success(`${item.winner_name} banned. "${item.title}" relisted for ${formatCountdown(durationMs)}.`);
      },
    });
  };

  // Same idea as getWinnerPhone but for a still-LIVE item, keyed on
  // current_bid_session_id since there's no winner_session_id yet.
  const getCurrentBidderPhone = async (item: AuctionItem): Promise<string | null> => {
    if (!item.current_bid_session_id) return null;
    const { data, error } = await supabase
      .from("auction_bids")
      .select("buyer_phone")
      .eq("auction_item_id", item.id)
      .eq("buyer_session_id", item.current_bid_session_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data?.buyer_phone) return null;
    return data.buyer_phone;
  };

  // A troll is currently winning a live auction (fake/inflated bid) and
  // needs pulling out right away -- unlike banWinnerAndRerun this doesn't
  // wait for the auction to end. Bans the phone and sweeps every live
  // auction where that phone's session is currently the top bid, reverting
  // each back to whatever the last legitimate bid was (server-side, via
  // admin_ban_and_undo_bids -- see that function for why it walks back past
  // more than just the single most recent bid).
  const banCurrentBidderAndUndo = async (item: AuctionItem) => {
    const phone = await getCurrentBidderPhone(item);
    if (!phone) {
      toast.error("Couldn't find a phone number for this bidder");
      return;
    }
    setConfirmState({
      title: `Ban ${item.current_bid_name} and undo bid?`,
      description: `Phone: ${phone}\nThis reverts "${item.title}" and any other live auction where they hold the top bid.`,
      confirmLabel: "Ban & undo bid",
      destructive: true,
      onConfirm: async () => {
        const { data, error } = await supabase.rpc("admin_ban_and_undo_bids", {
          _phone: phone,
          _reason: `Suspicious bid on "${item.title}"`,
        });
        if (error) {
          console.error(error);
          toast.error(error.message || "Failed to ban bidder");
        } else {
          const affected = data ?? [];
          toast.success(`Banned ${item.current_bid_name}. Undid their bid on ${affected.length} live auction${affected.length === 1 ? "" : "s"}.`);
        }
      },
    });
  };

  const resumeBidding = (item: AuctionItem) => {
    setConfirmState({
      title: `Resume bidding on "${item.title}"?`,
      description: `Undoes ${item.winner_name}'s unpaid Buy Now and reopens the auction from the previous winning bid.`,
      confirmLabel: "Resume bidding",
      onConfirm: async () => {
        const { error } = await supabase.rpc("admin_resume_bidding", { _auction_item_id: item.id });
        if (error) {
          console.error(error);
          toast.error(error.message || "Failed to resume bidding");
        } else {
          toast.success(`Bidding resumed on "${item.title}"`);
        }
      },
    });
  };

  const recordSale = (item: AuctionItem) => {
    setConfirmState({
      title: `Record sale for "${item.title}"?`,
      description: `Winner: ${item.winner_name}\nAmount: ${CURRENCY}${Number(item.winner_amount).toFixed(0)}\nAdds this win to Sales History.`,
      confirmLabel: "Record sale",
      onConfirm: async () => {
        const { error } = await supabase.rpc("finalize_auction_sale", { _auction_item_id: item.id });
        if (error) {
          console.error(error);
          toast.error(error.message || "Failed to record sale");
        } else {
          toast.success(`Recorded. "${item.title}" now shows in Sales History.`);
        }
      },
    });
  };

  const unrecordSale = (item: AuctionItem) => {
    setConfirmState({
      title: "Remove recorded sale?",
      description: `Removes "${item.title}" from Sales History.`,
      confirmLabel: "Remove sale",
      destructive: true,
      onConfirm: async () => {
        const { error } = await supabase.rpc("unrecord_auction_sale", { _auction_item_id: item.id });
        if (error) {
          console.error(error);
          toast.error("Failed to remove recorded sale");
        } else {
          toast.success("Removed from Sales History");
        }
      },
    });
  };

  const messageWinnerOnWhatsApp = async (item: AuctionItem) => {
    const phone = await getWinnerPhone(item);
    if (!phone) {
      toast.error("Couldn't find a phone number for this winner");
      return;
    }
    const message = `Hi ${item.winner_name}! You won the auction for "${item.title}" at ${CURRENCY}${Number(item.winner_amount).toFixed(0)}. Please complete payment to claim it -- reply here to arrange it.`;
    window.open(buildWhatsAppLink(phone, message), "_blank");
  };

  const statusLabel = (item: AuctionItem) => {
    const s = effectiveAuctionStatus(item, now);
    if (s === "scheduled") return { text: `Starts in ${formatCountdown(new Date(item.start_time).getTime() - now)}`, cls: "bg-secondary text-secondary-foreground" };
    if (s === "live") return { text: `Live — ends in ${formatCountdown(new Date(item.end_time).getTime() - now)}`, cls: "bg-success text-success-foreground" };
    if (s === "cancelled") return { text: "Cancelled", cls: "bg-destructive/20 text-destructive" };
    return { text: "Ended", cls: "bg-muted text-muted-foreground" };
  };

  return (
    <div className="grid lg:grid-cols-2 gap-6 [&>*]:min-w-0">
      <Card className="gradient-card-bg border-border" ref={formRef}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {editingId ? <Pencil className="w-5 h-5 text-primary" /> : <Gavel className="w-5 h-5 text-primary" />}
            {editingId ? "Edit Auction" : "Create an Auction"}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!editingId && (
            <div className="flex gap-2">
              <Button type="button" size="sm" variant={mode === "new" ? "default" : "outline"} onClick={() => setMode("new")} className="flex-1">
                New Item
              </Button>
              <Button type="button" size="sm" variant={mode === "existing" ? "default" : "outline"} onClick={() => setMode("existing")} className="flex-1">
                Existing Card
              </Button>
            </div>
          )}

          {mode === "existing" && !editingId && (
            <div className="space-y-2">
              <Label>Pick a listing</Label>
              <Popover open={cardPickerOpen} onOpenChange={setCardPickerOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={cardPickerOpen}
                    className="w-full h-10 justify-between font-normal"
                  >
                    <span className="truncate">
                      {selectedCardId
                        ? (() => {
                            const c = inStockCards.find((c) => c.id === selectedCardId);
                            return c ? `${c.name} — ${CURRENCY}${Number(c.price).toFixed(0)}` : "Choose a card…";
                          })()
                        : "Choose a card…"}
                    </span>
                    <ChevronsUpDown className="w-4 h-4 shrink-0 opacity-50 ml-2" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                  {/* value is the card's uuid (needed for selection tracking), which
                      cmdk would otherwise also fuzzy-match against -- a search term
                      can coincidentally match random id characters and surface an
                      unrelated card. Restrict matching to the keywords instead. */}
                  <Command filter={(_value, search, keywords) => ((keywords ?? []).join(" ").toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}>
                    <CommandInput placeholder="Search listings by name, set, or number…" />
                    <CommandList className="max-h-72">
                      <CommandEmpty>No in-stock listings match.</CommandEmpty>
                      <CommandGroup>
                        {inStockCards.map((c) => (
                          <CommandItem
                            key={c.id}
                            value={c.id}
                            keywords={[c.name, c.card_set, c.card_number].filter((v): v is string => Boolean(v))}
                            onSelect={() => {
                              onSelectCard(c.id);
                              setCardPickerOpen(false);
                            }}
                          >
                            <Check className={cn("w-4 h-4 mr-2 shrink-0", selectedCardId === c.id ? "opacity-100" : "opacity-0")} />
                            <span className="truncate">{c.name} — {CURRENCY}{Number(c.price).toFixed(0)}</span>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
          )}

          <div className="space-y-2">
            <Label>Photo</Label>
            {photoPreview ? (
              <div className="relative aspect-[4/3] max-w-[220px] rounded-xl overflow-hidden border border-border">
                <img src={photoPreview} alt="preview" className="w-full h-full object-cover" />
                <Button size="icon" variant="destructive" className="absolute top-2 right-2 h-7 w-7" onClick={() => onPickPhoto(null)}>
                  <X className="w-4 h-4" />
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-2 flex-wrap">
                  <Button type="button" variant="outline" onClick={() => photoFileRef.current?.click()} className="flex-1 min-w-[140px]">
                    <Camera className="w-4 h-4 mr-2" /> Take / Choose Photo
                  </Button>
                  <input ref={photoFileRef} type="file" accept="image/*" className="hidden" onChange={(e) => onPickPhoto(e.target.files?.[0] || null)} />
                </div>
                <div className="flex gap-2">
                  <Input
                    value={photoUrlInput}
                    onChange={(e) => setPhotoUrlInput(e.target.value)}
                    placeholder="…or paste an image URL"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && photoUrlInput.trim()) {
                        e.preventDefault();
                        onPickPhotoUrl(photoUrlInput.trim());
                        setPhotoUrlInput("");
                      }
                    }}
                  />
                  <Button type="button" variant="secondary" onClick={() => { if (photoUrlInput.trim()) { onPickPhotoUrl(photoUrlInput.trim()); setPhotoUrlInput(""); } }}>
                    Use URL
                  </Button>
                </div>
              </div>
            )}
          </div>

          <AdditionalPhotosField urls={extraPhotoUrls} onChange={setExtraPhotoUrls} />

          <div className="space-y-2">
            <Label>Video (optional)</Label>
            {videoPreview ? (
              <div className="relative aspect-[4/3] max-w-[220px] rounded-xl overflow-hidden border border-border bg-black flex items-center justify-center">
                <video src={videoPreview} controls muted className="w-full h-full object-contain" />
                <Button size="icon" variant="destructive" className="absolute top-2 right-2 h-7 w-7" onClick={() => onPickVideo(null)}>
                  <X className="w-4 h-4" />
                </Button>
              </div>
            ) : (
              <div className="flex gap-2 flex-wrap">
                <Button type="button" variant="outline" onClick={() => videoFileRef.current?.click()} disabled={isProcessingVideo} className="flex-1 min-w-[140px]">
                  {isProcessingVideo ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Compressing…</> : <><Video className="w-4 h-4 mr-2" /> Record / Choose Video</>}
                </Button>
                <input ref={videoFileRef} type="file" accept="video/*" className="hidden" onChange={(e) => onPickVideo(e.target.files?.[0] || null)} />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Charizard VMAX — PSA 10" />
          </div>
          <div className="space-y-2">
            <Label>Description (optional)</Label>
            <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Condition notes, backstory, what makes it special…" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Starting Price ({CURRENCY})</Label>
              <Input type="number" inputMode="numeric" min={100} value={startingPrice} onChange={(e) => setStartingPrice(e.target.value)} />
            </div>
            <div>
              <Label>Bid Increment ({CURRENCY})</Label>
              <Input type="number" inputMode="numeric" min={100} value={bidIncrement} onChange={(e) => setBidIncrement(e.target.value)} />
            </div>
            <div>
              <Label>Start Time</Label>
              <Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
            </div>
            <div>
              <Label>End Time</Label>
              <Input type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} />
            </div>
          </div>

          <div className="flex gap-2">
            {editingId && (
              <Button type="button" variant="outline" onClick={resetForm} className="h-12">
                Cancel
              </Button>
            )}
            <Button onClick={publish} disabled={publishing || isProcessingVideo} className="flex-1 h-12 gradient-gold text-primary-foreground font-bold text-base">
              {publishing ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : editingId ? (
                <Save className="w-4 h-4 mr-2" />
              ) : (
                <Upload className="w-4 h-4 mr-2" />
              )}
              {editingId ? "Save Changes" : "Create Auction"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-6">
        <Card className="gradient-card-bg border-border">
          <CardHeader>
            <CardTitle>Auctions ({items.length})</CardTitle>
            {(staleAuctions.length > 0 || heldBack > 0) && (
              <div className="flex flex-wrap items-center gap-2 pt-2 text-sm">
                {staleAuctions.length > 0 && (
                  <Button size="sm" variant="outline" disabled={purging} onClick={purgeOldAuctions}>
                    <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                    Clear {staleAuctions.length} result{staleAuctions.length === 1 ? "" : "s"} older than {AUCTION_RESULT_RETENTION_DAYS} days
                  </Button>
                )}
                {heldBack > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {heldBack} older win{heldBack === 1 ? "" : "s"} kept: not recorded in Sales History yet.
                  </span>
                )}
              </div>
            )}
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-[60vh] overflow-y-auto">
              {loading ? (
                <p className="text-sm text-muted-foreground text-center py-8">Loading…</p>
              ) : items.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">No auctions yet.</p>
              ) : (
                items.map((item) => {
                  const label = statusLabel(item);
                  const status = effectiveAuctionStatus(item, now);
                  return (
                    <div key={item.id} className="rounded-lg border border-border bg-background/40 p-2.5">
                      <div className="flex items-start gap-3">
                        {(item.photo_url || item.video_url) && (
                          <div className="w-12 h-12 flex-shrink-0 rounded overflow-hidden bg-muted">
                            {item.video_url ? (
                              <video src={item.video_url} className="w-full h-full object-cover" muted playsInline preload="none" />
                            ) : (
                              <img src={item.photo_url!} alt={item.title} className="w-full h-full object-cover" />
                            )}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold truncate">{item.title}</p>
                          <span className={`inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${label.cls}`}>
                            <Clock className="w-2.5 h-2.5" /> {label.text}
                          </span>
                          <p className="text-xs text-muted-foreground mt-1">
                            {item.current_bid != null ? `Current: ${CURRENCY}${Number(item.current_bid).toFixed(0)} by ${item.current_bid_name}` : `Starting at ${CURRENCY}${Number(item.starting_price).toFixed(0)}`}
                            {" · "}{item.bid_count} bid{item.bid_count === 1 ? "" : "s"}
                          </p>
                          {status === "ended" && item.winner_name && (
                            <p className="text-xs font-semibold text-primary flex items-center gap-1 mt-0.5">
                              {item.ended_via_buy_now ? (
                                <><Zap className="w-3 h-3" /> {item.winner_name} bought directly for {CURRENCY}{Number(item.winner_amount).toFixed(0)}</>
                              ) : (
                                <><Trophy className="w-3 h-3" /> {item.winner_name} won for {CURRENCY}{Number(item.winner_amount).toFixed(0)}</>
                              )}
                              {item.ended_via_buy_now && !recordedAuctionIds.has(item.id) && (
                                <span className="ml-1 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-primary/20 text-primary">
                                  Buy Now · unpaid
                                </span>
                              )}
                              {recordedAuctionIds.has(item.id) && (
                                <span className="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-success/20 text-success">
                                  <Receipt className="w-2.5 h-2.5" /> In Sales History
                                </span>
                              )}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <Button size="icon" variant="ghost" className="h-7 w-7" title="Edit" onClick={() => startEdit(item)}>
                            <Pencil className="w-4 h-4 text-muted-foreground" />
                          </Button>
                          {status === "ended" && item.winner_name && (
                            <Button size="icon" variant="ghost" className="h-7 w-7" title="Message winner on WhatsApp" onClick={() => messageWinnerOnWhatsApp(item)}>
                              <MessageCircle className="w-4 h-4 text-success" />
                            </Button>
                          )}
                          {status === "ended" && item.winner_name && !recordedAuctionIds.has(item.id) && (
                            <Button size="icon" variant="ghost" className="h-7 w-7" title="Record sale in Sales History (once paid)" onClick={() => recordSale(item)}>
                              <Receipt className="w-4 h-4 text-primary" />
                            </Button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`More actions for ${item.title}`}>
                                <MoreHorizontal className="w-4 h-4 text-muted-foreground" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                              {(status === "scheduled" || status === "live") && (
                                <DropdownMenuItem onClick={() => endNow(item)}>
                                  <StopCircle className="w-4 h-4 mr-2 text-primary" /> End now
                                </DropdownMenuItem>
                              )}
                              {(status === "scheduled" || status === "live") && (
                                <DropdownMenuItem onClick={() => cancelAuction(item)} className="text-destructive focus:text-destructive">
                                  <Ban className="w-4 h-4 mr-2" /> Cancel auction
                                </DropdownMenuItem>
                              )}
                              {status === "live" && item.current_bid_session_id && (
                                <DropdownMenuItem onClick={() => banCurrentBidderAndUndo(item)} className="text-destructive focus:text-destructive">
                                  <UserX className="w-4 h-4 mr-2" /> Ban bidder &amp; undo
                                </DropdownMenuItem>
                              )}
                              {status === "ended" && item.winner_name && recordedAuctionIds.has(item.id) && (
                                <DropdownMenuItem onClick={() => unrecordSale(item)}>
                                  <Undo2 className="w-4 h-4 mr-2" /> Remove from Sales History
                                </DropdownMenuItem>
                              )}
                              {status === "ended" && item.ended_via_buy_now && !recordedAuctionIds.has(item.id) && (
                                <DropdownMenuItem onClick={() => resumeBidding(item)}>
                                  <Gavel className="w-4 h-4 mr-2 text-primary" /> Resume bidding
                                </DropdownMenuItem>
                              )}
                              {status === "ended" && item.winner_name && (
                                <DropdownMenuItem onClick={() => banWinnerAndRerun(item)} className="text-destructive focus:text-destructive">
                                  <ShieldOff className="w-4 h-4 mr-2" /> Ban winner &amp; rerun
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => deleteAuction(item)} className="text-destructive focus:text-destructive">
                                <Trash2 className="w-4 h-4 mr-2" /> Delete auction
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="gradient-card-bg border-border">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ShieldOff className="w-5 h-5 text-primary" /> Blocked Bidders</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2 flex-wrap">
              <Input placeholder="Phone number" value={blockPhone} onChange={(e) => setBlockPhone(e.target.value)} className="flex-1 min-w-[140px]" />
              <Input placeholder="Reason (optional)" value={blockReason} onChange={(e) => setBlockReason(e.target.value)} className="flex-1 min-w-[140px]" />
              <Button onClick={addBlock} disabled={blockBusy} variant="destructive">
                {blockBusy ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Ban className="w-4 h-4 mr-1.5" />} Block
              </Button>
            </div>
            {blocked.length === 0 ? (
              <p className="text-sm text-muted-foreground">No one is blocked.</p>
            ) : (
              <ul className="space-y-1.5 max-h-60 overflow-y-auto">
                {blocked.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-2 text-sm border border-border rounded-md p-2 bg-background/40">
                    <div className="min-w-0">
                      <p className="font-medium">{b.phone}</p>
                      {b.reason && <p className="text-xs text-muted-foreground truncate">{b.reason}</p>}
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => removeBlock(b)}>Unblock</Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </div>
  );
}
