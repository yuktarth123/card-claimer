import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { prepareImageForUpload } from "@/lib/imagePrep";
import { Database } from "@/integrations/supabase/types";
import { searchPokemonCards, TCGCard } from "@/lib/pokemontcg";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { Camera, Upload, Search, Trash2, Plus, Minus, X, Loader2, Lock, Clock, Edit, Video, Wrench, Filter, ArrowDownWideNarrow, ArrowUpWideNarrow, CheckCircle2, Gift, Trophy, PackageCheck, LogOut, Copy, ExternalLink, Gavel, Mail, IndianRupee } from "lucide-react";
import { CURRENCY, SELLER_NAME, CARD_CONDITIONS, ITEM_TYPES, INVENTORY_STATUSES, PREORDER_SHIPPING_TEXT, GRADING_COMPANIES, VISUAL_TIERS, SHIPPING_TIERS } from "@/config";
import { getCachedUsdToInrRate, refreshUsdToInrRate } from "@/lib/fxRate";
import { ComboSelect } from "@/components/ComboSelect";
import { SaleTimeManager } from "@/components/SaleTimeManager";
import AppLogo from "@/components/AppLogo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EditCardDialog } from "@/components/EditCardDialog";
import { ConfirmDialog, type ConfirmState } from "@/components/ConfirmDialog";
import { NotifyOptInsDialog, type OptInRecipient } from "@/components/NotifyOptInsDialog";
import { AdditionalPhotosField } from "@/components/AdditionalPhotosField";
import { Textarea } from "@/components/ui/textarea";
import { SaleManager } from "@/components/SaleManager";
import { SiteWideSaleManager } from "@/components/SiteWideSaleManager";
import { SalesHistory } from "@/components/SalesHistory";
import { AnalyticsDashboard } from "@/components/AnalyticsDashboard";
import { BoxBreakManager } from "@/components/BoxBreakManager";
import { AuctionManager } from "@/components/AuctionManager";
import { CardScanner, ScannedCard } from "@/components/CardScanner";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { useAdminSession } from "@/hooks/useAdminSession";
import { AdminLogin } from "@/components/AdminLogin";
import { cn, parseStorageUrl } from "@/lib/utils";
import { isComingSoon } from "@/lib/inventory";
import { prepareVideoForUpload, isPayloadTooLargeError } from "@/lib/videoUpload";

type DbCard = Database["public"]["Tables"]["cards"]["Row"];
type DbClaim = Database["public"]["Tables"]["claims"]["Row"];
type PriceFilter = "all" | "under-100" | "100-500" | "500-1000" | "1000-plus";
type StatusFilter = "all" | "in_stock" | "coming_soon" | "sold_out" | "pending_claims";
type ItemTypeFilter = "all" | "card" | "slab" | "sealed_product" | "accessory";
type SortOrder = "newest" | "price-asc" | "price-desc";

// Best-effort match between a vision-identified card and the TCG API's
// search results for that name -- prefers an exact number match (most
// specific), then a set-name match, else the API's own top result (already
// ordered by -set.releaseDate).
function pickBestTcgMatch(results: TCGCard[], visionSet: string | null, visionNumber: string | null): TCGCard | null {
  if (results.length === 0) return null;
  if (visionNumber) {
    const byNumber = results.find((r) => r.number === visionNumber);
    if (byNumber) return byNumber;
  }
  if (visionSet) {
    const setKey = visionSet.toLowerCase();
    const bySet = results.find((r) => r.set?.name?.toLowerCase().includes(setKey));
    if (bySet) return bySet;
  }
  return results[0];
}

