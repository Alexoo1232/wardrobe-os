"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Grid2x2,
  Layers,
  LayoutGrid,
  Move,
  Plus,
  Save,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  DEFAULT_OCCASIONS,
  OUTFIT_SLOTS,
  SEASONS,
  type LayoutMode,
  type OutfitSlot,
  type OutfitSource,
} from "@/lib/domain/constants";
import type { GarmentDTO, OutfitDTO } from "@/lib/domain/schemas";

export interface StudioDraftItem {
  key: string;
  garmentId: string;
  slot: OutfitSlot;
  posX: number;
  posY: number;
  scale: number;
  zIndex: number;
  garment: GarmentDTO;
}

export interface StudioDraftPayload {
  name?: string;
  occasion?: string | null;
  seasons?: string[];
  notes?: string | null;
  source?: OutfitSource;
  aiRationale?: string | null;
  layoutMode?: LayoutMode;
  items: Array<{
    garmentId: string;
    slot: OutfitSlot;
    posX: number;
    posY: number;
    scale: number;
    zIndex: number;
    garment: GarmentDTO;
  }>;
}

const DEFAULT_COORDS: Record<string, { x: number; y: number; z: number }> = {
  HEADWEAR: { x: 50, y: 12, z: 4 },
  TOP: { x: 43, y: 34, z: 2 },
  OUTERWEAR: { x: 60, y: 34, z: 3 },
  ONE_PIECE: { x: 46, y: 45, z: 2 },
  BOTTOM: { x: 45, y: 65, z: 1 },
  FOOTWEAR: { x: 50, y: 88, z: 5 },
  ACCESSORY: { x: 78, y: 63, z: 6 },
};

function autoArrangeItems(list: StudioDraftItem[]): StudioDraftItem[] {
  const counts = new Map<string, number>();
  const hasOuter = list.some((i) => i.slot === "OUTERWEAR");
  return list.map((it) => {
    const idx = counts.get(it.slot) ?? 0;
    counts.set(it.slot, idx + 1);
    const base = DEFAULT_COORDS[it.slot] ?? DEFAULT_COORDS.ACCESSORY;
    const xBase = it.slot === "TOP" && !hasOuter && idx === 0 ? 50 : base.x;
    const offX = idx === 0 ? 0 : idx % 2 === 1 ? -13 : 13;
    const offY = idx === 0 ? 0 : Math.min(20, idx * 8);
    return {
      ...it,
      posX: Math.max(10, Math.min(90, xBase + offX)),
      posY: Math.max(10, Math.min(90, base.y + offY)),
      scale: 1,
      zIndex: base.z + idx,
    };
  });
}

export const STUDIO_DRAFT_KEY = "wardrobe_studio_draft";

