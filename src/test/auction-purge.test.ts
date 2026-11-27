import { describe, expect, it } from "vitest";
import { selectPurgeableAuctions, AUCTION_RESULT_RETENTION_MS } from "@/lib/auction";

const NOW = Date.parse("2026-11-27T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  status: "ended",
  start_time: new Date(NOW - 20 * DAY).toISOString(),
  end_time: new Date(NOW - 10 * DAY).toISOString(),
  bid_count: 3,
  winner_name: "Amey" as string | null,
  ...over,
});

describe("selectPurgeableAuctions", () => {
  it("keeps recent results and drops ones past the retention window", () => {
    const recent = item("recent", { end_time: new Date(NOW - 2 * DAY).toISOString() });
    const old = item("old");
    const { stale } = selectPurgeableAuctions([recent, old], new Set(["old"]), NOW);
    expect(stale.map((i) => i.id)).toEqual(["old"]);
  });

  it("holds back an old win that was never recorded as a sale", () => {
    const unrecorded = item("unrecorded");
    const { stale, heldBack } = selectPurgeableAuctions([unrecorded], new Set(), NOW);
    expect(stale).toEqual([]);
    expect(heldBack).toBe(1);
  });

  it("never touches live or upcoming auctions", () => {
    const live = item("live", { status: "live", end_time: new Date(NOW + DAY).toISOString() });
    const upcoming = item("upcoming", { status: "scheduled", start_time: new Date(NOW + DAY).toISOString(), end_time: new Date(NOW + 2 * DAY).toISOString(), winner_name: null, bid_count: 0 });
    expect(selectPurgeableAuctions([live, upcoming], new Set(), NOW).stale).toEqual([]);
  });

  it("removes old unsold and cancelled auctions", () => {
    const unsold = item("unsold", { winner_name: null, bid_count: 0 });
    const cancelled = item("cancelled", { status: "cancelled", winner_name: null });
    const { stale } = selectPurgeableAuctions([unsold, cancelled], new Set(), NOW);
    expect(stale.map((i) => i.id).sort()).toEqual(["cancelled", "unsold"]);
  });

  it("uses a boundary of exactly the retention window", () => {
    const edge = item("edge", { end_time: new Date(NOW - AUCTION_RESULT_RETENTION_MS).toISOString(), winner_name: null });
    const justOver = item("over", { end_time: new Date(NOW - AUCTION_RESULT_RETENTION_MS - 1000).toISOString(), winner_name: null });
    const { stale } = selectPurgeableAuctions([edge, justOver], new Set(), NOW);
    expect(stale.map((i) => i.id)).toEqual(["over"]);
  });
});
