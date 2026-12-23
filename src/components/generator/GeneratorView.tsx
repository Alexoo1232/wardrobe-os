"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Layers,
  Lock,
  Save,
  Shuffle,
  Sparkles,
  Unlock,
  X,
} from "lucide-react";
import {
  DEFAULT_OCCASIONS,
  FORMALITIES,
  FORMALITY_LABELS,
  OUTFIT_SLOTS,
  SEASONS,
  type OutfitSlot,
  type OutfitSource,
} from "@/lib/domain/constants";
import type { GarmentDTO } from "@/lib/domain/schemas";
import { STUDIO_DRAFT_KEY } from "@/components/studio/OutfitStudio";

interface GeneratedItem {
  garmentId: string;
  slot: string;
  posX: number;
  posY: number;
  scale: number;
  zIndex: number;
  garment: GarmentDTO;
}

interface Proposal {
  name: string;
  occasion: string;
  seasons: string[];
  rationale: string | null;
  harmonyScore: number;
  missingSlots: string[];
  source: OutfitSource;
  items: GeneratedItem[];
}

export function GeneratorView() {
  const router = useRouter();
  const [closet, setCloset] = useState<GarmentDTO[]>([]);
  const [seasons, setSeasons] = useState<string[]>([]);
  const [formality, setFormality] = useState("");
  const [occasion, setOccasion] = useState("Everyday");
  const [vibePrompt, setVibePrompt] = useState("");
  const [locks, setLocks] = useState<Record<string, GarmentDTO>>({});
  const [pinSlot, setPinSlot] = useState<OutfitSlot | null>(null);

  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [loadingMode, setLoadingMode] = useState<"shuffle" | "ai" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/garments?archived=false&status=READY", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((data) => setCloset(data.items ?? []))
      .catch(() => {});
  }, []);

  const current = proposals[activeIdx] ?? null;

  const toggleLockFromCurrent = (item: GeneratedItem) => {
    setLocks((prev) => {
      const next = { ...prev };
      if (next[item.slot]?.id === item.garmentId) {
        delete next[item.slot];
      } else {
        next[item.slot] = item.garment;
      }
      return next;
    });
  };

  const lockedItemsPayload = Object.entries(locks).map(([slot, garment]) => ({
    slot,
    garmentId: garment.id,
  }));

  const handleShuffle = async () => {
    setLoadingMode("shuffle");
    setError(null);
    try {
      const res = await fetch("/api/generator/shuffle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seasons,
          formality: formality || null,
          occasion: occasion || null,
          lockedItems: lockedItemsPayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Shuffle failed.");
        return;
      }
      if (!data.items?.length) {
        setError("No READY garments found in your closet yet.");
        return;
      }
      setProposals([
        {
          name: `${occasion || "Everyday"} Shuffle`,
          occasion: occasion || "Everyday",
          seasons: seasons.length > 0 ? seasons : ["SPRING", "AUTUMN"],
          rationale: null,
          harmonyScore: data.harmonyScore ?? 0,
          missingSlots: data.missingSlots ?? [],
          source: "SHUFFLED",
          items: data.items,
        },
      ]);
      setActiveIdx(0);
    } finally {
      setLoadingMode(null);
    }
  };

  const handleAiStyle = async () => {
    setLoadingMode("ai");
    setError(null);
    try {
      const res = await fetch("/api/generator/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seasons,
          formality: formality || null,
          occasion: occasion || null,
          vibePrompt: vibePrompt.trim() || undefined,
          lockedItems: lockedItemsPayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "AI styling failed.");
        return;
      }
      const list = (data.proposals ?? []).map((p: Omit<Proposal, "source">) => ({
        ...p,
        source: "AI_GENERATED" as OutfitSource,
      }));
      if (list.length === 0) {
        setError("No proposals generated. Add more garments and try again.");
        return;
      }
      setProposals(list);
      setActiveIdx(0);
    } finally {
      setLoadingMode(null);
    }
  };

  const handleSaveCurrent = async () => {
    if (!current) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/outfits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: current.name,
          occasion: current.occasion,
          seasons: current.seasons.length > 0 ? current.seasons : ["SPRING", "AUTUMN"],
          source: current.source,
          aiRationale: current.rationale,
          layoutMode: "SLOTS",
          items: current.items.map((it) => ({
            garmentId: it.garmentId,
            slot: it.slot,
            posX: it.posX,
            posY: it.posY,
            scale: it.scale,
            zIndex: it.zIndex,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not save outfit.");
        return;
      }
      router.push(`/outfits/${data.outfit.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenInStudio = () => {
    if (!current) return;
    sessionStorage.setItem(
      STUDIO_DRAFT_KEY,
      JSON.stringify({
        name: current.name,
        occasion: current.occasion,
        seasons: current.seasons,
        source: current.source,
        aiRationale: current.rationale,
        layoutMode: "CANVAS",
        items: current.items,
      })
    );
    router.push("/studio");
  };

  return (
    <div className="max-w-7xl mx-auto p-3 lg:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#0A0A0A] pb-3">
        <div>
          <p className="font-mono text-[10px] text-[#525252] uppercase">
            COLOR-HARMONY SHUFFLE &bull; AI STYLIST &times; 3
          </p>
          <h1 className="text-lg lg:text-xl font-bold uppercase tracking-tight">OUTFIT GENERATOR</h1>
        </div>
        <span className="font-mono text-xs text-[#525252]">
          [{String(closet.length).padStart(3, "0")} READY GARMENTS]
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Control Rail */}
        <div className="lg:col-span-4 brutal-card bg-white p-4 space-y-4">
          {/* Seasons */}
          <div>
            <p className="font-mono text-[10px] font-bold uppercase text-[#525252] mb-1.5">
              SEASONS (OPTIONAL)
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {SEASONS.map((s) => {
                const active = seasons.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() =>
                      setSeasons(active ? seasons.filter((x) => x !== s) : [...seasons, s])
                    }
                    className={`h-8 border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase ${
                      active ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white"
                    }`}
                  >
                    {s.slice(0, 3)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Formality */}
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
              FORMALITY
            </label>
            <select
              value={formality}
              onChange={(e) => setFormality(e.target.value)}
              className="brutal-input w-full h-9 px-2.5 font-mono text-xs font-bold uppercase"
            >
              <option value="">ANY FORMALITY</option>
              {FORMALITIES.map((f) => (
                <option key={f} value={f}>
                  {FORMALITY_LABELS[f]}
                </option>
              ))}
            </select>
          </div>

          {/* Occasion */}
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
              OCCASION
            </label>
            <select
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              className="brutal-input w-full h-9 px-2.5 font-mono text-xs font-bold uppercase"
            >
              {DEFAULT_OCCASIONS.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>

          {/* Free-text vibe prompt */}
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
              VIBE PROMPT (FOR AI STYLE)
            </label>
            <input
              type="text"
              maxLength={240}
              value={vibePrompt}
              onChange={(e) => setVibePrompt(e.target.value)}
              placeholder='e.g. "rainy coffee run, muted tones"'
              className="brutal-input w-full h-9 px-2.5 font-mono text-xs"
            />
          </div>

          {/* Locked Pieces Summary */}
          <div className="pt-2 border-t-2 border-[#0A0A0A]/20 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold uppercase text-[#525252]">
                LOCKED SLOTS [{Object.keys(locks).length}]
              </span>
              {Object.keys(locks).length > 0 && (
                <button
                  type="button"
                  onClick={() => setLocks({})}
                  className="font-mono text-[10px] uppercase underline"
                >
                  CLEAR
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {OUTFIT_SLOTS.map((slot) => {
                const locked = locks[slot];
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => {
                      if (locked) {
                        setLocks((prev) => {
                          const next = { ...prev };
                          delete next[slot];
                          return next;
                        });
                      } else {
                        setPinSlot(slot);
                      }
                    }}
                    className={`h-7 px-2 border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase flex items-center gap-1 ${
                      locked ? "bg-[#FF3B00] text-[#0A0A0A]" : "bg-[#F3F3EE] hover:bg-white"
                    }`}
                  >
                    {locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    {slot}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-1 gap-2.5 pt-2">
            <button
              type="button"
              disabled={loadingMode !== null}
              onClick={() => void handleShuffle()}
              className="brutal-btn h-11 text-xs flex items-center justify-center gap-2"
            >
              <Shuffle className={`w-4 h-4 ${loadingMode === "shuffle" ? "animate-spin" : ""}`} />
              {loadingMode === "shuffle" ? "SHUFFLING..." : "[SHUFFLE] HARMONY SPIN"}
            </button>
            <button
              type="button"
              disabled={loadingMode !== null}
              onClick={() => void handleAiStyle()}
              className="brutal-btn-accent h-11 text-xs flex items-center justify-center gap-2"
            >
              <Sparkles className={`w-4 h-4 ${loadingMode === "ai" ? "animate-pulse" : ""}`} />
              {loadingMode === "ai" ? "STYLING 3 LOOKS..." : "[AI STYLE × 3]"}
            </button>
          </div>
        </div>

        {/* Right Output Area */}
        <div className="lg:col-span-8 space-y-4">
          {error && (
            <div className="border-2 border-[#0A0A0A] bg-[#FF2A2A] text-white px-3 py-2 font-mono text-xs uppercase">
              {error}
            </div>
          )}

          {!current ? (
            <div className="brutal-card bg-white p-10 text-center space-y-3">
              <p className="font-mono text-xs text-[#525252] uppercase">[AWAITING GENERATION]</p>
              <h2 className="text-xl font-bold uppercase tracking-tight">SPIN OR STYLE YOUR CLOSET</h2>
              <p className="font-mono text-xs text-[#525252] max-w-md mx-auto">
                Lock any slot or garment in signal orange, then hit <strong>[SHUFFLE]</strong> for an
                instant color-harmony combination or <strong>[AI STYLE &times; 3]</strong> for curated
                editorial looks with rationale.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Proposal Tabs (when AI returns 3) */}
              {proposals.length > 1 && (
                <div className="grid grid-cols-3 border-2 border-[#0A0A0A] bg-white">
                  {proposals.map((p, idx) => (
                    <button
                      key={`${p.name}-${idx}`}
                      type="button"
                      onClick={() => setActiveIdx(idx)}
                      className={`p-2.5 text-left border-r-2 last:border-r-0 border-[#0A0A0A] ${
                        idx === activeIdx
                          ? "bg-[#0A0A0A] text-[#F3F3EE]"
                          : "bg-white hover:bg-[#EAEAE3]"
                      }`}
                    >
                      <p className="font-mono text-[9px] uppercase opacity-75">
                        LOOK 0{idx + 1} // {p.harmonyScore}/100
                      </p>
                      <p className="text-xs font-bold uppercase truncate">{p.name}</p>
                    </button>
                  ))}
                </div>
              )}

              {/* Active Proposal Card */}
              <div className="brutal-card bg-white overflow-hidden">
                <div className="p-4 border-b-2 border-[#0A0A0A] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10px] text-[#525252] uppercase">
                      {current.source.replace("_", " ")} &bull; HARMONY {current.harmonyScore}/100
                    </p>
                    <h2 className="text-lg font-bold uppercase tracking-tight">{current.name}</h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleOpenInStudio}
                      className="brutal-btn h-9 px-3 text-xs flex items-center gap-1.5"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      STUDIO
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveCurrent()}
                      className="brutal-btn-accent h-9 px-3.5 text-xs flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? "SAVING..." : "SAVE"}
                    </button>
                  </div>
                </div>

                {current.rationale && (
                  <div className="px-4 py-2.5 bg-[#FFD600] border-b-2 border-[#0A0A0A] font-mono text-xs leading-relaxed">
                    <strong>AI RATIONALE:</strong> {current.rationale}
                  </div>
                )}

                {current.missingSlots.length > 0 && (
                  <div className="px-4 py-2 bg-[#F3F3EE] border-b-2 border-[#0A0A0A] flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#FF3B00]" />
                    {current.missingSlots.map((ms) => (
                      <span key={ms} className="px-1.5 py-0.5 border border-[#0A0A0A] bg-white font-bold">
                        [NO {ms}]
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 border-t-0">
                  {current.items.map((item) => {
                    const isLocked = locks[item.slot]?.id === item.garmentId;
                    return (
                      <div
                        key={`${item.slot}-${item.garmentId}`}
                        className="border-r-2 border-b-2 border-[#0A0A0A] flex flex-col"
                      >
                        <div className="relative aspect-[4/5] bg-[#EAEAE3] border-b-2 border-[#0A0A0A] p-3">
                          <img
                            src={item.garment.processedImageUrl ?? item.garment.originalImageUrl}
                            alt={item.garment.name}
                            className="w-full h-full object-contain"
                          />
                          <button
                            type="button"
                            onClick={() => toggleLockFromCurrent(item)}
                            className={`absolute top-2 right-2 h-7 px-2 border-2 border-[#0A0A0A] font-mono text-[9px] font-bold uppercase flex items-center gap-1 ${
                              isLocked ? "bg-[#FF3B00] text-[#0A0A0A]" : "bg-white hover:bg-[#FFD600]"
                            }`}
                          >
                            {isLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                            {isLocked ? "LOCKED" : "LOCK"}
                          </button>
                          <span className="absolute bottom-2 left-2 px-1.5 py-0.5 bg-white border border-[#0A0A0A] font-mono text-[9px] font-bold uppercase">
                            {item.slot}
                          </span>
                        </div>
                        <div className="p-2.5 bg-white">
                          <p className="text-xs font-bold uppercase truncate">{item.garment.name}</p>
                          <p className="font-mono text-[10px] text-[#525252] uppercase">
                            {item.garment.primaryColor} // {item.garment.formality.replace("_", " ")}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Pin Garment Modal */}
      {pinSlot && (
        <div
          className="fixed inset-0 z-50 bg-[#0A0A0A]/65 flex items-end lg:items-center justify-center p-0 lg:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPinSlot(null);
          }}
        >
          <div className="w-full lg:max-w-2xl max-h-[80dvh] bg-[#F3F3EE] border-t-2 lg:border-2 border-[#0A0A0A] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 bg-white border-b-2 border-[#0A0A0A]">
              <h3 className="text-sm font-bold uppercase">PIN GARMENT TO {pinSlot}</h3>
              <button
                type="button"
                onClick={() => setPinSlot(null)}
                className="w-8 h-8 border-2 border-[#0A0A0A] bg-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 overflow-y-auto grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {closet
                .filter((g) => g.category === pinSlot)
                .map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setLocks((prev) => ({ ...prev, [pinSlot]: g }));
                      setPinSlot(null);
                    }}
                    className="border-2 border-[#0A0A0A] bg-white hover:border-[#FF3B00] text-left"
                  >
                    <div className="aspect-[4/5] bg-[#EAEAE3] border-b-2 border-[#0A0A0A] p-2">
                      <img
                        src={g.processedImageUrl ?? g.originalImageUrl}
                        alt={g.name}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <p className="p-2 text-[10px] font-bold uppercase truncate">{g.name}</p>
                  </button>
                ))}
              {closet.filter((g) => g.category === pinSlot).length === 0 && (
                <p className="col-span-full font-mono text-xs text-[#525252] p-4">
                  No READY garments in category {pinSlot}.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
