"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Filter, Plus, RefreshCw, Search, X, AlertTriangle, Archive } from "lucide-react";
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
  const [season, setSeason] = useState("ALL");
  const [formality, setFormality] = useState("ALL");
  const [color, setColor] = useState("ALL");
  const [archived, setArchived] = useState("false");
  const [sort, setSort] = useState("newest");

  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);

  useEffect(() => {
    setQ(searchParams.get("q") ?? "");
  }, [searchParams]);

  const fetchGarments = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (category !== "ALL") params.set("category", category);
      if (season !== "ALL") params.set("season", season);
      if (formality !== "ALL") params.set("formality", formality);
      if (color !== "ALL") params.set("color", color);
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
        // Ignore transient network errors during background polling/restarts
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [q, category, season, formality, color, archived, sort]
  );

  useEffect(() => {
    void fetchGarments(false);
  }, [fetchGarments]);

  useEffect(() => {
    const handler = () => void fetchGarments(true);
    window.addEventListener(GARMENTS_UPDATED_EVENT, handler);
    return () => window.removeEventListener(GARMENTS_UPDATED_EVENT, handler);
  }, [fetchGarments]);

  // Poll strictly while activeJobsCount > 0; stops automatically when zero jobs are active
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
    setSeason("ALL");
    setFormality("ALL");
    setColor("ALL");
    setArchived("false");
    setSort("newest");
  };

  const hasFilters =
    q.trim() !== "" ||
    category !== "ALL" ||
    season !== "ALL" ||
    formality !== "ALL" ||
    color !== "ALL" ||
    archived !== "false";

  const paddedCount = String(totalCount).padStart(3, "0");

  const FilterControls = (
    <div className="space-y-5">
      {/* Search inside rail */}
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
            className="brutal-input w-full h-9 pl-8 pr-2 font-mono text-xs uppercase placeholder:text-[#525252]"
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
            className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-bold uppercase border-r-2 border-b-2 border-[#0A0A0A] ${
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
              className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-bold uppercase border-r-2 border-b-2 border-[#0A0A0A] ${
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

      {/* Season */}
      <div>
        <p className="font-mono text-[10px] font-bold uppercase text-[#525252] mb-1.5">SEASON</p>
        <div className="grid grid-cols-5 gap-1">
          <button
            type="button"
            onClick={() => setSeason("ALL")}
            className={`h-8 border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase ${
              season === "ALL" ? "bg-[#0A0A0A] text-white" : "bg-white hover:bg-[#EAEAE3]"
            }`}
          >
            ALL
          </button>
          {SEASONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSeason(season === s ? "ALL" : s)}
              className={`h-8 border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase ${
                season === s ? "bg-[#FF3B00] text-[#0A0A0A]" : "bg-white hover:bg-[#EAEAE3]"
              }`}
            >
              {SEASON_LABELS[s]}
            </button>
          ))}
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
          className="brutal-input w-full h-9 px-2 font-mono text-xs font-bold uppercase"
        >
          <option value="ALL">ALL FORMALITIES</option>
          {FORMALITIES.map((f) => (
            <option key={f} value={f}>
              {FORMALITY_LABELS[f]}
            </option>
          ))}
        </select>
      </div>

      {/* Canonical 16-Color Swatches */}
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
        <div className="grid grid-cols-8 gap-1.5">
          {CANONICAL_COLORS.map((c) => {
            const active = color.toLowerCase() === c.name.toLowerCase();
            return (
              <button
                key={c.name}
                type="button"
                title={c.name}
                aria-label={c.name}
                onClick={() => setColor(active ? "ALL" : c.name)}
                className={`w-full aspect-square border-2 transition-transform ${
                  active
                    ? "border-[#FF3B00] scale-110 shadow-[2px_2px_0px_#0A0A0A]"
                    : "border-[#0A0A0A]"
                }`}
                style={{ backgroundColor: c.hex }}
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
          className="brutal-input w-full h-9 px-2 font-mono text-xs font-bold uppercase"
        >
          <option value="newest">NEWEST FIRST</option>
          <option value="oldest">OLDEST FIRST</option>
          <option value="name">NAME (A–Z)</option>
          <option value="category">CATEGORY</option>
        </select>

        <button
          type="button"
          onClick={() => setArchived(archived === "true" ? "false" : "true")}
          className={`w-full h-9 px-2.5 border-2 border-[#0A0A0A] flex items-center justify-between font-mono text-xs font-bold uppercase ${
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
            className="w-full h-8 border-2 border-[#0A0A0A] bg-[#EAEAE3] hover:bg-[#FF3B00] font-mono text-[11px] font-bold uppercase"
          >
            [CLEAR FILTERS]
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-[calc(100dvh-4rem)]">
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
        {/* Status / Mobile Chips Header */}
        <div className="border-b-2 border-[#0A0A0A] bg-[#FFFFFF] px-3 lg:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h1 className="text-sm lg:text-base font-bold uppercase tracking-tight">
              {archived === "true" ? "ARCHIVE" : "CLOSET"}
            </h1>
            <span className="font-mono text-xs text-[#525252]">[{paddedCount} ITEMS]</span>
            {activeJobsCount > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 border-2 border-[#0A0A0A] bg-[#FFD600] font-mono text-[10px] font-bold uppercase">
                <span className="w-2 h-2 bg-[#0A0A0A] animate-status-pulse" />
                PROCESSING [{activeJobsCount}]
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchGarments(false)}
              title="Refresh"
              className="h-8 px-2 border-2 border-[#0A0A0A] bg-white hover:bg-[#EAEAE3] flex items-center gap-1 font-mono text-[10px] font-bold uppercase"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">SYNC</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileFilterOpen(true)}
              className="lg:hidden h-8 px-2.5 border-2 border-[#0A0A0A] bg-white flex items-center gap-1 font-mono text-[10px] font-bold uppercase"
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
            className={`shrink-0 h-8 px-3 border-2 border-[#0A0A0A] font-mono text-[11px] font-bold uppercase ${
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
              className={`shrink-0 h-8 px-3 border-2 border-[#0A0A0A] font-mono text-[11px] font-bold uppercase ${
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
                <div className="aspect-[4/5] bg-[#EAEAE3] border border-[#0A0A0A]/20 animate-pulse" />
                <div className="h-3 w-3/4 bg-[#EAEAE3] animate-pulse" />
                <div className="h-2.5 w-1/2 bg-[#EAEAE3] animate-pulse" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="brutal-card max-w-md w-full p-8 bg-white space-y-4">
              <p className="font-mono text-xs text-[#525252] uppercase">[000 ITEMS MATCHED]</p>
              <h2 className="text-xl font-bold uppercase tracking-tight">
                {hasFilters ? "NO GARMENTS FOUND" : "YOUR CLOSET IS EMPTY"}
              </h2>
              <p className="font-mono text-xs text-[#525252]">
                {hasFilters
                  ? "Adjust or clear your active filters to see more garments."
                  : "Photograph your clothes or bulk import images to build your uniform studio catalog."}
              </p>
              <div className="flex flex-wrap gap-2 justify-center pt-2">
                {hasFilters ? (
                  <button type="button" onClick={clearFilters} className="brutal-btn h-10 px-4 text-xs">
                    [CLEAR FILTERS]
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCaptureOpen(true)}
                    className="brutal-btn-accent h-10 px-5 flex items-center gap-1.5 text-xs"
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
              const status = STATUS_COLORS[g.processingStatus as ProcessingStatus] ?? STATUS_COLORS.READY;
              const isProcessing =
                g.processingStatus === "QUEUED" ||
                g.processingStatus === "NORMALIZING" ||
                g.processingStatus === "TAGGING";
              const displayImg = g.processedImageUrl ?? g.originalImageUrl;

              return (
                <Link
                  key={g.id}
                  href={`/garments/${g.id}`}
                  className="group flex flex-col border-r-2 border-b-2 border-[#0A0A0A] bg-white hover:bg-[#FFFBF7] transition-colors"
                >
                  {/* Fixed aspect-ratio Studio Garment Tile */}
                  <div className="relative aspect-[4/5] bg-[#EAEAE3] border-b-2 border-[#0A0A0A] overflow-hidden p-2">
                    <img
                      src={displayImg}
                      alt={g.name}
                      loading="lazy"
                      className={`w-full h-full object-contain transition-transform duration-150 group-hover:scale-[1.03] ${
                        isProcessing ? "opacity-65" : "opacity-100"
                      }`}
                    />

                    {/* Index tag */}
                    <span className="absolute top-1.5 left-1.5 font-mono text-[9px] font-bold px-1 py-0.5 bg-white/90 border border-[#0A0A0A]">
                      #{String(idx + 1).padStart(3, "0")}
                    </span>

                    {/* Status Badge (only prominent when not READY) */}
                    {g.processingStatus !== "READY" && (
                      <span
                        className={`absolute top-1.5 right-1.5 font-mono text-[9px] font-bold px-1.5 py-0.5 border border-[#0A0A0A] flex items-center gap-1 ${
                          isProcessing ? "animate-status-pulse" : ""
                        }`}
                        style={{ backgroundColor: status.bg, color: status.fg }}
                      >
                        {g.processingStatus === "FAILED" && <AlertTriangle className="w-2.5 h-2.5" />}
                        {status.label}
                      </span>
                    )}

                    {/* Color Swatch Chip */}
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
                  <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                    <div>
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
                        {g.seasons.map((s) => SEASON_LABELS[s as keyof typeof SEASON_LABELS] ?? s).slice(0, 2).join("/")}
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
                className="w-8 h-8 border-2 border-[#0A0A0A] flex items-center justify-center bg-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">{FilterControls}</div>
            <div className="p-3 bg-white border-t-2 border-[#0A0A0A]">
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="brutal-btn-accent w-full h-10 text-xs"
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