export function OutfitStudio({ initialOutfit }: { initialOutfit?: OutfitDTO | null }) {
  const router = useRouter();
  const stageRef = useRef<HTMLDivElement>(null);

  const [closet, setCloset] = useState<GarmentDTO[]>([]);
  const [loadingCloset, setLoadingCloset] = useState(true);

  const [name, setName] = useState(initialOutfit?.name ?? "");
  const [occasion, setOccasion] = useState(initialOutfit?.occasion ?? "Everyday");
  const [seasons, setSeasons] = useState<string[]>(
    initialOutfit?.seasons?.length ? initialOutfit.seasons : ["SPRING", "AUTUMN"]
  );
  const [notes, setNotes] = useState(initialOutfit?.notes ?? "");
  const [source, setSource] = useState<OutfitSource>(
    (initialOutfit?.source as OutfitSource) ?? "MANUAL"
  );
  const [aiRationale, setAiRationale] = useState<string | null>(
    initialOutfit?.aiRationale ?? null
  );
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(
    (initialOutfit?.layoutMode as LayoutMode) ?? "SLOTS"
  );

  const [items, setItems] = useState<StudioDraftItem[]>(() =>
    initialOutfit
      ? initialOutfit.items.map((it, idx) => ({
          key: `${it.garmentId}-${it.slot}-${idx}`,
          garmentId: it.garmentId,
          slot: it.slot as OutfitSlot,
          posX: it.posX,
          posY: it.posY,
          scale: it.scale,
          zIndex: it.zIndex,
          garment: it.garment,
        }))
      : []
  );

  const [pickerSlot, setPickerSlot] = useState<OutfitSlot | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragRef = useRef<{ key: string; offsetX: number; offsetY: number } | null>(null);

  // Hydrate draft handed off from Generator when creating a new outfit
  useEffect(() => {
    if (initialOutfit) return;
    const timer = setTimeout(() => {
      try {
        const raw = sessionStorage.getItem(STUDIO_DRAFT_KEY);
        if (!raw) return;
        sessionStorage.removeItem(STUDIO_DRAFT_KEY);
        const draft = JSON.parse(raw) as StudioDraftPayload;
        if (draft.name) setName(draft.name);
        if (draft.occasion) setOccasion(draft.occasion);
        if (draft.seasons?.length) setSeasons(draft.seasons);
        if (draft.notes) setNotes(draft.notes);
        if (draft.source) setSource(draft.source);
        if (draft.aiRationale) setAiRationale(draft.aiRationale);
        if (draft.layoutMode) setLayoutMode(draft.layoutMode);
        if (Array.isArray(draft.items) && draft.items.length > 0) {
          setItems(
            draft.items.map((it, idx) => ({
              ...it,
              key: `${it.garmentId}-${it.slot}-${idx}-${Date.now()}`,
            }))
          );
        }
      } catch {
        // Ignore invalid draft JSON
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [initialOutfit]);

  useEffect(() => {
    fetch("/api/garments?archived=false", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((data) => {
        setCloset((data.items ?? []).filter((g: GarmentDTO) => g.processingStatus !== "FAILED"));
      })
      .finally(() => setLoadingCloset(false));
  }, []);

  const itemsBySlot = useMemo(() => {
    const map = new Map<OutfitSlot, StudioDraftItem[]>();
    for (const s of OUTFIT_SLOTS) map.set(s, []);
    for (const it of items) {
      map.get(it.slot)?.push(it);
    }
    return map;
  }, [items]);

  const addGarmentToSlot = (garment: GarmentDTO, slot: OutfitSlot, allowLayer = false) => {
    setItems((prev) => {
      let next = prev.slice();

      // ONE_PIECE exclusivity: picking ONE_PIECE replaces TOP + BOTTOM (and vice versa)
      if (slot === "ONE_PIECE") {
        next = next.filter((i) => i.slot !== "TOP" && i.slot !== "BOTTOM" && i.slot !== "ONE_PIECE");
      } else if (slot === "TOP" || slot === "BOTTOM") {
        next = next.filter((i) => i.slot !== "ONE_PIECE");
        if (!allowLayer) {
          next = next.filter((i) => i.slot !== slot);
        }
      } else if (slot !== "ACCESSORY" && !allowLayer) {
        next = next.filter((i) => i.slot !== slot);
      }

      const existingInSlot = next.filter((i) => i.slot === slot).length;
      const base = DEFAULT_COORDS[slot] ?? DEFAULT_COORDS.ACCESSORY;
      next.push({
        key: `${garment.id}-${slot}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        garmentId: garment.id,
        slot,
        posX: Math.max(12, Math.min(88, base.x + existingInSlot * 6)),
        posY: Math.max(12, Math.min(88, base.y + existingInSlot * 6)),
        scale: 1,
        zIndex: Math.max(1, ...next.map((n) => n.zIndex)) + 1,
        garment,
      });
      return next;
    });
    setPickerSlot(null);
  };

  const removeItem = (key: string) => {
    setItems((prev) => prev.filter((i) => i.key !== key));
    if (selectedKey === key) setSelectedKey(null);
  };

  const switchMode = (nextMode: LayoutMode) => {
    if (nextMode === "CANVAS") {
      const needsArrange = items.some((i) => i.posX === 0 && i.posY === 0);
      if (needsArrange) {
        setItems((prev) => autoArrangeItems(prev));
      }
    }
    setLayoutMode(nextMode);
  };

  // Pointer drag handlers for Canvas mode (normalized 0..100% coordinates, touch-action: none)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, item: StudioDraftItem) => {
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const pointerXPct = ((e.clientX - rect.left) / rect.width) * 100;
    const pointerYPct = ((e.clientY - rect.top) / rect.height) * 100;

    setSelectedKey(item.key);
    dragRef.current = {
      key: item.key,
      offsetX: pointerXPct - item.posX,
      offsetY: pointerYPct - item.posY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;

    const rect = stage.getBoundingClientRect();
    const pointerXPct = ((e.clientX - rect.left) / rect.width) * 100;
    const pointerYPct = ((e.clientY - rect.top) / rect.height) * 100;
    const nextX = Math.max(0, Math.min(100, pointerXPct - drag.offsetX));
    const nextY = Math.max(0, Math.min(100, pointerYPct - drag.offsetY));

    setItems((prev) =>
      prev.map((it) =>
        it.key === drag.key ? { ...it, posX: Number(nextX.toFixed(2)), posY: Number(nextY.toFixed(2)) } : it
      )
    );
  }, []);

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const selectedItem = items.find((i) => i.key === selectedKey) ?? null;

  const adjustSelected = (fn: (it: StudioDraftItem) => StudioDraftItem) => {
    if (!selectedKey) return;
    setItems((prev) => prev.map((it) => (it.key === selectedKey ? fn(it) : it)));
  };

  const handleSave = async () => {
    if (items.length === 0) {
      setError("Add at least one garment before saving.");
      return;
    }
    if (!name.trim()) {
      setError("Give this outfit a name.");
      return;
    }
    setSaving(true);
    setError(null);

    const payload = {
      name: name.trim(),
      occasion: occasion.trim() || null,
      seasons: seasons.length > 0 ? seasons : ["SPRING", "AUTUMN"],
      notes: notes.trim() || null,
      source,
      aiRationale,
      layoutMode,
      items: items.map((it, idx) => ({
        garmentId: it.garmentId,
        slot: it.slot,
        posX: it.posX,
        posY: it.posY,
        scale: it.scale,
        zIndex: it.zIndex || idx + 1,
      })),
    };

    try {
      const url = initialOutfit ? `/api/outfits/${initialOutfit.id}` : "/api/outfits";
      const method = initialOutfit ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not save outfit.");
        return;
      }
      router.push(`/outfits/${data.outfit.id}`);
      router.refresh();
    } catch {
      setError("Network error while saving outfit.");
    } finally {
      setSaving(false);
    }
  };

  const pickerPool = useMemo(() => {
    if (!pickerSlot) return [];
    const matching = closet.filter((g) => g.category === pickerSlot);
    const others = closet.filter((g) => g.category !== pickerSlot);
    return matching.length > 0 ? [...matching, ...others] : closet;
  }, [closet, pickerSlot]);

  return (
    <div className="max-w-7xl mx-auto p-3 lg:p-6 space-y-4">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#0A0A0A] pb-3">
        <div>
          <p className="font-mono text-[10px] text-[#525252] uppercase">
            {initialOutfit ? `EDITING // ${initialOutfit.id.slice(0, 8)}` : "NEW COMPOSITION"}
          </p>
          <h1 className="text-lg lg:text-xl font-bold uppercase tracking-tight">OUTFIT STUDIO</h1>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex border-2 border-[#0A0A0A]">
            <button
              type="button"
              onClick={() => switchMode("SLOTS")}
              className={`h-9 px-3 flex items-center gap-1.5 font-mono text-xs font-bold uppercase border-r-2 border-[#0A0A0A] ${
                layoutMode === "SLOTS" ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              SLOTS
            </button>
            <button
              type="button"
              onClick={() => switchMode("CANVAS")}
              className={`h-9 px-3 flex items-center gap-1.5 font-mono text-xs font-bold uppercase ${
                layoutMode === "CANVAS" ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white"
              }`}
            >
              <Move className="w-3.5 h-3.5" />
              CANVAS
            </button>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="brutal-btn-accent h-9 px-4 flex items-center gap-1.5 text-xs"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? "RENDERING..." : "SAVE OUTFIT"}
          </button>
        </div>
      </div>

      {error && (
        <div className="border-2 border-[#0A0A0A] bg-[#FF2A2A] text-white px-3 py-2 font-mono text-xs uppercase">
          {error}
        </div>
      )}

      {aiRationale && (
        <div className="border-2 border-[#0A0A0A] bg-[#FFD600] px-3 py-2 font-mono text-xs">
          <strong>AI RATIONALE:</strong> {aiRationale}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Main Stage */}
        <div className="lg:col-span-8 space-y-3">
          {layoutMode === "SLOTS" ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 border-t-2 border-l-2 border-[#0A0A0A] bg-white">
              {OUTFIT_SLOTS.map((slot) => {
                const slotItems = itemsBySlot.get(slot) ?? [];
                const canLayer = slot === "TOP" || slot === "OUTERWEAR" || slot === "ACCESSORY";
                return (
                  <div
                    key={slot}
                    className="border-r-2 border-b-2 border-[#0A0A0A] p-3 flex flex-col gap-2 min-h-[220px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-bold uppercase text-[#525252]">
                        {slot}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPickerSlot(slot)}
                        className="h-6 px-1.5 border border-[#0A0A0A] bg-[#F3F3EE] hover:bg-[#FF3B00] font-mono text-[9px] font-bold uppercase flex items-center gap-0.5"
                      >
                        <Plus className="w-2.5 h-2.5" />
                        {slotItems.length > 0 && canLayer ? "LAYER" : slotItems.length > 0 ? "SWAP" : "ADD"}
                      </button>
                    </div>

                    {slotItems.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => setPickerSlot(slot)}
                        className="flex-1 bg-[#EAEAE3] border-2 border-dashed border-[#0A0A0A]/40 hover:border-[#0A0A0A] flex flex-col items-center justify-center gap-1 p-3 text-[#525252] hover:text-[#0A0A0A]"
                      >
                        <Grid2x2 className="w-5 h-5" />
                        <span className="font-mono text-[10px] uppercase">[EMPTY]</span>
                      </button>
                    ) : (
                      <div className="flex-1 grid grid-cols-1 gap-2">
                        {slotItems.map((it) => (
                          <div
                            key={it.key}
                            className="relative border-2 border-[#0A0A0A] bg-[#EAEAE3] p-1.5"
                          >
                            <div className="aspect-square">
                              <img
                                src={it.garment.activeImageUrl}
                                alt={it.garment.name}
                                className="w-full h-full object-contain"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => removeItem(it.key)}
                              aria-label="Remove item"
                              className="absolute top-1 right-1 w-6 h-6 border border-[#0A0A0A] bg-white hover:bg-[#FF2A2A] hover:text-white flex items-center justify-center"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                            <p className="font-mono text-[9px] font-bold uppercase truncate mt-1 bg-white px-1 border border-[#0A0A0A]">
                              {it.garment.name}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Canvas Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-white border-2 border-[#0A0A0A]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setItems((prev) => autoArrangeItems(prev))}
                    className="h-8 px-2.5 border-2 border-[#0A0A0A] bg-[#F3F3EE] hover:bg-[#FF3B00] font-mono text-[10px] font-bold uppercase flex items-center gap-1"
                  >
                    <Layers className="w-3 h-3" />
                    [AUTO-ARRANGE]
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerSlot("TOP")}
                    className="h-8 px-2.5 border-2 border-[#0A0A0A] bg-white hover:bg-[#EAEAE3] font-mono text-[10px] font-bold uppercase flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    ADD PIECE
                  </button>
                </div>

                {selectedItem && (
                  <div className="flex items-center gap-1">
                    <span className="hidden sm:inline font-mono text-[10px] text-[#525252] uppercase mr-1 max-w-[120px] truncate">
                      {selectedItem.garment.name}
                    </span>
                    <button
                      type="button"
                      title="Scale Down"
                      onClick={() =>
                        adjustSelected((i) => ({ ...i, scale: Math.max(0.35, Number((i.scale - 0.12).toFixed(2))) }))
                      }
                      className="w-8 h-8 border-2 border-[#0A0A0A] bg-white flex items-center justify-center"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Scale Up"
                      onClick={() =>
                        adjustSelected((i) => ({ ...i, scale: Math.min(2.2, Number((i.scale + 0.12).toFixed(2))) }))
                      }
                      className="w-8 h-8 border-2 border-[#0A0A0A] bg-white flex items-center justify-center"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Send Backward"
                      onClick={() => adjustSelected((i) => ({ ...i, zIndex: Math.max(0, i.zIndex - 1) }))}
                      className="w-8 h-8 border-2 border-[#0A0A0A] bg-white flex items-center justify-center"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Bring Forward"
                      onClick={() => adjustSelected((i) => ({ ...i, zIndex: Math.min(99, i.zIndex + 1) }))}
                      className="w-8 h-8 border-2 border-[#0A0A0A] bg-white flex items-center justify-center"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Remove"
                      onClick={() => removeItem(selectedItem.key)}
                      className="w-8 h-8 border-2 border-[#0A0A0A] bg-[#FF2A2A] text-white flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Normalized 0-100% Fixed Aspect-Ratio Canvas Stage */}
              <div
                ref={stageRef}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onPointerDown={() => setSelectedKey(null)}
                className="relative w-full max-w-[560px] mx-auto aspect-[4/5] bg-[#EAEAE3] border-2 border-[#0A0A0A] shadow-[4px_4px_0px_#0A0A0A] overflow-hidden select-none"
                style={{
                  backgroundImage:
                    "linear-gradient(to right, rgba(10,10,10,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(10,10,10,0.06) 1px, transparent 1px)",
                  backgroundSize: "10% 10%",
                }}
              >
                {items.length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="font-mono text-xs text-[#525252] uppercase">
                      [ADD GARMENTS TO ARRANGE]
                    </span>
                  </div>
                )}

                {items
                  .slice()
                  .sort((a, b) => a.zIndex - b.zIndex)
                  .map((it) => {
                    const isSelected = selectedKey === it.key;
                    return (
                      <div
                        key={it.key}
                        onPointerDown={(e) => handlePointerDown(e, it)}
                        className={`absolute w-[37.5%] aspect-square cursor-grab active:cursor-grabbing ${
                          isSelected ? "outline-2 outline-[#FF3B00] outline-dashed" : ""
                        }`}
                        style={{
                          left: `${it.posX}%`,
                          top: `${it.posY}%`,
                          zIndex: it.zIndex,
                          transform: `translate(-50%, -50%) scale(${it.scale})`,
                          touchAction: "none",
                        }}
                      >
                        <img
                          src={it.garment.activeImageUrl}
                          alt={it.garment.name}
                          draggable={false}
                          className="w-full h-full object-contain pointer-events-none"
                        />
                      </div>
                    );
                  })}
              </div>

              <p className="font-mono text-[10px] text-[#525252] uppercase text-center">
                DRAG ITEMS TO REPOSITION &bull; NORMALIZED 0–100% STAGE MATCHES SERVER PNG COMPOSITE
              </p>
            </div>
          )}
        </div>

        {/* Right: Metadata Panel */}
        <div className="lg:col-span-4 brutal-card p-4 bg-white space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-tight border-b-2 border-[#0A0A0A] pb-2">
            OUTFIT METADATA [{items.length} PIECES]
          </h2>

          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
              OUTFIT NAME
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rainy Studio Uniform"
              className="brutal-input w-full h-10 px-3 text-sm font-bold"
            />
          </div>

          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
              OCCASION
            </label>
            <select
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              className="brutal-input w-full h-10 px-2.5 font-mono text-xs font-bold uppercase"
            >
              {DEFAULT_OCCASIONS.map((occ) => (
                <option key={occ} value={occ}>
                  {occ}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1.5">
              SEASONS
            </label>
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
                      active ? "bg-[#FF3B00] text-[#0A0A0A]" : "bg-white"
                    }`}
                  >
                    {s.slice(0, 3)}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
              NOTES
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Styling notes, weather, accessories..."
              className="brutal-input w-full p-2.5 font-mono text-xs"
            />
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="brutal-btn-accent w-full h-11 text-xs flex items-center justify-center gap-1.5"
          >
            <Save className="w-4 h-4" />
            {saving ? "RENDERING PREVIEW..." : initialOutfit ? "UPDATE OUTFIT" : "SAVE & RENDER PREVIEW"}
          </button>
        </div>
      </div>

      {/* Garment Picker Drawer / Modal */}
      {pickerSlot && (
        <div
          className="fixed inset-0 z-50 bg-[#0A0A0A]/65 flex items-end lg:items-center justify-center p-0 lg:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPickerSlot(null);
          }}
        >
          <div className="w-full lg:max-w-3xl max-h-[82dvh] bg-[#F3F3EE] border-t-2 lg:border-2 border-[#0A0A0A] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 bg-white border-b-2 border-[#0A0A0A]">
              <div>
                <p className="font-mono text-[10px] text-[#525252] uppercase">SELECT GARMENT</p>
                <h3 className="text-sm font-bold uppercase">SLOT: {pickerSlot}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPickerSlot(null)}
                className="w-8 h-8 border-2 border-[#0A0A0A] bg-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 overflow-y-auto flex-1">
              {loadingCloset ? (
                <p className="font-mono text-xs p-4">LOADING CLOSET...</p>
              ) : pickerPool.length === 0 ? (
                <p className="font-mono text-xs p-4 text-[#525252]">
                  No garments available. Upload garments from the Closet first.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {pickerPool.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() =>
                        addGarmentToSlot(
                          g,
                          pickerSlot,
                          pickerSlot === "TOP" || pickerSlot === "OUTERWEAR" || pickerSlot === "ACCESSORY"
                        )
                      }
                      className="text-left border-2 border-[#0A0A0A] bg-white hover:border-[#FF3B00] transition-colors flex flex-col"
                    >
                      <div className="aspect-square bg-[#EAEAE3] border-b-2 border-[#0A0A0A] p-2 relative">
                        <img
                          src={g.activeImageUrl}
                          alt={g.name}
                          className="w-full h-full object-contain"
                        />
                        {g.category === pickerSlot && (
                          <span className="absolute top-1 left-1 px-1 py-0.5 bg-[#FF3B00] text-[#0A0A0A] border border-[#0A0A0A] font-mono text-[8px] font-bold">
                            MATCH
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <p className="font-mono text-[9px] text-[#525252] uppercase">{g.category}</p>
                        <p className="text-[11px] font-bold uppercase truncate">{g.name}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