const Admin = () => {
  const { session, loading: authLoading } = useAdminSession();
  const [cards, setCards] = useState<DbCard[]>([]);
  const [claims, setClaims] = useState<DbClaim[]>([]);
  const [name, setName] = useState("");
  const [itemType, setItemType] = useState<string>("card");
  const [status, setStatus] = useState<string>("in_stock");
  const [cardSet, setCardSet] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [rarity, setRarity] = useState("");
  const [category, setCategory] = useState("");
  const [language, setLanguage] = useState("English");
  const [isPreorder, setIsPreorder] = useState(false);
  const [isVintage, setIsVintage] = useState(false);
  const [price, setPrice] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [condition, setCondition] = useState<string>(CARD_CONDITIONS[0]);
  const [gradingCompany, setGradingCompany] = useState<string>(GRADING_COMPANIES[0]);
  const [grade, setGrade] = useState("");
  const [certNumber, setCertNumber] = useState("");
  const [populationCount, setPopulationCount] = useState("");
  const [populationNote, setPopulationNote] = useState("");
  const [slabDescription, setSlabDescription] = useState("");
  const [visualTier, setVisualTier] = useState<string>("standard");
  const [shippingTier, setShippingTier] = useState<string>("auto");
  const [weightGrams, setWeightGrams] = useState("");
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
  const [isUpdatingConditions, setIsUpdatingConditions] = useState(false);
  const photoFileRef = useRef<HTMLInputElement>(null);
  const videoFileRef = useRef<HTMLInputElement>(null);
  const addCardFormRef = useRef<HTMLDivElement>(null);
  const isSlab = itemType === "slab";

  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<TCGCard[]>([]);
  const [selectedTcg, setSelectedTcg] = useState<TCGCard | null>(null);
  const [tcgImageUrl, setTcgImageUrl] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<DbCard | null>(null);
  const [notifyTarget, setNotifyTarget] = useState<{
    card: DbCard;
    confirmMode: boolean;
    recipients: OptInRecipient[];
    goLiveOnConfirm: boolean;
  } | null>(null);
  const [activeTab, setActiveTab] = useState("listings");
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [adjustingStockId, setAdjustingStockId] = useState<string | null>(null);
  const [interestCountsByCard, setInterestCountsByCard] = useState<Record<string, number>>({});
  const [overviewStats, setOverviewStats] = useState<{
    unrecordedAuctionWins: number;
    todayRevenue: number;
    activeSaleName: string | null;
  }>({ unrecordedAuctionWins: 0, todayRevenue: 0, activeSaleName: null });

  const [priceFilter, setPriceFilter] = useState<PriceFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [itemTypeFilter, setItemTypeFilter] = useState<ItemTypeFilter>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [listingSearch, setListingSearch] = useState("");

  const fetchCards = async () => {
    let query = supabase.from("cards").select("*");

    if (priceFilter === "under-100") {
      query = query.lt("price", 100);
    } else if (priceFilter === "100-500") {
      query = query.gte("price", 100).lte("price", 500);
    } else if (priceFilter === "500-1000") {
      query = query.gte("price", 500).lte("price", 1000);
    } else if (priceFilter === "1000-plus") {
      query = query.gte("price", 1000);
    }

    if (sortOrder === "price-asc") {
      query = query.order("price", { ascending: true });
    } else if (sortOrder === "price-desc") {
      query = query.order("price", { ascending: false });
    } else {
      query = query.order("created_at", { ascending: false });
    }

    const { data: cardsData, error: cardsError } = await query;

    if (cardsError) {
      console.error("Error fetching listings:", cardsError);
      toast.error("Failed to load listings.");
    } else if (cardsData) {
      setCards(cardsData);
    }
  };

  const fetchClaims = async () => {
    const { data, error } = await supabase
      .from("claims")
      .select("*")
      .order("claimed_at", { ascending: false });
    if (error) {
      console.error("Error fetching claims:", error);
    } else if (data) {
      setClaims(data);
    }
  };

  const fetchInterestCounts = async () => {
    const { data, error } = await supabase.rpc("get_coming_soon_interest_counts");
    if (error) {
      console.error("Error fetching interest counts:", error);
      return;
    }
    const next: Record<string, number> = {};
    for (const row of data ?? []) {
      next[row.card_id] = Number(row.interested_count) || 0;
    }
    setInterestCountsByCard(next);
  };

  const fetchOverviewStats = async () => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [endedAuctionsRes, auctionTxRes, todayTxRes, activeSaleRes] = await Promise.all([
      supabase
        .from("auction_items")
        .select("id")
        .eq("status", "ended")
        .not("winner_name", "is", null),
      supabase
        .from("transactions")
        .select("auction_item_id")
        .not("auction_item_id", "is", null),
      supabase
        .from("transactions")
        .select("final_price")
        .gte("transaction_date", startOfToday.toISOString()),
      supabase
        .from("sales")
        .select("name")
        .is("ended_at", null)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const recordedIds = new Set(
      (auctionTxRes.data ?? [])
        .map((r) => r.auction_item_id)
        .filter((id): id is string => Boolean(id))
    );
    const unrecordedAuctionWins = (endedAuctionsRes.data ?? []).filter(
      (a) => !recordedIds.has(a.id)
    ).length;
    const todayRevenue = (todayTxRes.data ?? []).reduce(
      (sum, r) => sum + (Number(r.final_price) || 0),
      0
    );
    const activeSaleName = activeSaleRes.data?.name ?? null;

    setOverviewStats({ unrecordedAuctionWins, todayRevenue, activeSaleName });
  };

  useEffect(() => {
    fetchCards();
    fetchClaims();
    fetchInterestCounts();
    fetchOverviewStats();

    const cardsChannel = supabase
      .channel("admin-cards-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "cards" }, () => {
        fetchCards();
      })
      .subscribe();

    const claimsChannel = supabase
      .channel("admin-claims-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "claims" }, () => {
        fetchClaims();
      })
      .subscribe();

    const notifyChannel = supabase
      .channel("admin-notify-opt-ins")
      .on("postgres_changes", { event: "*", schema: "public", table: "coming_soon_notifications" }, () => {
        fetchInterestCounts();
      })
      .subscribe();

    const txChannel = supabase
      .channel("admin-overview-tx")
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, () => {
        fetchOverviewStats();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "auction_items" }, () => {
        fetchOverviewStats();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "sales" }, () => {
        fetchOverviewStats();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(cardsChannel);
      supabase.removeChannel(claimsChannel);
      supabase.removeChannel(notifyChannel);
      supabase.removeChannel(txChannel);
    };
  }, [priceFilter, sortOrder]);

  // Belt-and-suspenders alongside the same sweep on the storefront: releases
  // claims left stale after a buyer closes their tab without checking out,
  // so it isn't solely dependent on someone else claiming something.
  useEffect(() => {
    const sweep = () => {
      supabase.rpc("release_expired_claims").then(({ error }) => {
        if (error) console.error("Error releasing expired claims:", error);
      });
    };
    sweep();
    const interval = setInterval(sweep, 60_000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    refreshUsdToInrRate();
  }, []);

  const distinct = (key: keyof DbCard) =>
    Array.from(new Set(cards.map((c) => c[key]).filter(Boolean))) as string[];
  const knownCardSets = useMemo(() => distinct("card_set"), [cards]);
  const knownCategories = useMemo(() => distinct("category"), [cards]);
  const knownLanguages = useMemo(() => {
    const seen = new Set(distinct("language"));
    // Always offer these regardless of what's already been listed, since
    // they're this shop's common non-English stock (Japanese/Chinese bulk
    // lots seen in Live Listings) even before any card of that language has
    // been added through this form yet.
    ["English", "Japanese", "Chinese", "Korean"].forEach((l) => seen.add(l));
    return Array.from(seen);
  }, [cards]);
  const preorderCount = useMemo(() => cards.filter((c) => c.is_preorder).length, [cards]);
  const pendingClaimsCount = useMemo(
    () => claims.filter((c) => c.status === "claimed").length,
    [claims]
  );
  const heldCardIds = useMemo(
    () => new Set(claims.filter((c) => c.status === "claimed").map((c) => c.card_id)),
    [claims]
  );
  const totalWaitingOptIns = useMemo(
    () =>
      cards
        .filter((c) => isComingSoon(c))
        .reduce((sum, c) => sum + (interestCountsByCard[c.id] ?? 0), 0),
    [cards, interestCountsByCard]
  );

  // Client-side on top of the server-driven price/sort query above --
  // search and status/type filters don't need extra round trips.
  const visibleCards = useMemo(() => {
    const q = listingSearch.trim().toLowerCase();
    return cards.filter((c) => {
      if (itemTypeFilter !== "all" && c.item_type !== itemTypeFilter) return false;
      if (statusFilter === "coming_soon" && !isComingSoon(c)) return false;
      if (statusFilter === "in_stock" && (isComingSoon(c) || c.quantity_available <= 0)) return false;
      if (statusFilter === "sold_out" && (c.quantity_available > 0 || c.is_preorder || isComingSoon(c) || heldCardIds.has(c.id))) return false;
      if (statusFilter === "pending_claims" && !heldCardIds.has(c.id)) return false;
      if (!q) return true;
      return [c.name, c.card_set, c.card_number, c.rarity, c.category]
        .filter(Boolean)
        .some((f) => f!.toLowerCase().includes(q));
    });
  }, [cards, listingSearch, itemTypeFilter, statusFilter, heldCardIds]);

  const onPickPhoto = (file: File | null) => {
    setPhotoFile(file);
    setExistingPhotoUrl(null);
    if (file) {
      const url = URL.createObjectURL(file);
      setPhotoPreview(url);
    } else {
      setPhotoPreview(null);
    }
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

  const runSearch = async () => {
    if (!search.trim()) return;
    setSearching(true);
    const r = await searchPokemonCards(search);
    setResults(r);
    setSearching(false);
  };

  const pickTcg = (c: TCGCard) => {
    setSelectedTcg(c);
    setName(c.name);
    setCardSet(c.set?.name ?? "");
    setCardNumber(c.number ?? "");
    setRarity(c.rarity ?? "");
    setLanguage("English"); // pokemontcg.io only indexes English prints
    setTcgImageUrl(c.images?.large || c.images?.small || null);
    if (!photoFile && !existingPhotoUrl && (c.images?.large || c.images?.small)) {
      onPickPhotoUrl(c.images.large || c.images.small!);
    }
    setResults([]);

    let usdPrice: number | undefined;
    if (c.tcgplayer?.prices?.averageSellPrice) {
      usdPrice = c.tcgplayer.prices.averageSellPrice;
    } else if (c.cardmarket?.prices?.averageSellPrice) {
      usdPrice = c.cardmarket.prices.averageSellPrice;
    }

    if (usdPrice) {
      const inrPrice = usdPrice * getCachedUsdToInrRate();
      setPrice(inrPrice.toFixed(0));
      toast.success(`Price auto-filled: ${CURRENCY}${inrPrice.toFixed(0)}`);
    } else {
      toast.info("No price found for this card from the TCG API.");
    }
  };

  const handleScanned = async (scanned: ScannedCard) => {
    setSearching(true);
    const results = await searchPokemonCards(scanned.name);
    setSearching(false);

    const isEnglish = !scanned.language || scanned.language.toLowerCase() === "english";
    // pokemontcg.io only carries English prints. For any other language the
    // API's "best" match is a different physical release entirely (different
    // set, card number, artwork, and price) -- not just a wrong price, so we
    // don't apply that match at all and instead keep what the photo itself
    // told us (name translated for readability, but set/number as printed
    // on THIS card).
    const match = isEnglish ? pickBestTcgMatch(results, scanned.set, scanned.number) : null;

    if (match) {
      pickTcg(match);
    } else {
      // Baked into the listing title itself (not just Rarity) so it's
      // visible at a glance in the listings list, matching how these have
      // been named by hand before -- e.g. "Sawsbuck (Poke Ball Pattern)".
      setName(scanned.printVariant ? `${scanned.name} (${scanned.printVariant})` : scanned.name);
      setCardSet(scanned.set ?? "");
      setCardNumber(scanned.number ?? "");
      setLanguage(scanned.language || "English");
      // Not from the trusted TCG database here (no match found), so a
      // detected stamp/pattern is just as informational as everything else
      // in this branch -- still needs the same manual verification.
      if (scanned.printVariant) setRarity(scanned.printVariant);
      if (isEnglish) {
        toast.info("Identified the card, but couldn't find it in the TCG database — price and set need a manual check.");
      } else if (scanned.priceSuggestionInr && scanned.priceSuggestionSource === "gemini_search") {
        // Only the cited web-search estimate gets pre-filled -- the
        // Japanese-proxy fallback has been observed matching the wrong
        // print/rarity (no way to confirm it found the same parallel), so
        // that one is shown in the scanner as a reference only, never
        // written into the form. Still always paired with a toast making
        // clear this needs verifying either way.
        setPrice(scanned.priceSuggestionInr.toFixed(0));
        toast.warning(`${scanned.priceSuggestionLabel}: ${CURRENCY}${scanned.priceSuggestionInr.toFixed(0)} — verify before publishing, set/card # also need a manual check.`);
      } else {
        toast.warning(`${scanned.language} print — the TCG database only has English-print data, so set/card #/price weren't auto-matched. Enter them manually.`);
      }
    }

    // Applied last (and unconditionally) so the real photo of the physical
    // card always wins over any stock image pickTcg/setDefault might have
    // just set -- setPhotoFile above is stale within this same tick, so
    // ordering here (not a guard inside pickTcg) is what makes this correct.
    const photoFile = new File([scanned.photoBlob], `scan-${Date.now()}.jpg`, { type: "image/jpeg" });
    onPickPhoto(photoFile);
  };

  // Only the per-listing fields reset after publishing -- Condition usually
  // stays the same across a whole shipment, so keeping it prefilled saves
  // re-typing for every listing.
  const resetForm = () => {
    setName("");
    setCardSet("");
    setCardNumber("");
    setRarity("");
    setCategory("");
    setStatus("in_stock");
    setIsPreorder(false);
    setIsVintage(false);
    setPrice("");
    setSalePrice("");
    setQuantity("1");
    setGradingCompany(GRADING_COMPANIES[0]);
    setGrade("");
    setCertNumber("");
    setPopulationCount("");
    setPopulationNote("");
    setSlabDescription("");
    setVisualTier("standard");
    setShippingTier("auto");
    setWeightGrams("");
    setPhotoFile(null);
    setPhotoPreview(null);
    setExistingPhotoUrl(null);
    setPhotoUrlInput("");
    setExtraPhotoUrls([]);
    setVideoFile(null);
    setVideoPreview(null);
    setExistingVideoUrl(null);
    setSearch("");
    setResults([]);
    setSelectedTcg(null);
    setTcgImageUrl(null);
    if (photoFileRef.current) photoFileRef.current.value = "";
    if (videoFileRef.current) videoFileRef.current.value = "";
  };

  const duplicateListing = (c: DbCard) => {
    setItemType(c.item_type);
    setStatus(c.status || "in_stock");
    setCardSet(c.card_set ?? "");
    setCardNumber(c.card_number ?? "");
    setRarity(c.rarity ?? "");
    setCategory(c.category ?? "");
    setCondition(c.condition ?? CARD_CONDITIONS[0]);
    setLanguage(c.language || "English");
    setName(c.name);
    setIsPreorder(c.is_preorder);
    setIsVintage(c.is_vintage);
    setGradingCompany(c.grading_company || GRADING_COMPANIES[0]);
    setGrade(c.grade ?? "");
    setCertNumber(c.cert_number ?? "");
    setPopulationCount(c.population_count != null ? String(c.population_count) : "");
    setPopulationNote(c.population_note ?? "");
    setSlabDescription(c.slab_description ?? "");
    setVisualTier(c.visual_tier ?? "standard");
    setShippingTier(c.shipping_tier ?? "auto");
    setWeightGrams(c.weight_grams != null ? String(c.weight_grams) : "");
    setPrice(String(c.price));
    setSalePrice(c.sale_price !== null ? String(c.sale_price) : "");
    setQuantity(String(c.quantity_total));
    setPhotoFile(null);
    setPhotoPreview(c.photo_url);
    setExistingPhotoUrl(c.photo_url);
    setExtraPhotoUrls(c.photo_urls ?? []);
    setVideoFile(null);
    setVideoPreview(c.video_url);
    setExistingVideoUrl(c.video_url);
    setSearch("");
    setResults([]);
    setSelectedTcg(null);
    setTcgImageUrl(null);
    if (photoFileRef.current) photoFileRef.current.value = "";
    if (videoFileRef.current) videoFileRef.current.value = "";
    addCardFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    toast.info("Copied into the form below — adjust and publish.");
  };

  const publish = async () => {
    if (!name.trim() || !price) {
      toast.error("Add a name and price");
      return;
    }

    const parsedPrice = Number(price);
    const parsedSalePrice = salePrice ? Number(salePrice) : null;
    const parsedQuantity = Math.max(1, Math.floor(Number(quantity) || 1));

    if (parsedSalePrice !== null && parsedSalePrice > parsedPrice) {
      toast.error("Sale price cannot be greater than the original price.");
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
      const { error: upErr } = await supabase.storage.from("card-images").upload(path, preparedPhoto, {
        cacheControl: "31536000", // paths are unique per upload (timestamp+random), never overwritten -- safe to cache for a year
        upsert: false,
      });
      if (upErr) {
        toast.error("Photo upload failed");
        setPublishing(false);
        return;
      }
      const { data } = supabase.storage.from("card-images").getPublicUrl(path);
      photo_url = data.publicUrl;
    }

    if (videoFile) {
      const path = `card-videos/${Date.now()}-${Math.random().toString(36).slice(2)}.${videoFile.name.split(".").pop() || "mp4"}`;
      const { error: upErr } = await supabase.storage.from("card-videos").upload(path, videoFile, {
        cacheControl: "31536000", // paths are unique per upload (timestamp+random), never overwritten -- safe to cache for a year
        upsert: false,
      });
      if (upErr) {
        toast.error(isPayloadTooLargeError(upErr) ? "Video is too large for upload (max 50MB). Try a shorter clip." : "Video upload failed");
        setPublishing(false);
        return;
      }
      const { data } = supabase.storage.from("card-videos").getPublicUrl(path);
      video_url = data.publicUrl;
    }

    const { error } = await supabase.from("cards").insert({
      name: name.trim(),
      item_type: itemType,
      status,
      card_set: cardSet.trim() || null,
      card_number: itemType === "card" || isSlab ? cardNumber.trim() || null : null,
      rarity: itemType === "card" || isSlab ? rarity.trim() || null : null,
      category: category.trim() || null,
      is_preorder: isPreorder,
      is_vintage: isVintage,
      language: language.trim() || "English",
      price: parsedPrice,
      sale_price: parsedSalePrice,
      condition,
      quantity_total: parsedQuantity,
      quantity_available: parsedQuantity,
      photo_url,
      photo_urls: extraPhotoUrls,
      video_url,
      tcg_image_url: tcgImageUrl,
      grading_company: isSlab ? gradingCompany : null,
      grade: isSlab ? grade.trim() || null : null,
      cert_number: isSlab ? certNumber.trim() || null : null,
      population_count: isSlab && populationCount.trim() ? Math.max(0, Math.floor(Number(populationCount))) : null,
      population_note: isSlab ? populationNote.trim() || null : null,
      slab_description: isSlab ? slabDescription.trim() || null : null,
      visual_tier: visualTier,
      shipping_tier: shippingTier === "auto" ? null : shippingTier,
      weight_grams: weightGrams.trim() && Number(weightGrams) > 0 ? Math.min(25000, Math.round(Number(weightGrams))) : null,
    });
    setPublishing(false);
    if (error) {
      console.error(error);
      toast.error("Couldn't publish");
    } else {
      toast.success(`Published ${name}!`);
      resetForm();
    }
  };

  const remove = (card: DbCard) => {
    setConfirmState({
      title: `Delete "${card.name}"?`,
      description: "Any pending claims on this listing will be removed too. This cannot be undone.",
      confirmLabel: "Delete listing",
      destructive: true,
      onConfirm: async () => {
        const { error } = await supabase.from("cards").delete().eq("id", card.id);
        if (error) {
          toast.error("Delete failed");
          return;
        }
        toast("Deleted");
        await removeCardMedia(card);
      },
    });
  };

  const removeCardMedia = async (card: DbCard) => {
    // Best-effort: the listing is already gone, so a storage hiccup here
    // shouldn't block the admin -- it just leaves an orphaned file to clean
    // up later instead of a broken listing they can't remove.
    const mediaUrls = [card.video_url, card.photo_url, ...(card.photo_urls ?? [])].filter(
      (u): u is string => !!u
    );
    const pathsByBucket = new Map<string, string[]>();
    for (const url of mediaUrls) {
      const parsed = parseStorageUrl(url);
      if (!parsed) continue;
      pathsByBucket.set(parsed.bucket, [...(pathsByBucket.get(parsed.bucket) ?? []), parsed.path]);
    }
    for (const [bucket, paths] of pathsByBucket) {
      const { error: storageError } = await supabase.storage.from(bucket).remove(paths);
      if (storageError) console.error(`Failed to delete ${bucket} files for card ${card.id}:`, storageError);
    }
  };

  // Sold-out = no stock left AND nobody currently holding an unpaid claim on
  // it (a 0-stock card with a live hold is reserved, not sold).
  const soldOutCards = useMemo(() => {
    const held = new Set(claims.filter((c) => c.status === "claimed").map((c) => c.card_id));
    // Pre-orders and coming_soon shipments aren't sold out.
    return cards.filter((c) => c.quantity_available <= 0 && !c.is_preorder && !isComingSoon(c) && !held.has(c.id));
  }, [cards, claims]);

  const handleDeleteSoldOut = () => {
    const targets = soldOutCards;
    if (targets.length === 0) return;
    setConfirmState({
      title: `Delete ${targets.length} sold-out listing${targets.length === 1 ? "" : "s"}?`,
      description:
        "Their photos/videos and claim records are removed. Past sales in Sales History are kept. This cannot be undone.",
      confirmLabel: "Delete sold-out",
      destructive: true,
      onConfirm: async () => {
        const ids = targets.map((c) => c.id);
        const { error } = await supabase.from("cards").delete().in("id", ids);
        if (error) {
          console.error(error);
          toast.error("Delete failed");
          return;
        }
        toast.success(`Deleted ${targets.length} sold-out listing(s)`);
        for (const card of targets) await removeCardMedia(card);
      },
    });
  };

  const handleMarkAllPreordersReady = () => {
    setConfirmState({
      title: `Mark all ${preorderCount} pre-orders as ready stock?`,
      description: "You'll still need to enter each item's actual stock count afterward.",
      confirmLabel: "Mark ready stock",
      onConfirm: async () => {
        const { data, error } = await supabase.rpc("mark_all_preorders_ready_stock");
        if (error) {
          console.error(error);
          toast.error("Failed to update pre-orders");
        } else {
          toast.success(`${data ?? 0} listing(s) marked as ready stock. Remember to update stock counts.`);
          fetchCards();
        }
      },
    });
  };

  const handleReleaseClaim = (claimId: string) => {
    setConfirmState({
      title: "Release this claim?",
      description: "The held units will be returned to available stock.",
      confirmLabel: "Release claim",
      onConfirm: async () => {
        const { error } = await supabase.rpc("admin_release_claim", { _claim_id: claimId });
        if (error) {
          console.error(error);
          toast.error("Failed to release claim.");
        } else {
          toast.success("Claim released, stock restored.");
        }
      },
    });
  };

  const handleMarkClaimSold = (claim: DbClaim) => {
    const finalPrice = Number(claim.quantity) * Number(claim.unit_price);
    setConfirmState({
      title: `Mark ${claim.quantity} unit${claim.quantity === 1 ? "" : "s"} as sold?`,
      description: `Buyer: ${claim.buyer_name}\nTotal: ${CURRENCY}${finalPrice.toFixed(0)}`,
      confirmLabel: "Mark sold",
      onConfirm: async () => {
        const { error } = await supabase.rpc("mark_claim_as_sold", {
          _claim_id: claim.id,
          _buyer_name: claim.buyer_name,
          _final_price: finalPrice,
          _buyer_phone: claim.buyer_phone ?? null,
        });
        if (error) {
          console.error(error);
          toast.error("Failed to mark as sold");
        } else {
          toast.success(`Sold to ${claim.buyer_name}!`);
        }
      },
    });
  };

  const handleAdjustStock = async (card: DbCard, delta: number) => {
    const nextAvailable = Math.max(0, card.quantity_available + delta);
    const actualDelta = nextAvailable - card.quantity_available;
    if (actualDelta === 0) return;
    const nextTotal = Math.max(nextAvailable, card.quantity_total + actualDelta);
    setAdjustingStockId(card.id);
    const { error } = await supabase
      .from("cards")
      .update({
        quantity_available: nextAvailable,
        quantity_total: nextTotal,
      })
      .eq("id", card.id);
    setAdjustingStockId(null);
    if (error) {
      console.error("Error adjusting stock:", error);
      toast.error("Failed to update stock.");
    } else {
      setCards((prev) =>
        prev.map((c) =>
          c.id === card.id
            ? { ...c, quantity_available: nextAvailable, quantity_total: nextTotal }
            : c
        )
      );
    }
  };

  const handleOpenOptIns = async (card: DbCard) => {
    const { data, error } = await supabase.rpc("get_opt_ins_for_card", { _card_id: card.id });
    if (error) {
      console.error("Error loading email alerts:", error);
      toast.error("Failed to load email subscribers.");
      return;
    }
    setNotifyTarget({
      card,
      confirmMode: false,
      recipients: (data as OptInRecipient[] | null) ?? [],
      goLiveOnConfirm: false,
    });
  };

  const handleEditClick = (card: DbCard) => {
    setEditingCard(card);
    setIsEditDialogOpen(true);
  };

  const performStatusFlip = async (card: DbCard, nextStatus: "in_stock" | "coming_soon") => {
    const waitingCount = interestCountsByCard[card.id] ?? 0;
    const { error } = await supabase
      .from("cards")
      .update({ status: nextStatus })
      .eq("id", card.id);
    if (error) {
      console.error("Error updating status:", error);
      toast.error("Failed to update availability status.");
      return false;
    }
    if (nextStatus === "in_stock") {
      toast.success(
        waitingCount > 0
          ? `${card.name} is now LIVE! Auto-email triggered for waiting subscribers.`
          : `${card.name} is now LIVE & purchasable!`
      );
    } else {
      toast.success(`${card.name} moved to Coming Soon.`);
    }
    fetchCards();
    return true;
  };

  const handleFlipStatus = async (card: DbCard, nextStatus: "in_stock" | "coming_soon") => {
    await performStatusFlip(card, nextStatus);
  };

  const handleCardWentLiveFromEdit = async (card: DbCard) => {
    const waitingCount = interestCountsByCard[card.id] ?? 0;
    if (waitingCount > 0) {
      toast.info(
        card.is_preorder
          ? `Pre-Order auto-email triggered for ${card.name}.`
          : `Live auto-email triggered for ${card.name}.`
      );
    }
  };

  const setDefaultConditions = () => {
    setConfirmState({
      title: `Set default condition to "${CARD_CONDITIONS[0]}"?`,
      description:
        "Applies to ALL listings that currently have no condition set. This cannot be undone.",
      confirmLabel: "Apply condition",
      onConfirm: async () => {
        setIsUpdatingConditions(true);
        const { error } = await supabase
          .from("cards")
          .update({ condition: CARD_CONDITIONS[0] })
          .is("condition", null);

        if (error) {
          console.error("Error setting default conditions:", error);
          toast.error("Failed to set default conditions.");
        } else {
          toast.success("All listings without a condition are now set!");
          fetchCards();
        }
        setIsUpdatingConditions(false);
      },
    });
  };

  const claimsForCard = (cardId: string) => claims.filter((c) => c.card_id === cardId);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!session) {
    return <AdminLogin />;
  }

  return (
    <div className="min-h-screen pb-12">
      <header className="border-b border-border">
        <div className="container py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-xl gradient-gold flex items-center justify-center shadow-glow">
              <AppLogo className="w-full h-full" alt={`${SELLER_NAME} Logo`} />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-black truncate">{SELLER_NAME} Console</h1>
              <p className="text-xs text-muted-foreground">Quick-list cards & sealed product for the live drop</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <a href="/leaderboard" className="text-muted-foreground hover:text-foreground underline">Leaderboard</a>
            <a href="/" className="text-muted-foreground underline">View sale →</a>
            <Button size="sm" variant="ghost" onClick={() => supabase.auth.signOut()}>
              <LogOut className="w-4 h-4 mr-1.5" /> Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="container py-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <button
            type="button"
            onClick={() => {
              setActiveTab("listings");
              setStatusFilter("pending_claims");
            }}
            className="text-left rounded-xl border border-border bg-card/80 hover:border-primary/60 transition-colors p-3 flex items-center gap-3"
          >
            <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center shrink-0", pendingClaimsCount > 0 ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}>
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold">Pending Claims</p>
              <p className="text-xl font-black leading-tight">{pendingClaimsCount}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("auctions")}
            className="text-left rounded-xl border border-border bg-card/80 hover:border-primary/60 transition-colors p-3 flex items-center gap-3"
          >
            <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center shrink-0", overviewStats.unrecordedAuctionWins > 0 ? "bg-amber-500/15 text-amber-400" : "bg-muted text-muted-foreground")}>
              <Gavel className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold truncate">Unrecorded Wins</p>
              <p className="text-xl font-black leading-tight">{overviewStats.unrecordedAuctionWins}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("listings");
              setStatusFilter("coming_soon");
            }}
            className="text-left rounded-xl border border-border bg-card/80 hover:border-primary/60 transition-colors p-3 flex items-center gap-3"
          >
            <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center shrink-0", totalWaitingOptIns > 0 ? "bg-success/15 text-success" : "bg-muted text-muted-foreground")}>
              <MessageCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold truncate">Waiting Opt-Ins</p>
              <p className="text-xl font-black leading-tight">{totalWaitingOptIns}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab(overviewStats.activeSaleName ? "leaderboard" : "sales")}
            className="text-left rounded-xl border border-border bg-card/80 hover:border-primary/60 transition-colors p-3 flex items-center gap-3"
          >
            <div className="w-9 h-9 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <IndianRupee className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold truncate">Today&apos;s Revenue</p>
              <p className="text-xl font-black leading-tight truncate">
                {CURRENCY}{overviewStats.todayRevenue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </p>
              {overviewStats.activeSaleName && (
                <p className="text-[10px] text-success font-semibold truncate">
                  Live sale: {overviewStats.activeSaleName}
                </p>
              )}
            </div>
          </button>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-6 max-w-full overflow-x-auto justify-start">
            <TabsTrigger value="listings" className="shrink-0">Inventory</TabsTrigger>
            <TabsTrigger value="breaks" className="shrink-0">Box Breaks</TabsTrigger>
            <TabsTrigger value="auctions" className="shrink-0">Auctions</TabsTrigger>
            <TabsTrigger value="sales" className="shrink-0">Sales History</TabsTrigger>
            <TabsTrigger value="leaderboard" className="shrink-0">Leaderboard</TabsTrigger>
            <TabsTrigger value="stats" className="shrink-0">Statistics</TabsTrigger>
            <TabsTrigger value="setup" className="shrink-0">Sale Setup</TabsTrigger>
          </TabsList>

          <TabsContent value="breaks">
            <BoxBreakManager />
          </TabsContent>

          <TabsContent value="auctions">
            <AuctionManager cards={cards} />
          </TabsContent>

          <TabsContent value="leaderboard" className="grid lg:grid-cols-2 gap-6 [&>*]:min-w-0">
            <PrizeEditor />
            <SaleManager />
          </TabsContent>

          <TabsContent value="setup" className="grid lg:grid-cols-2 gap-6 [&>*]:min-w-0">
        {/* Sale Time Manager */}
        <Card className="gradient-card-bg border-border lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-primary" /> Manage Sale Start Time
            </CardTitle>
          </CardHeader>
          <CardContent>
            <SaleTimeManager />
          </CardContent>
        </Card>

        {/* Utility Card for default condition */}
        <Card className="gradient-card-bg border-border lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wrench className="w-5 h-5 text-primary" /> Utilities
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <Label>Set Default Condition</Label>
              <p className="text-sm text-muted-foreground">
                Click this button to set the condition of all listings that currently have no condition specified.
              </p>
              <Button
                onClick={setDefaultConditions}
                disabled={isUpdatingConditions}
                variant="secondary"
                className="w-full sm:w-auto"
              >
                {isUpdatingConditions ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                Set All Unspecified Conditions to "{CARD_CONDITIONS[0]}"
              </Button>
            </div>
          </CardContent>
        </Card>

        <SiteWideSaleManager />
          </TabsContent>

          <TabsContent value="listings" className="grid lg:grid-cols-2 gap-6 [&>*]:min-w-0">
        {/* Quick list form */}
        <Card className="gradient-card-bg border-border" ref={addCardFormRef}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus className="w-5 h-5 text-primary" /> Add a Listing
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Item Type */}
            <div className="space-y-2">
              <Label>Listing Type</Label>
              <Select value={itemType} onValueChange={setItemType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ITEM_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {/* Availability Status */}
            <div className="space-y-2">
              <Label>Availability Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {INVENTORY_STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {/* TCG database search -- single cards and slabs only (a slab is still a specific card) */}
            {(itemType === "card" || isSlab) && (
              <div className="space-y-2">
                <Label>Search Pokémon TCG Database</Label>
                <div className="flex gap-2">
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Charizard, or base1 4"
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), runSearch())}
                  />
                  <Button type="button" variant="secondary" onClick={runSearch} disabled={searching}>
                    {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  </Button>
                </div>
                <Button type="button" variant="outline" onClick={() => setScannerOpen(true)} className="w-full">
                  <Camera className="w-4 h-4 mr-2" /> Scan Card with Camera
                </Button>
                {results.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-64 overflow-y-auto p-1 border border-border rounded-lg">
                    {results.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => pickTcg(c)}
                        className="text-left rounded-lg overflow-hidden border border-border hover:border-primary transition-colors"
                      >
                        {c.images?.small && <img src={c.images.small} alt={c.name} className="w-full aspect-[2/3] object-cover" />}
                        <p className="text-[10px] px-1 py-0.5 truncate">{c.name}</p>
                      </button>
                    ))}
                  </div>
                )}
                {selectedTcg && (
                  <p className="text-xs text-muted-foreground">
                    Selected: {selectedTcg.name} · {selectedTcg.set?.name} · {selectedTcg.rarity}
                  </p>
                )}
              </div>
            )}

            {/* Photo Upload */}
            <div className="space-y-2">
              <Label>Photo</Label>
              {photoPreview ? (
                <div className="relative aspect-[3/4] max-w-[200px] rounded-xl overflow-hidden border border-border">
                  <img src={photoPreview} alt="preview" className="w-full h-full object-cover" />
                  <Button
                    size="icon"
                    variant="destructive"
                    className="absolute top-2 right-2 h-7 w-7"
                    onClick={() => onPickPhoto(null)}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex gap-2 flex-wrap">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => photoFileRef.current?.click()}
                      className="flex-1 min-w-[140px]"
                    >
                      <Camera className="w-4 h-4 mr-2" /> Take Photo / Choose Photo
                    </Button>
                    <input
                      ref={photoFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => onPickPhoto(e.target.files?.[0] || null)}
                    />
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
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        if (!photoUrlInput.trim()) return;
                        onPickPhotoUrl(photoUrlInput.trim());
                        setPhotoUrlInput("");
                      }}
                    >
                      Use URL
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <AdditionalPhotosField urls={extraPhotoUrls} onChange={setExtraPhotoUrls} />

            {/* Video Upload */}
            <div className="space-y-2">
              <Label>Video (Optional)</Label>
              {videoPreview ? (
                <div className="relative aspect-[3/4] max-w-[200px] rounded-xl overflow-hidden border border-border bg-black flex items-center justify-center">
                  <video src={videoPreview} controls muted className="w-full h-full object-contain" />
                  <Button
                    size="icon"
                    variant="destructive"
                    className="absolute top-2 right-2 h-7 w-7"
                    onClick={() => onPickVideo(null)}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2 flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => videoFileRef.current?.click()}
                    disabled={isProcessingVideo}
                    className="flex-1 min-w-[140px]"
                  >
                    {isProcessingVideo ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Compressing video…</>
                    ) : (
                      <><Video className="w-4 h-4 mr-2" /> Record Video / Choose Video</>
                    )}
                  </Button>
                  <input
                    ref={videoFileRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(e) => onPickVideo(e.target.files?.[0] || null)}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="col-span-1 sm:col-span-2">
                <Label>Name</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={itemType === "card" || isSlab ? "Charizard ex" : itemType === "sealed_product" ? "Obsidian Flames Booster Box" : "Sleeves, Playmat, Binder..."}
                />
              </div>
              <div>
                <Label>Set</Label>
                <ComboSelect value={cardSet} onChange={setCardSet} options={knownCardSets} placeholder="Obsidian Flames, Base Set..." />
              </div>
              {(itemType === "card" || isSlab) && (
                <>
                  <div>
                    <Label>Card #</Label>
                    <Input value={cardNumber} onChange={(e) => setCardNumber(e.target.value)} placeholder="4/102" />
                  </div>
                  <div>
                    <Label>Rarity</Label>
                    <Input value={rarity} onChange={(e) => setRarity(e.target.value)} placeholder="Rare Holo" />
                  </div>
                </>
              )}
              <div>
                <Label>Category</Label>
                <ComboSelect value={category} onChange={setCategory} options={knownCategories} placeholder="Booster Box, ETB, Tin..." />
              </div>
              <div>
                <Label>Language</Label>
                <ComboSelect value={language} onChange={setLanguage} options={knownLanguages} placeholder="English" />
              </div>
              <div>
                <Label>Price ({CURRENCY})</Label>
                <Input type="number" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="500" />
              </div>
              <div>
                <Label>Sale Price ({CURRENCY})</Label>
                <Input type="number" inputMode="decimal" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} placeholder="Optional" />
              </div>
              <div>
                <Label>Quantity in Stock</Label>
                <Input type="number" inputMode="numeric" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="1" />
              </div>
              <div>
                <Label htmlFor="condition">Condition</Label>
                <Select value={condition} onValueChange={setCondition}>
                  <SelectTrigger id="condition">
                    <SelectValue placeholder="Select condition" />
                  </SelectTrigger>
                  <SelectContent>
                    {CARD_CONDITIONS.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-1 sm:col-span-2 flex items-center justify-between rounded-lg border border-border p-3 bg-background/40">
                <div className="min-w-0 pr-3">
                  <Label className="text-sm">Pre-Order</Label>
                  <p className="text-xs text-muted-foreground">
                    Ships in {PREORDER_SHIPPING_TEXT} instead of being in-hand.
                  </p>
                </div>
                <Switch checked={isPreorder} onCheckedChange={setIsPreorder} />
              </div>
              <div className="col-span-1 sm:col-span-2 flex items-center justify-between rounded-lg border border-border p-3 bg-background/40">
                <div className="min-w-0 pr-3">
                  <Label className="text-sm">Vintage</Label>
                  <p className="text-xs text-muted-foreground">
                    Flag this as an older/especially collectible print.
                  </p>
                </div>
                <Switch checked={isVintage} onCheckedChange={setIsVintage} />
              </div>
              <div>
                <Label>Visual Tier</Label>
                <Select value={visualTier} onValueChange={setVisualTier}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {VISUAL_TIERS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-1">Gold/Holo add an animated shimmer ring to the listing tile.</p>
              </div>
              <div>
                <Label>Shipping Size (Delhivery)</Label>
                <Select value={shippingTier} onValueChange={setShippingTier}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SHIPPING_TIERS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={25000}
                  value={weightGrams}
                  onChange={(e) => setWeightGrams(e.target.value)}
                  placeholder="Optional weight override (grams)"
                  className="mt-2"
                />
              </div>
              {isSlab && (
                <>
                  <div className="col-span-1 sm:col-span-2 rounded-lg border border-border p-3 bg-background/40 text-xs text-muted-foreground">
                    Slabs show up on the dedicated <span className="font-semibold text-foreground">/slabs</span> page instead of the main storefront grid.
                  </div>
                  <div>
                    <Label>Grading Company</Label>
                    <Select value={gradingCompany} onValueChange={setGradingCompany}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {GRADING_COMPANIES.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Grade</Label>
                    <Input value={grade} onChange={(e) => setGrade(e.target.value)} placeholder="10, 9.5, 10 Pristine..." />
                  </div>
                  <div>
                    <Label>Cert Number</Label>
                    <Input value={certNumber} onChange={(e) => setCertNumber(e.target.value)} placeholder="12345678" />
                  </div>
                  <div>
                    <Label>Population Count</Label>
                    <Input type="number" inputMode="numeric" min={0} value={populationCount} onChange={(e) => setPopulationCount(e.target.value)} placeholder="8" />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <Label>Population Note</Label>
                    <Input value={populationNote} onChange={(e) => setPopulationNote(e.target.value)} placeholder="as of Jul 2026, 2 higher..." />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <Label>Slab Description</Label>
                    <Textarea
                      value={slabDescription}
                      onChange={(e) => setSlabDescription(e.target.value)}
                      placeholder="What makes this specific copy exciting — centering, surface, why this grade/pop matters..."
                      rows={3}
                    />
                  </div>
                </>
              )}
            </div>

            <Button
              onClick={publish}
              disabled={publishing || isProcessingVideo}
              className="w-full h-12 gradient-gold text-primary-foreground font-bold text-base"
            >
              {publishing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Upload className="w-4 h-4 mr-2" />}
              Publish to Live Sale
            </Button>
          </CardContent>
        </Card>

        {/* Inventory */}
        <Card className="gradient-card-bg border-border">
          <CardHeader>
            <CardTitle className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span>
                Inventory ({visibleCards.length}
                {(listingSearch.trim() || statusFilter !== "all" || itemTypeFilter !== "all") && visibleCards.length !== cards.length ? ` of ${cards.length}` : ""})
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    value={listingSearch}
                    onChange={(e) => setListingSearch(e.target.value)}
                    placeholder="Search inventory…"
                    className="h-9 w-[160px] sm:w-[190px] pl-8 pr-7"
                  />
                  {listingSearch && (
                    <button
                      onClick={() => setListingSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {soldOutCards.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleDeleteSoldOut}
                    title="Permanently delete every listing with no stock left and no pending claims."
                  >
                    <Trash2 className="w-4 h-4 mr-1.5 text-destructive" />
                    Delete {soldOutCards.length} sold-out
                  </Button>
                )}
                {preorderCount > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleMarkAllPreordersReady}
                    title="Flip every pre-order listing to ready stock. Stock counts still need to be entered per item."
                  >
                    <PackageCheck className="w-4 h-4 mr-1.5 text-primary" />
                    Mark {preorderCount} pre-order{preorderCount === 1 ? "" : "s"} ready
                  </Button>
                )}
                {/* Status Filter */}
                <Select value={statusFilter} onValueChange={(value: StatusFilter) => setStatusFilter(value)}>
                  <SelectTrigger className="w-[140px] h-9">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="in_stock">In Stock</SelectItem>
                    <SelectItem value="coming_soon">Coming Soon</SelectItem>
                    <SelectItem value="sold_out">Sold Out</SelectItem>
                    <SelectItem value="pending_claims">Pending Claims</SelectItem>
                  </SelectContent>
                </Select>
                {/* Item Type Filter */}
                <Select value={itemTypeFilter} onValueChange={(value: ItemTypeFilter) => setItemTypeFilter(value)}>
                  <SelectTrigger className="w-[130px] h-9">
                    <SelectValue placeholder="Type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types</SelectItem>
                    <SelectItem value="card">Singles</SelectItem>
                    <SelectItem value="slab">Slabs</SelectItem>
                    <SelectItem value="sealed_product">Sealed</SelectItem>
                    <SelectItem value="accessory">Accessories</SelectItem>
                  </SelectContent>
                </Select>
                {/* Price Filter */}
                <div className="flex items-center gap-1">
                  <Filter className="w-4 h-4 text-muted-foreground shrink-0" />
                  <Select value={priceFilter} onValueChange={(value: PriceFilter) => setPriceFilter(value)}>
                    <SelectTrigger className="w-[130px] h-9">
                      <SelectValue placeholder="Filter by Price" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Prices</SelectItem>
                      <SelectItem value="under-100">Under {CURRENCY}100</SelectItem>
                      <SelectItem value="100-500">{CURRENCY}100 - {CURRENCY}500</SelectItem>
                      <SelectItem value="500-1000">{CURRENCY}500 - {CURRENCY}1000</SelectItem>
                      <SelectItem value="1000-plus">{CURRENCY}1000+</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {/* Sort Order */}
                <div className="flex items-center gap-1">
                  {sortOrder === "price-asc" ? (
                    <ArrowUpWideNarrow className="w-4 h-4 text-muted-foreground shrink-0" />
                  ) : sortOrder === "price-desc" ? (
                    <ArrowDownWideNarrow className="w-4 h-4 text-muted-foreground shrink-0" />
                  ) : null}
                  <Select value={sortOrder} onValueChange={(value: SortOrder) => setSortOrder(value)}>
                    <SelectTrigger className="w-[140px] h-9">
                      <SelectValue placeholder="Sort by" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="newest">Newest First</SelectItem>
                      <SelectItem value="price-asc">Price: Low to High</SelectItem>
                      <SelectItem value="price-desc">Price: High to Low</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-[70vh] overflow-y-auto">
              {cards.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-8">No listings yet.</p>
              )}
              {cards.length > 0 && visibleCards.length === 0 && (
                <div className="text-center py-8 space-y-2">
                  <p className="text-sm text-muted-foreground">No inventory items match the current filters.</p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setListingSearch("");
                      setStatusFilter("all");
                      setItemTypeFilter("all");
                      setPriceFilter("all");
                    }}
                  >
                    Reset filters
                  </Button>
                </div>
              )}
              {visibleCards.map((c) => {
                const cardClaims = claimsForCard(c.id);
                const waitingCount = interestCountsByCard[c.id] ?? 0;
                const isAdjusting = adjustingStockId === c.id;
                return (
                  <div key={c.id} className="rounded-lg border border-border bg-background/40 overflow-hidden">
                    {/* flex-wrap so the action buttons drop to their own row on
                        narrow screens instead of squeezing the name/details
                        column down to a couple of truncated characters. */}
                    <div className="flex flex-wrap items-center gap-3 p-2">
                      {(c.photo_url || c.video_url) && (
                        <div className="w-12 h-16 flex-shrink-0 rounded overflow-hidden bg-muted flex items-center justify-center">
                          {c.video_url ? (
                            <video src={c.video_url} className="w-full h-full object-cover" muted playsInline />
                          ) : (
                            <img src={c.photo_url!} alt={c.name} className="w-full h-full object-cover" />
                          )}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold leading-snug break-words">{c.name}</span>
                          {c.item_type !== "card" && c.item_type !== "slab" && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                              {ITEM_TYPES.find((t) => t.value === c.item_type)?.label ?? c.item_type}
                            </span>
                          )}
                          {isComingSoon(c) && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950">
                              Coming Soon
                            </span>
                          )}
                          {c.is_preorder && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                              Pre-Order
                            </span>
                          )}
                          {c.is_vintage && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-900 text-amber-100">
                              Vintage
                            </span>
                          )}
                          {c.item_type === "slab" && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full gradient-gold text-primary-foreground">
                              {[c.grading_company, c.grade].filter(Boolean).join(" ") || "Slab"}
                            </span>
                          )}
                          {c.item_type !== "slab" && c.visual_tier !== "standard" && (
                            <span className={cn(
                              "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                              c.visual_tier === "top_grade" ? "gradient-gold text-primary-foreground" : "slab-ring-holo text-white"
                            )}>
                              {VISUAL_TIERS.find((t) => t.value === c.visual_tier)?.label}
                            </span>
                          )}
                          {c.language && c.language !== "English" && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                              {c.language}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {c.card_set || "—"} • {CURRENCY}{Number(c.price).toFixed(0)} • {c.condition || "N/A"}
                          {c.category ? ` • ${c.category}` : ""}
                          {c.item_type === "slab" && c.population_count != null ? ` • Pop ${c.population_count}` : ""}
                        </p>
                        {(c.card_number || c.rarity) && (
                          <p className="text-xs text-muted-foreground">
                            {c.card_number ? `#${c.card_number}` : "—"} {c.rarity ? `• ${c.rarity}` : ""}
                          </p>
                        )}
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="text-xs font-semibold flex items-center">
                            <PackageCheck className="inline-block w-3 h-3 mr-1 text-primary" />
                            {c.quantity_available} / {c.quantity_total} in stock
                          </span>
                          <div className="inline-flex items-center rounded-md border border-border bg-background/60 overflow-hidden">
                            <button
                              type="button"
                              disabled={isAdjusting || c.quantity_available <= 0}
                              onClick={() => handleAdjustStock(c, -1)}
                              aria-label={`Decrease stock for ${c.name}`}
                              className="h-5 w-5 flex items-center justify-center hover:bg-muted disabled:opacity-40 transition-colors"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={isAdjusting}
                              onClick={() => handleAdjustStock(c, 1)}
                              aria-label={`Increase stock for ${c.name}`}
                              className="h-5 w-5 flex items-center justify-center border-l border-border hover:bg-muted disabled:opacity-40 transition-colors"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 w-full justify-end sm:w-auto flex-wrap">
                        {isComingSoon(c) && waitingCount > 0 && (
                          <button
                            type="button"
                            onClick={() => handleOpenOptIns(c)}
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/40 hover:bg-amber-500/25 transition-colors"
                            title="View email subscribers waiting for this item"
                          >
                            <Mail className="w-3 h-3" />
                            {waitingCount} emails
                          </button>
                        )}
                        {isComingSoon(c) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleFlipStatus(c, "in_stock")}
                            className="h-8 text-xs font-bold border-success/50 text-success hover:bg-success/15 hover:text-success"
                            title="Flip status from coming_soon to in_stock"
                          >
                            Go Live
                          </Button>
                        )}
                        <Button size="icon" variant="ghost" onClick={() => duplicateListing(c)} title="Duplicate as a new listing">
                          <Copy className="w-4 h-4 text-muted-foreground" />
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => handleEditClick(c)} title="Edit">
                          <Edit className="w-4 h-4 text-muted-foreground" />
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => remove(c)} title="Delete">
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                    {cardClaims.length > 0 && (
                      <div className="border-t border-border bg-muted/20 p-2 space-y-1">
                        {cardClaims.map((claim) => (
                          <div key={claim.id} className="flex items-center justify-between gap-2 text-xs px-1">
                            <div className="min-w-0">
                              <span className="font-semibold">{claim.buyer_name}</span>{" "}
                              <span className="text-muted-foreground">
                                claimed {claim.quantity} unit{claim.quantity === 1 ? "" : "s"} — {CURRENCY}
                                {(Number(claim.quantity) * Number(claim.unit_price)).toFixed(0)}
                              </span>
                              {claim.status === "checked_out" ? (
                                <span className="ml-1 text-success font-semibold">✓ Sold</span>
                              ) : (
                                <span className="ml-1 text-primary font-semibold">Pending checkout</span>
                              )}
                            </div>
                            <div className="flex gap-1 flex-shrink-0">
                              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => handleReleaseClaim(claim.id)} title="Release back to stock">
                                <Lock className="w-3.5 h-3.5 text-primary" />
                              </Button>
                              {claim.status === "claimed" && (
                                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => handleMarkClaimSold(claim)} title="Mark as sold">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
          </TabsContent>

          <TabsContent value="sales">
            <SalesHistory />
          </TabsContent>

          <TabsContent value="stats">
            <AnalyticsDashboard />
          </TabsContent>
        </Tabs>
      </main>

      {editingCard && (
        <EditCardDialog
          card={editingCard}
          open={isEditDialogOpen}
          onOpenChange={setIsEditDialogOpen}
          onSave={fetchCards}
          onWentLive={handleCardWentLiveFromEdit}
        />
      )}

      {notifyTarget && (
        <NotifyOptInsDialog
          open={Boolean(notifyTarget)}
          onOpenChange={(open) => {
            if (!open) setNotifyTarget(null);
          }}
          cardId={notifyTarget.card.id}
          cardName={notifyTarget.card.name}
          mode={notifyTarget.card.is_preorder ? "pre_order" : "live"}
          initialRecipients={notifyTarget.recipients}
        />
      )}

      <CardScanner open={scannerOpen} onOpenChange={setScannerOpen} onIdentified={handleScanned} />
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </div>
  );
};

export default Admin;

function PrizeEditor() {
  const [text, setText] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [savedText, setSavedText] = useState("");
  const [savedImageUrl, setSavedImageUrl] = useState<string | null>(null);
  const [photoUrlInput, setPhotoUrlInput] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [togglingEnabled, setTogglingEnabled] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("prize_rank_1_text, prize_rank_1_image_url, monthly_leaderboard_enabled")
        .eq("id", 1)
        .maybeSingle();
      if (!mounted) return;
      if (error) {
        console.error("Error loading leaderboard settings:", error);
        toast.error(error.message || "Failed to load leaderboard settings.");
      } else if (data) {
        const loadedText = data.prize_rank_1_text ?? "";
        const loadedImage = data.prize_rank_1_image_url ?? null;
        setText(loadedText);
        setImageUrl(loadedImage);
        setSavedText(loadedText);
        setSavedImageUrl(loadedImage);
        setEnabled(data.monthly_leaderboard_enabled ?? true);
      }
      setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const isDirty = text.trim() !== savedText.trim() || imageUrl !== savedImageUrl;

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    let prepared: File;
    try {
      prepared = await prepareImageForUpload(file);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Image processing failed");
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    const ext = prepared.name.split(".").pop() || "jpg";
    const path = `prize-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { error: upErr } = await supabase.storage.from("prize-images").upload(path, prepared, {
      cacheControl: "31536000",
      upsert: false,
    });
    if (upErr) {
      console.error("Prize image upload error:", upErr);
      toast.error(upErr.message || "Image upload failed");
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    const { data } = supabase.storage.from("prize-images").getPublicUrl(path);
    setImageUrl(data.publicUrl);
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    toast.success("Image uploaded. Click Save Prize to publish.");
  };

  const applyPhotoUrl = () => {
    const trimmed = photoUrlInput.trim();
    if (!trimmed) return;
    setImageUrl(trimmed);
    setPhotoUrlInput("");
  };

  const save = async () => {
    if (loading) return;
    setSaving(true);
    const nextText = text.trim();
    const { error } = await supabase
      .from("app_settings")
      .upsert({ id: 1, prize_rank_1_text: nextText, prize_rank_1_image_url: imageUrl }, { onConflict: "id" });
    setSaving(false);
    if (error) {
      console.error("Error saving prize:", error);
      toast.error(error.message || "Failed to save prize");
    } else {
      setText(nextText);
      setSavedText(nextText);
      setSavedImageUrl(imageUrl);
      toast.success("Monthly prize saved!");
    }
  };

  const toggleEnabled = async (next: boolean) => {
    if (loading) return;
    setTogglingEnabled(true);
    const { error } = await supabase
      .from("app_settings")
      .upsert({ id: 1, monthly_leaderboard_enabled: next }, { onConflict: "id" });
    setTogglingEnabled(false);
    if (error) {
      console.error("Error updating leaderboard visibility:", error);
      toast.error(error.message || "Failed to update visibility");
    } else {
      setEnabled(next);
      toast.success(next ? "Monthly leaderboard is now visible" : "Monthly leaderboard hidden");
    }
  };

  return (
    <Card className="gradient-card-bg border-border lg:col-span-2">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-primary" /> Monthly Leaderboard Prize
        </CardTitle>
        <Button size="sm" variant="outline" asChild>
          <a href="/leaderboard?view=monthly" target="_blank" rel="noopener noreferrer">
            View Board <ExternalLink className="w-3.5 h-3.5 ml-1.5" />
          </a>
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between rounded-lg border border-border p-3 bg-background/40">
          <div className="min-w-0 pr-3">
            <Label className="text-sm">Show monthly leaderboard publicly</Label>
            <p className="text-xs text-muted-foreground">
              When off, the monthly tab and prize are hidden on /leaderboard. Per-sale leaderboards stay visible.
            </p>
          </div>
          <Switch checked={enabled} onCheckedChange={toggleEnabled} disabled={loading || togglingEnabled} />
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading leaderboard settings…
          </div>
        ) : (
          <>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Prize Description</Label>
                <Textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="e.g. Surprise booster box + a graded chase pull for the top spending trainer of the month!"
                  rows={5}
                  maxLength={500}
                />
                <p className="text-xs text-muted-foreground">Shown publicly on /leaderboard. All completed sales this month count toward monthly XP.</p>
              </div>
              <div className="space-y-2">
                <Label>Prize Image</Label>
                {imageUrl ? (
                  <div className="relative aspect-video w-full rounded-lg overflow-hidden border border-border bg-white/95">
                    <img src={imageUrl} alt="Prize" className="w-full h-full object-contain p-1" />
                    <Button
                      type="button"
                      size="icon"
                      variant="destructive"
                      aria-label="Remove prize image"
                      className="absolute top-2 right-2 h-7 w-7"
                      onClick={() => setImageUrl(null)}
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading}
                    className="w-full"
                  >
                    {uploading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Gift className="w-4 h-4 mr-2" />}
                    {uploading ? "Uploading…" : "Upload prize image"}
                  </Button>
                )}
                <div className="flex gap-2">
                  <Input
                    value={photoUrlInput}
                    onChange={(e) => setPhotoUrlInput(e.target.value)}
                    placeholder="…or paste an image URL"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && photoUrlInput.trim()) {
                        e.preventDefault();
                        applyPhotoUrl();
                      }
                    }}
                  />
                  <Button type="button" variant="secondary" onClick={applyPhotoUrl}>
                    Use URL
                  </Button>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleUpload(e.target.files?.[0] || null)}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={save} disabled={saving || uploading || !isDirty} className="gradient-gold text-primary-foreground font-bold">
                {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                Save Prize
              </Button>
              {isDirty && (
                <span className="text-xs font-semibold text-amber-400">Unsaved changes</span>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
