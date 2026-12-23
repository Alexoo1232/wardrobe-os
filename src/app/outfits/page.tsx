"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Layers, Plus, Search, Sparkles } from "lucide-react";
import { OUTFIT_SOURCES, SEASON_LABELS, SEASONS } from "@/lib/domain/constants";
import type { OutfitDTO } from "@/lib/domain/schemas";

export default function OutfitsPage() {
  const [outfits, setOutfits] = useState<OutfitDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [source, setSource] = useState("ALL");
  const [season, setSeason] = useState("ALL");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (source !== "ALL") params.set("source", source);
    if (season !== "ALL") params.set("season", season);
    fetch(`/api/outfits?${params.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setOutfits(data.items ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [q, source, season]);

  return (
    <div className="max-w-7xl mx-auto p-3 lg:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#0A0A0A] pb-3">
        <div>
          <p className="font-mono text-[10px] text-[#525252] uppercase">
            [{String(outfits.length).padStart(3, "0")} SAVED LOOKS]
          </p>
          <h1 className="text-lg lg:text-xl font-bold uppercase tracking-tight">OUTFITS</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/generator" className="brutal-btn h-9 px-3 flex items-center gap-1.5 text-xs">
            <Sparkles className="w-3.5 h-3.5" />
            GENERATOR
          </Link>
          <Link href="/studio" className="brutal-btn-accent h-9 px-3 flex items-center gap-1.5 text-xs">
            <Plus className="w-4 h-4" />
            NEW OUTFIT
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#525252]" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="SEARCH OUTFITS..."
            className="brutal-input w-full h-9 pl-8 pr-2.5 font-mono text-xs uppercase"
          />
        </div>

        <select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className="brutal-input h-9 px-2.5 font-mono text-xs font-bold uppercase"
        >
          <option value="ALL">ALL SOURCES</option>
          {OUTFIT_SOURCES.map((s) => (
            <option key={s} value={s}>
              {s.replace("_", " ")}
            </option>
          ))}
        </select>

        <select
          value={season}
          onChange={(e) => setSeason(e.target.value)}
          className="brutal-input h-9 px-2.5 font-mono text-xs font-bold uppercase"
        >
          <option value="ALL">ALL SEASONS</option>
          {SEASONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="brutal-card bg-white p-2 space-y-2">
              <div className="aspect-[4/5] bg-[#EAEAE3] animate-pulse" />
              <div className="h-3 w-2/3 bg-[#EAEAE3] animate-pulse" />
            </div>
          ))}
        </div>
      ) : outfits.length === 0 ? (
        <div className="brutal-card bg-white p-10 text-center max-w-md mx-auto space-y-4">
          <p className="font-mono text-xs text-[#525252] uppercase">[000 OUTFITS]</p>
          <h2 className="text-lg font-bold uppercase">NO SAVED OUTFITS YET</h2>
          <p className="font-mono text-xs text-[#525252]">
            Assemble a look manually in Studio or spin up combinations in the Generator.
          </p>
          <div className="flex gap-2 justify-center">
            <Link href="/studio" className="brutal-btn-accent h-10 px-4 inline-flex items-center gap-1.5 text-xs">
              <Layers className="w-3.5 h-3.5" /> STUDIO
            </Link>
            <Link href="/generator" className="brutal-btn h-10 px-4 inline-flex items-center gap-1.5 text-xs">
              <Sparkles className="w-3.5 h-3.5" /> GENERATOR
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {outfits.map((outfit) => (
            <Link
              key={outfit.id}
              href={`/outfits/${outfit.id}`}
              className="group brutal-card bg-white overflow-hidden flex flex-col hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0px_#0A0A0A] transition-all"
            >
              <div className="aspect-[4/5] bg-[#EAEAE3] border-b-2 border-[#0A0A0A] relative p-2">
                {outfit.previewUrl ? (
                  <img
                    src={outfit.previewUrl}
                    alt={outfit.name}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center font-mono text-[10px] text-[#525252] uppercase">
                    [NO PREVIEW]
                  </div>
                )}

                <span
                  className={`absolute top-2 right-2 px-1.5 py-0.5 border border-[#0A0A0A] font-mono text-[9px] font-bold uppercase ${
                    outfit.source === "AI_GENERATED"
                      ? "bg-[#FF3B00] text-[#0A0A0A]"
                      : outfit.source === "SHUFFLED"
                      ? "bg-[#FFD600] text-[#0A0A0A]"
                      : "bg-white text-[#0A0A0A]"
                  }`}
                >
                  {outfit.source === "AI_GENERATED" ? "AI" : outfit.source}
                </span>

                <span className="absolute bottom-2 left-2 px-1.5 py-0.5 bg-[#0A0A0A] text-[#F3F3EE] font-mono text-[9px] font-bold">
                  {outfit.items.length} PCS
                </span>
              </div>

              <div className="p-3 space-y-1">
                <h2 className="text-sm font-bold uppercase tracking-tight truncate">{outfit.name}</h2>
                <div className="flex items-center justify-between font-mono text-[10px] text-[#525252] uppercase">
                  <span className="truncate">{outfit.occasion || "EVERYDAY"}</span>
                  <span>
                    {outfit.seasons
                      .map((s) => SEASON_LABELS[s as keyof typeof SEASON_LABELS] ?? s)
                      .slice(0, 2)
                      .join("/")}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
