"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Archive, Filter, Plus, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { CANONICAL_COLORS } from "@/lib/domain/colors";
import {
  CATEGORY_LABELS,
  FORMALITIES,
  FORMALITY_LABELS,
  GARMENT_CATEGORIES,
  SEASON_LABELS,
  SEASONS,
  STATUS_COLORS,
  type ProcessingStatus,
} from "@/lib/domain/constants";
import type { GarmentDTO } from "@/lib/domain/schemas";
import { CaptureModal } from "@/components/upload/CaptureModal";
import { GARMENTS_UPDATED_EVENT } from "@/components/shell/AppShell";

interface ClosetResponse {
  items: GarmentDTO[];
  totalCount: number;
  activeJobsCount: number;
  countsByCategory: Record<string, number>;
}

function ClosetInner() {
  const searchParams = useSearchParams();
  const initialQ = searchParams.get("q") ?? "";

  const [items, setItems] = useState<GarmentDTO[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [activeJobsCount, setActiveJobsCount] = useState(0);
  const [countsByCategory, setCountsByCategory] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState(initialQ);
  const [category, setCategory] = useState("ALL");
  const [selectedSeasons, setSelectedSeasons] = useState<string[]>([]);
  const [formality, setFormality] = useState("ALL");
  const [color, setColor] = useState("ALL");
  const [assetTier, setAssetTier] = useState("ALL");
  const [archived, setArchived] = useState("false");
  const [sort, setSort] = useState("newest");

  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);

  const [prevSearchParamQ, setPrevSearchParamQ] = useState(initialQ);
  if (initialQ !== prevSearchParamQ) {
    setPrevSearchParamQ(initialQ);
    setQ(initialQ);
  }

  const fetchGarments = useCallback(
    async (silent = false) => {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (category !== "ALL") params.set("category", category);
      if (selectedSeasons.length > 0) params.set("season", selectedSeasons.join(","));
      if (formality !== "ALL") params.set("formality", formality);
      if (color !== "ALL") params.set("color", color);
      if (assetTier !== "ALL") params.set("assetTier", assetTier);
      params.set("archived", archived);
      params.set("sort", sort);

      try {
        const res = await fetch(`/api/garments?${params.toString()}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as ClosetResponse;
        setItems(data.items);
        setTotalCount(data.totalCount);
        setActiveJobsCount(data.activeJobsCount);
        setCountsByCategory(data.countsByCategory ?? {});
      } catch {
        // Ignore transient network errors during background polling
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [q, category, selectedSeasons, formality, color, assetTier, archived, sort]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchGarments(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchGarments]);

  useEffect(() => {
    const handler = () => void fetchGarments(true);
    window.addEventListener(GARMENTS_UPDATED_EVENT, handler);
    return () => window.removeEventListener(GARMENTS_UPDATED_EVENT, handler);
  }, [fetchGarments]);

  useEffect(() => {
    if (activeJobsCount <= 0) return;
    const timer = setInterval(() => {
      void fetchGarments(true);
    }, 2500);
    return () => clearInterval(timer);
  }, [activeJobsCount, fetchGarments]);

  const clearFilters = () => {
    setQ("");
    setCategory("ALL");
    setSelectedSeasons([]);
    setFormality("ALL");
    setColor("ALL");
    setAssetTier("ALL");
    setArchived("false");
    setSort("newest");
  };

  const hasFilters =
    q.trim() !== "" ||
    category !== "ALL" ||
    selectedSeasons.length > 0 ||
    formality !== "ALL" ||
    color !== "ALL" ||
    assetTier !== "ALL" ||
    archived !== "false";

  const paddedCount = String(totalCount).padStart(3, "0");

  const FilterControls = (
    <div className="space-y-5">
      <div>
        <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1.5">
          SEARCH
        </label>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#525252]" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="NAME, TAG, BRAND..."
            className="brutal-input w-full h-10 pl-8 pr-2 font-mono text-xs uppercase placeholder:text-[#525252]"
          />
        </div>
      </div>

      {/* Category */}
      <div>
        <p className="font-mono text-[10px] font-bold uppercase text-[#525252] mb-1.5">CATEGORY</p>
        <div className="border-t-2 border-l-2 border-[#0A0A0A]">
          <button
            type="button"
            onClick={() => setCategory("ALL")}
            className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-bold uppercase border-r-2 border-b-2 border-[#0A0A0A] ${
              category === "ALL" ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white hover:bg-[#EAEAE3]"
            }`}
          >
            <span>ALL</span>
            <span className="font-mono text-[10px]">
              [{String(countsByCategory.ALL ?? 0).padStart(2, "0")}]
            </span>
          </button>
          {GARMENT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-bold uppercase border-r-2 border-b-2 border-[#0A0A0A] ${
                category === cat ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white hover:bg-[#EAEAE3]"
              }`}
            >
              <span>{CATEGORY_LABELS[cat]}</span>
              <span className="font-mono text-[10px]">
                [{String(countsByCategory[cat] ?? 0).padStart(2, "0")}]
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Asset Tier */}
      <div>
        <p className="font-mono text-[10px] font-bold uppercase text-[#525252] mb-1.5">ASSET TIER</p>
        <div className="grid grid-cols-3 gap-1">
          {[
            { id: "ALL", label: "ALL" },
            { id: "FREE_CUTOUT", label: "CUTOUT" },
            { id: "AI_STUDIO", label: "STUDIO" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAssetTier(opt.id)}
              className={`h-9 border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase ${
                assetTier === opt.id ? "bg-[#FF3B00] text-[#0A0A0A]" : "bg-white hover:bg-[#EAEAE3]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Multi-Select Seasons */}
      <div>
        <p className="font-mono text-[10px] font-bold uppercase text-[#525252] mb-1.5">SEASONS</p>
        <div className="grid grid-cols-4 gap-1">
          {SEASONS.map((s) => {
            const active = selectedSeasons.includes(s);
            return (
              <button
                key={s}
                type="button"
                onClick={() =>
                  setSelectedSeasons(
                    active ? selectedSeasons.filter((x) => x !== s) : [...selectedSeasons, s]
                  )
                }
                className={`h-9 border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase ${
                  active ? "bg-[#FF3B00] text-[#0A0A0A]" : "bg-white hover:bg-[#EAEAE3]"
                }`}
              >
                {SEASON_LABELS[s]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Formality */}
      <div>
        <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1.5">
          FORMALITY
        </label>
        <select
          value={formality}
          onChange={(e) => setFormality(e.target.value)}
          className="brutal-input w-full h-10 px-2 font-mono text-xs font-bold uppercase"
        >
          <option value="ALL">ALL FORMALITIES</option>
          {FORMALITIES.map((f) => (
            <option key={f} value={f}>
              {FORMALITY_LABELS[f]}
            </option>
          ))}
        </select>
      </div>

      {/* Canonical 17-Color Swatches */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <p className="font-mono text-[10px] font-bold uppercase text-[#525252]">COLOR</p>
          {color !== "ALL" && (
            <button
              type="button"
              onClick={() => setColor("ALL")}
              className="font-mono text-[10px] uppercase underline"
            >
              {color} ×
            </button>
          )}
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {CANONICAL_COLORS.map((c) => {
            const active = color.toUpperCase() === c.name;
            return (
              <button
                key={c.name}
                type="button"
                title={c.label}
                aria-label={c.label}
                onClick={() => setColor(active ? "ALL" : c.name)}
                className={`w-full aspect-square border-2 transition-transform ${
                  active
                    ? "border-[#FF3B00] scale-110 shadow-[2px_2px_0px_#0A0A0A]"
                    : "border-[#0A0A0A]"
                }`}
                style={{
                  background:
                    c.name === "MULTICOLOR"
                      ? "linear-gradient(135deg,#FF3B00 0%,#FFD600 35%,#00C853 70%,#2F66A9 100%)"
                      : c.hex,
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Sort & Archive */}
      <div className="space-y-2 pt-2 border-t-2 border-[#0A0A0A]/20">
        <label className="block font-mono text-[10px] font-bold uppercase text-[#525252]">
          SORT BY
        </label>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="brutal-input w-full h-10 px-2 font-mono text-xs font-bold uppercase"
        >
          <option value="newest">NEWEST FIRST</option>
          <option value="category">CATEGORY</option>
          <option value="color">COLOR</option>
          <option value="brand">BRAND</option>
          <option value="name">NAME (A–Z)</option>
        </select>

        <button
          type="button"
          onClick={() => setArchived(archived === "true" ? "false" : "true")}
          className={`w-full h-10 px-2.5 border-2 border-[#0A0A0A] flex items-center justify-between font-mono text-xs font-bold uppercase ${
            archived === "true" ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white hover:bg-[#EAEAE3]"
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Archive className="w-3.5 h-3.5" />
            VIEW ARCHIVED
          </span>
          <span>{archived === "true" ? "ON" : "OFF"}</span>
        </button>

        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="w-full h-9 border-2 border-[#0A0A0A] bg-[#EAEAE3] hover:bg-[#FF3B00] font-mono text-[11px] font-bold uppercase"
          >
            [CLEAR FILTERS]
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] w-full max-w-full overflow-x-hidden">
      {/* Desktop Persistent Left Filter Rail (260px) */}
      <aside className="hidden lg:block w-[260px] shrink-0 border-r-2 border-[#0A0A0A] bg-[#F3F3EE] p-4 sticky top-16 h-[calc(100dvh-4rem)] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 mb-4 border-b-2 border-[#0A0A0A]">
          <span className="font-mono text-xs font-bold uppercase">FILTERS</span>
          <span className="font-mono text-xs font-bold text-[#525252]">[{paddedCount} ITEMS]</span>
        </div>
        {FilterControls}
      </aside>

      {/* Main Grid Region */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="border-b-2 border-[#0A0A0A] bg-white px-3 lg:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h1 className="text-sm lg:text-base font-bold uppercase tracking-tight">
              {archived === "true" ? "ARCHIVE" : "CLOSET"}
            </h1>
            <span className="font-mono text-xs text-[#525252]">[{paddedCount} ITEMS]</span>
            {activeJobsCount > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 border-2 border-[#0A0A0A] bg-[#FFD600] font-mono text-[10px] font-bold uppercase">
                <span className="w-2 h-2 bg-[#0A0A0A] animate-status-pulse" />
                TAGGING [{activeJobsCount}]
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchGarments(false)}
              title="Refresh"
              className="min-h-[36px] px-2.5 border-2 border-[#0A0A0A] bg-white hover:bg-[#EAEAE3] flex items-center gap-1 font-mono text-[10px] font-bold uppercase"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">SYNC</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileFilterOpen(true)}
              className="lg:hidden min-h-[36px] px-2.5 border-2 border-[#0A0A0A] bg-white flex items-center gap-1 font-mono text-[10px] font-bold uppercase"
            >
              <Filter className="w-3.5 h-3.5" />
              <span>FILTER{hasFilters ? " *" : ""}</span>
            </button>
          </div>
        </div>

        {/* Mobile Horizontally Scrollable Category Chips */}
        <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 py-2 border-b-2 border-[#0A0A0A] bg-[#F3F3EE]">
          <button
            type="button"
            onClick={() => setCategory("ALL")}
            className={`shrink-0 min-h-[36px] px-3 border-2 border-[#0A0A0A] font-mono text-[11px] font-bold uppercase ${
              category === "ALL" ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white"
            }`}
          >
            ALL [{countsByCategory.ALL ?? 0}]
          </button>
          {GARMENT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`shrink-0 min-h-[36px] px-3 border-2 border-[#0A0A0A] font-mono text-[11px] font-bold uppercase ${
                category === cat ? "bg-[#FF3B00] text-[#0A0A0A]" : "bg-white"
              }`}
            >
              {CATEGORY_LABELS[cat]} [{countsByCategory[cat] ?? 0}]
            </button>
          ))}
        </div>

        {/* Exposed-Line Garment Grid */}
        {loading && items.length === 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 border-b-2 border-[#0A0A0A]">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={idx}
                className="border-r-2 border-b-2 border-[#0A0A0A] bg-white p-2.5 space-y-2"
              >
                <div className="aspect-square bg-[#EAEAE3] border border-[#0A0A0A]/20 animate-pulse" />
                <div className="h-3 w-3/4 bg-[#EAEAE3] animate-pulse" />
                <div className="h-2.5 w-1/2 bg-[#EAEAE3] animate-pulse" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
            <div className="brutal-card max-w-md w-full p-7 bg-white space-y-4">
              <p className="font-mono text-xs text-[#525252] uppercase">[000 ITEMS MATCHED]</p>
              <h2 className="text-xl font-bold uppercase tracking-tight">
                {hasFilters ? "NO GARMENTS FOUND" : "YOUR CLOSET IS EMPTY"}
              </h2>
              <p className="font-mono text-xs text-[#525252]">
                {hasFilters
                  ? "Adjust or clear your active filters to see more garments."
                  : "Snap clothes on your phone or bulk-import up to 20 photos for unlimited free in-browser cutouts."}
              </p>
              <div className="flex flex-wrap gap-2 justify-center pt-2">
                {hasFilters ? (
                  <button type="button" onClick={clearFilters} className="brutal-btn h-11 px-4 text-xs">
                    [CLEAR FILTERS]
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCaptureOpen(true)}
                    className="brutal-btn-accent h-11 px-5 flex items-center gap-1.5 text-xs"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    <span>[+ ADD FIRST GARMENT]</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {items.map((g, idx) => {
              const status =
                STATUS_COLORS[g.processingStatus as ProcessingStatus] ?? STATUS_COLORS.READY;
              const isProcessing =
                g.processingStatus === "QUEUED" ||
                g.processingStatus === "TAGGING" ||
                g.processingStatus === "REMAKING";
              const isStudioUpgraded =
                g.assetTier === "AI_STUDIO_PUTER" || g.assetTier === "AI_STUDIO_CREDITS";

              return (
                <Link
                  key={g.id}
                  href={`/garments/${g.id}`}
                  className="group flex flex-col border-r-2 border-b-2 border-[#0A0A0A] bg-white hover:bg-[#FFFBF7] transition-colors min-w-0"
                >
                  {/* Fixed aspect-square Studio Garment Tile */}
                  <div className="relative aspect-square bg-[#EAEAE3] border-b-2 border-[#0A0A0A] overflow-hidden p-2">
                    <img
                      src={g.activeImageUrl}
                      alt={g.name}
                      loading="lazy"
                      className={`w-full h-full object-contain transition-transform duration-150 group-hover:scale-[1.03] ${
                        isProcessing ? "opacity-65" : "opacity-100"
                      }`}
                    />

                    <span className="absolute top-1.5 left-1.5 font-mono text-[9px] font-bold px-1 py-0.5 bg-white/90 border border-[#0A0A0A]">
                      #{String(idx + 1).padStart(3, "0")}
                    </span>

                    {g.processingStatus !== "READY" ? (
                      <span
                        className={`absolute top-1.5 right-1.5 font-mono text-[9px] font-bold px-1.5 py-0.5 border border-[#0A0A0A] flex items-center gap-1 ${
                          isProcessing ? "animate-status-pulse" : ""
                        }`}
                        style={{ backgroundColor: status.bg, color: status.fg }}
                      >
                        {g.processingStatus === "FAILED" && <AlertTriangle className="w-2.5 h-2.5" />}
                        {status.label}
                      </span>
                    ) : isStudioUpgraded ? (
                      <span className="absolute top-1.5 right-1.5 font-mono text-[8px] font-bold px-1 py-0.5 border border-[#0A0A0A] bg-[#FF3B00] text-[#0A0A0A] inline-flex items-center gap-0.5">
                        <Sparkles className="w-2.5 h-2.5" />
                        STUDIO
                      </span>
                    ) : g.assetTier === "RAW" ? (
                      <span className="absolute top-1.5 right-1.5 font-mono text-[8px] font-bold px-1 py-0.5 border border-[#0A0A0A] bg-[#FFD600] text-[#0A0A0A]">
                        RAW
                      </span>
                    ) : null}

                    <span
                      title={g.primaryColor}
                      className="absolute bottom-1.5 right-1.5 w-3.5 h-3.5 border border-[#0A0A0A]"
                      style={{ backgroundColor: g.colorHex }}
                    />

                    {g.isArchived && (
                      <span className="absolute bottom-1.5 left-1.5 font-mono text-[9px] font-bold px-1 py-0.5 bg-[#0A0A0A] text-[#F3F3EE]">
                        ARCHIVED
                      </span>
                    )}
                  </div>

                  {/* Metadata Footer */}
                  <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between min-w-0">
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] text-[#525252] uppercase truncate">
                        {g.category} {g.subcategory ? `// ${g.subcategory}` : ""}
                      </p>
                      <h3 className="text-xs lg:text-[13px] font-bold leading-tight uppercase tracking-tight line-clamp-2 mt-0.5">
                        {g.name}
                      </h3>
                    </div>

                    <div className="flex items-center justify-between pt-1.5 font-mono text-[10px] text-[#525252] uppercase">
                      <span className="truncate">{g.primaryColor}</span>
                      <span className="shrink-0 ml-1">
                        {g.seasons
                          .map((s) => SEASON_LABELS[s as keyof typeof SEASON_LABELS] ?? s)
                          .slice(0, 2)
                          .join("/")}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFilterOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[#0A0A0A]/60 flex justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileFilterOpen(false);
          }}
        >
          <div className="w-[86vw] max-w-xs h-full bg-[#F3F3EE] border-l-2 border-[#0A0A0A] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 bg-white border-b-2 border-[#0A0A0A]">
              <span className="font-mono text-xs font-bold uppercase">FILTERS [{paddedCount}]</span>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="w-10 h-10 border-2 border-[#0A0A0A] flex items-center justify-center bg-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">{FilterControls}</div>
            <div className="p-3 bg-white border-t-2 border-[#0A0A0A]">
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="brutal-btn-accent w-full h-11 text-xs"
              >
                APPLY FILTERS
              </button>
            </div>
          </div>
        </div>
      )}

      <CaptureModal
        open={captureOpen}
        onClose={() => setCaptureOpen(false)}
        onUploaded={() => void fetchGarments(true)}
      />
    </div>
  );
}

export function ClosetView() {
  return (
    <Suspense fallback={<div className="p-8 font-mono text-xs uppercase">LOADING CLOSET...</div>}>
      <ClosetInner />
    </Suspense>
  );
}
