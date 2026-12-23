"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Copy, Layers, Trash2 } from "lucide-react";
import type { OutfitDTO } from "@/lib/domain/schemas";

export default function OutfitDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [outfit, setOutfit] = useState<OutfitDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/outfits/${params.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.outfit) setOutfit(data.outfit);
      })
      .finally(() => setLoading(false));
  }, [params.id]);

  const handleDuplicate = async () => {
    if (!outfit) return;
    setBusy(true);
    try {
      const res = await fetch("/api/outfits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `${outfit.name} (Copy)`,
          occasion: outfit.occasion,
          seasons: outfit.seasons,
          notes: outfit.notes,
          source: outfit.source,
          aiRationale: outfit.aiRationale,
          layoutMode: outfit.layoutMode,
          items: outfit.items.map((it) => ({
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
      if (res.ok) router.push(`/outfits/${data.outfit.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!outfit || !confirm(`Delete outfit "${outfit.name}"?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/outfits/${outfit.id}`, { method: "DELETE" });
      if (res.ok) router.push("/outfits");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="p-6 font-mono text-xs uppercase">LOADING OUTFIT...</div>;
  if (!outfit) {
    return (
      <div className="p-6 max-w-md mx-auto">
        <div className="brutal-card p-6 space-y-3">
          <h1 className="text-base font-bold uppercase">OUTFIT NOT FOUND</h1>
          <Link href="/outfits" className="brutal-btn h-9 px-3 inline-flex items-center gap-1.5 text-xs">
            <ArrowLeft className="w-3.5 h-3.5" /> BACK
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-3 lg:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#0A0A0A] pb-3">
        <Link href="/outfits" className="brutal-btn h-9 px-3 inline-flex items-center gap-1.5 text-xs">
          <ArrowLeft className="w-3.5 h-3.5" /> OUTFITS
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDuplicate()}
            className="brutal-btn h-9 px-3 flex items-center gap-1.5 text-xs"
          >
            <Copy className="w-3.5 h-3.5" /> DUPLICATE
          </button>
          <Link
            href={`/studio/${outfit.id}`}
            className="brutal-btn-accent h-9 px-3 inline-flex items-center gap-1.5 text-xs"
          >
            <Layers className="w-3.5 h-3.5" /> EDIT IN STUDIO
          </Link>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDelete()}
            className="brutal-btn h-9 px-2.5 bg-[#FF2A2A] text-white"
            aria-label="Delete outfit"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 brutal-card bg-[#EAEAE3] overflow-hidden">
          <div className="aspect-[4/5] p-3">
            {outfit.previewUrl ? (
              <img
                src={outfit.previewUrl}
                alt={outfit.name}
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-mono text-xs text-[#525252]">
                [NO PREVIEW RENDERED]
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-6 space-y-4">
          <div className="brutal-card bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 border-2 border-[#0A0A0A] bg-[#0A0A0A] text-[#F3F3EE] font-mono text-[10px] font-bold uppercase">
                {outfit.source.replace("_", " ")}
              </span>
              <span className="px-2 py-0.5 border-2 border-[#0A0A0A] bg-[#EAEAE3] font-mono text-[10px] font-bold uppercase">
                {outfit.layoutMode}
              </span>
              {outfit.occasion && (
                <span className="px-2 py-0.5 border-2 border-[#0A0A0A] bg-white font-mono text-[10px] font-bold uppercase">
                  {outfit.occasion}
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold uppercase tracking-tight">{outfit.name}</h1>

            <p className="font-mono text-xs text-[#525252] uppercase">
              SEASONS: {outfit.seasons.join(" / ") || "ALL"}
            </p>

            {outfit.aiRationale && (
              <div className="border-2 border-[#0A0A0A] bg-[#FFD600] p-3 font-mono text-xs leading-relaxed">
                <strong>STYLING RATIONALE:</strong> {outfit.aiRationale}
              </div>
            )}

            {outfit.notes && (
              <p className="font-mono text-xs text-[#0A0A0A] border-t border-[#0A0A0A]/20 pt-3">
                {outfit.notes}
              </p>
            )}
          </div>

          <div className="brutal-card bg-white p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase border-b-2 border-[#0A0A0A] pb-2">
              INCLUDED GARMENTS [{outfit.items.length}]
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {outfit.items.map((it) => (
                <Link
                  key={it.id}
                  href={`/garments/${it.garmentId}`}
                  className="border-2 border-[#0A0A0A] bg-white hover:border-[#FF3B00] transition-colors"
                >
                  <div className="aspect-square bg-[#EAEAE3] border-b-2 border-[#0A0A0A] p-2">
                    <img
                      src={it.garment.processedImageUrl ?? it.garment.originalImageUrl}
                      alt={it.garment.name}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="p-2">
                    <p className="font-mono text-[9px] text-[#525252] uppercase">{it.slot}</p>
                    <p className="text-[11px] font-bold uppercase truncate">{it.garment.name}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
