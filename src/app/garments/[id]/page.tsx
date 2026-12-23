"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Check,
  Coins,
  Layers,
  Save,
  Sparkles,
  Tag,
  Trash2,
} from "lucide-react";
import {
  dispatchAuthStatusUpdated,
  dispatchOpenCreditsModal,
  type AuthStatusPayload,
} from "@/components/shell/AppShell";
import { STUDIO_DRAFT_KEY } from "@/components/studio/OutfitStudio";
import { runPuterStudioRemake } from "@/lib/client-ai/puterRemake";
import { CANONICAL_COLORS, getCanonicalHex } from "@/lib/domain/colors";
import {
  ASSET_TIER_LABELS,
  CATEGORY_LABELS,
  FORMALITIES,
  FORMALITY_LABELS,
  GARMENT_CATEGORIES,
  MAX_HINT_LENGTH,
  SEASONS,
  STATUS_COLORS,
  type AssetTier,
  type ProcessingStatus,
} from "@/lib/domain/constants";
import type { GarmentDTO } from "@/lib/domain/schemas";

interface LinkedOutfit {
  id: string;
  name: string;
  previewUrl: string | null;
  occasion: string | null;
  source: string;
}

type AssetViewTab = "STUDIO" | "CUTOUT" | "ORIGINAL";

export default function GarmentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;

  const [garment, setGarment] = useState<GarmentDTO | null>(null);
  const [linkedOutfits, setLinkedOutfits] = useState<LinkedOutfit[]>([]);
  const [authStatus, setAuthStatus] = useState<AuthStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewTab, setViewTab] = useState<AssetViewTab>("CUTOUT");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Editable form state
  const [name, setName] = useState("");
  const [category, setCategory] = useState("TOP");
  const [subcategory, setSubcategory] = useState("");
  const [primaryColor, setPrimaryColor] = useState("BLACK");
  const [seasons, setSeasons] = useState<string[]>([]);
  const [formality, setFormality] = useState("CASUAL");
  const [material, setMaterial] = useState("");
  const [brand, setBrand] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [notes, setNotes] = useState("");

  // Tier 2 AI Studio Remake + Tagging state
  const [hint, setHint] = useState("");
  const [remaking, setRemaking] = useState(false);
  const [remakeStatus, setRemakeStatus] = useState<string | null>(null);
  const [tagging, setTagging] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const hydrateForm = (g: GarmentDTO) => {
    setName(g.name);
    setCategory(g.category);
    setSubcategory(g.subcategory ?? "");
    setPrimaryColor(g.primaryColor);
    setSeasons(g.seasons);
    setFormality(g.formality);
    setMaterial(g.material ?? "");
    setBrand(g.brand ?? "");
    setTagsText(g.tags.join(", "));
    setNotes(g.notes ?? "");

    if (g.activeImageUrl === g.studioImageUrl && g.studioImageUrl) setViewTab("STUDIO");
    else if (g.activeImageUrl === g.cutoutImageUrl && g.cutoutImageUrl) setViewTab("CUTOUT");
    else setViewTab("ORIGINAL");
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch(`/api/garments/${id}`, { cache: "no-store" }),
      fetch("/api/auth/status", { cache: "no-store" }),
    ])
      .then(async ([gRes, aRes]) => {
        if (!active) return;
        if (aRes.ok) {
          setAuthStatus((await aRes.json()) as AuthStatusPayload);
        }
        if (!gRes.ok) {
          setError("Garment not found.");
          setGarment(null);
          return;
        }
        const data = await gRes.json();
        if (!active) return;
        setGarment(data.garment);
        setLinkedOutfits(data.outfits ?? []);
        hydrateForm(data.garment);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const isProcessing =
    garment &&
    (garment.processingStatus === "QUEUED" ||
      garment.processingStatus === "TAGGING" ||
      garment.processingStatus === "REMAKING");

  useEffect(() => {
    if (!isProcessing) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/garments/${id}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        setGarment(data.garment);
        setLinkedOutfits(data.outfits ?? []);
        if (data.garment.processingStatus === "READY") {
          hydrateForm(data.garment);
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [isProcessing, id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);

    const parsedTags = tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      const res = await fetch(`/api/garments/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          category,
          subcategory: subcategory.trim() || null,
          primaryColor,
          colorHex: getCanonicalHex(primaryColor),
          seasons: seasons.length > 0 ? seasons : ["SPRING", "AUTUMN"],
          formality,
          material: material.trim() || null,
          brand: brand.trim() || null,
          tags: parsedTags,
          notes: notes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not save changes.");
        return;
      }
      setGarment(data.garment);
      hydrateForm(data.garment);
      setMessage("SAVED METADATA CHANGES.");
    } finally {
      setSaving(false);
    }
  };

  const handleSetActiveAsset = async (asset: AssetViewTab) => {
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/garments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activeAsset: asset }),
    });
    const data = await res.json();
    if (res.ok) {
      setGarment(data.garment);
      setViewTab(asset);
      setMessage(`ACTIVE DISPLAY ASSET SET TO ${asset}.`);
    }
  };

  // Mode A: Puter.js Client-Side AI Studio Steam & Remake ($0 server cost)
  const handlePuterRemake = async () => {
    if (!garment) return;
    setRemaking(true);
    setError(null);
    setMessage(null);
    setRemakeStatus("INITIALIZING PUTER.JS...");
    try {
      const studioBlob = await runPuterStudioRemake({
        originalImageUrl: garment.originalImageUrl,
        category: garment.category,
        hint: hint.trim() ? hint.trim().slice(0, MAX_HINT_LENGTH) : undefined,
        preferredModel: authStatus?.puterImageModel,
        onStatus: setRemakeStatus,
      });

      setRemakeStatus("SAVING STUDIO PNG TO CLOSET...");
      const fd = new FormData();
      fd.append("file", new File([studioBlob], `${garment.id}-studio.png`, { type: "image/png" }));
      const res = await fetch(`/api/garments/${id}/studio-asset`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save Puter studio asset.");
      }
      setGarment(data.garment);
      setViewTab("STUDIO");
      setMessage("AI STUDIO STEAM & REMAKE COMPLETE (0 CREDITS USED VIA PUTER).");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Puter AI Studio Remake failed.");
    } finally {
      setRemaking(false);
      setRemakeStatus(null);
    }
  };

  // Mode B: Monetized Credits Server-Side AI Studio Steam & Remake
  const handleCreditsRemake = async () => {
    if (!garment) return;
    setRemaking(true);
    setError(null);
    setMessage(null);
    setRemakeStatus("RESERVING 1 CREDIT & GENERATING STUDIO ASSET...");
    try {
      const res = await fetch(`/api/garments/${id}/studio-remake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hint: hint.trim() ? hint.trim().slice(0, MAX_HINT_LENGTH) : undefined,
        }),
      });
      const data = await res.json();
      if (res.status === 402 && data.code === "INSUFFICIENT_CREDITS") {
        setError("You have 0 Studio Credits remaining. Purchase a pack to continue.");
        dispatchOpenCreditsModal();
        dispatchAuthStatusUpdated();
        return;
      }
      if (!res.ok) {
        setError(
          data.refunded
            ? `${data.error} (Your credit was automatically refunded.)`
            : data.error || "Studio remake failed."
        );
        dispatchAuthStatusUpdated();
        return;
      }
      setGarment(data.garment);
      setViewTab("STUDIO");
      dispatchAuthStatusUpdated();
      setMessage(`AI STUDIO REMAKE COMPLETE (${data.provider}). BALANCE: ${data.creditBalance} CR.`);
    } catch {
      setError("Network error running AI Studio Remake.");
    } finally {
      setRemaking(false);
      setRemakeStatus(null);
    }
  };

  const handleRetag = async () => {
    setTagging(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/garments/${id}/tag`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Auto-tagging failed.");
        return;
      }
      setGarment(data.garment);
      hydrateForm(data.garment);
      setMessage("AI AUTO-TAGGING COMPLETE.");
    } finally {
      setTagging(false);
    }
  };

  const handleUseInStudio = () => {
    if (!garment) return;
    sessionStorage.setItem(
      STUDIO_DRAFT_KEY,
      JSON.stringify({
        name: `${garment.name} Look`,
        layoutMode: "SLOTS",
        items: [
          {
            garmentId: garment.id,
            slot: garment.category,
            posX: 50,
            posY: 45,
            scale: 1,
            zIndex: 2,
            garment,
          },
        ],
      })
    );
    router.push("/studio");
  };

  const handleToggleArchive = async () => {
    if (!garment) return;
    setError(null);
    const res = await fetch(`/api/garments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isArchived: !garment.isArchived }),
    });
    const data = await res.json();
    if (res.ok) {
      setGarment(data.garment);
      setMessage(data.garment.isArchived ? "GARMENT ARCHIVED." : "GARMENT RESTORED TO CLOSET.");
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/garments/${id}`, { method: "DELETE" });
      if (res.ok) {
        router.push("/");
        router.refresh();
      } else {
        const data = await res.json();
        setError(data.error || "Delete failed.");
        setDeleteConfirmOpen(false);
      }
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return <div className="p-6 font-mono text-xs uppercase">LOADING GARMENT...</div>;
  }

  if (!garment) {
    return (
      <div className="p-6 max-w-lg mx-auto">
        <div className="brutal-card p-6 space-y-4">
          <h1 className="text-lg font-bold uppercase">GARMENT NOT FOUND</h1>
          <Link href="/" className="brutal-btn inline-flex items-center gap-2 h-11 px-4 text-xs">
            <ArrowLeft className="w-4 h-4" /> BACK TO CLOSET
          </Link>
        </div>
      </div>
    );
  }

  const statusInfo =
    STATUS_COLORS[garment.processingStatus as ProcessingStatus] ?? STATUS_COLORS.READY;
  const remakeMode = authStatus?.remakeMode ?? "puter";
  const creditBalance = authStatus?.user?.creditBalance ?? 0;

  const displayedUrl =
    viewTab === "STUDIO" && garment.studioImageUrl
      ? garment.studioImageUrl
      : viewTab === "CUTOUT" && garment.cutoutImageUrl
      ? garment.cutoutImageUrl
      : garment.originalImageUrl;

  const isCurrentTabActive = displayedUrl === garment.activeImageUrl;

  return (
    <div className="max-w-6xl mx-auto p-3 lg:p-6 space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#0A0A0A] pb-3">
        <Link href="/" className="brutal-btn h-10 px-3 inline-flex items-center gap-1.5 text-xs">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>CLOSET</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2 py-1 border-2 border-[#0A0A0A] bg-[#EAEAE3] font-mono text-[10px] font-bold uppercase">
            {ASSET_TIER_LABELS[garment.assetTier as AssetTier] ?? garment.assetTier}
          </span>
          <span
            className={`px-2 py-1 border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase ${
              isProcessing ? "animate-status-pulse" : ""
            }`}
            style={{ backgroundColor: statusInfo.bg, color: statusInfo.fg }}
          >
            {statusInfo.label}
          </span>
        </div>
      </div>

      {/* Alerts */}
      {garment.processingError && (
        <div className="border-2 border-[#0A0A0A] bg-[#FFD600] text-[#0A0A0A] p-3 flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-mono text-xs font-bold uppercase">PIPELINE NOTICE</p>
            <p className="font-mono text-xs">{garment.processingError}</p>
          </div>
        </div>
      )}
      {error && (
        <div className="border-2 border-[#0A0A0A] bg-[#FF2A2A] text-white px-3 py-2 font-mono text-xs uppercase">
          {error}
        </div>
      )}
      {message && (
        <div className="border-2 border-[#0A0A0A] bg-[#00C853] text-[#0A0A0A] px-3 py-2 font-mono text-xs font-bold uppercase">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: 3-Way Asset Viewer + Dual-Mode AI Studio Remake */}
        <div className="lg:col-span-5 space-y-4">
          <div className="brutal-card overflow-hidden">
            {/* 3-Way Asset Toggle */}
            <div className="grid grid-cols-3 border-b-2 border-[#0A0A0A]">
              {(
                [
                  { key: "ORIGINAL", label: "ORIGINAL", available: true },
                  { key: "CUTOUT", label: "FREE CUTOUT", available: Boolean(garment.cutoutImageUrl) },
                  { key: "STUDIO", label: "AI STUDIO", available: Boolean(garment.studioImageUrl) },
                ] as const
              ).map((tab, idx) => (
                <button
                  key={tab.key}
                  type="button"
                  disabled={!tab.available}
                  onClick={() => setViewTab(tab.key)}
                  className={`h-11 font-mono text-[10px] font-bold uppercase ${
                    idx < 2 ? "border-r-2 border-[#0A0A0A]" : ""
                  } ${
                    viewTab === tab.key
                      ? "bg-[#0A0A0A] text-[#F3F3EE]"
                      : "bg-white hover:bg-[#EAEAE3] disabled:opacity-35"
                  }`}
                >
                  [{tab.label}]
                </button>
              ))}
            </div>

            <div className="aspect-square bg-[#EAEAE3] p-4 flex items-center justify-center relative">
              <img
                src={displayedUrl}
                alt={garment.name}
                className="w-full h-full object-contain"
              />
              {!isCurrentTabActive && (
                <button
                  type="button"
                  onClick={() => void handleSetActiveAsset(viewTab)}
                  className="absolute bottom-2.5 right-2.5 brutal-btn h-8 px-2.5 font-mono text-[10px] flex items-center gap-1"
                >
                  <Check className="w-3 h-3" /> SET ACTIVE
                </button>
              )}
              {isCurrentTabActive && (
                <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 border border-[#0A0A0A] bg-[#00C853] font-mono text-[9px] font-bold uppercase">
                  ACTIVE TILE
                </span>
              )}
            </div>
          </div>

          {/* Tier 2: Dual-Mode AI Studio Steam & Remake Box */}
          <div className="brutal-card p-4 space-y-3 bg-white">
            <div className="flex items-center justify-between border-b-2 border-[#0A0A0A] pb-2">
              <h2 className="text-xs font-bold uppercase tracking-tight">
                AI STUDIO STEAM &amp; REMAKE
              </h2>
              <span className="font-mono text-[10px] text-[#525252]">
                {hint.length}/{MAX_HINT_LENGTH}
              </span>
            </div>

            <div>
              <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                OPTIONAL CORRECTIVE HINT
              </label>
              <input
                type="text"
                maxLength={MAX_HINT_LENGTH}
                value={hint}
                onChange={(e) => setHint(e.target.value.slice(0, MAX_HINT_LENGTH))}
                placeholder='e.g. "keep collar flat, remove hanger"'
                className="brutal-input w-full h-10 px-2.5 font-mono text-xs"
              />
            </div>

            {(remakeMode === "puter" || remakeMode === "hybrid") && (
              <div className="space-y-2">
                <p className="font-mono text-[10px] text-[#525252] leading-relaxed bg-[#F3F3EE] border border-[#0A0A0A]/30 p-2">
                  Powered by your Puter account (0 credits used). Sign in to Puter when prompted.
                </p>
                <button
                  type="button"
                  disabled={remaking || Boolean(isProcessing)}
                  onClick={() => void handlePuterRemake()}
                  className="brutal-btn-accent w-full min-h-[44px] px-3 text-xs flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {remaking
                      ? remakeStatus || "REMAKING..."
                      : remakeMode === "hybrid"
                      ? "[✦ AI STUDIO REMAKE — FREE VIA PUTER]"
                      : "[✦ AI STUDIO STEAM & REMAKE]"}
                  </span>
                </button>
              </div>
            )}

            {(remakeMode === "credits" || remakeMode === "hybrid") && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={remaking || Boolean(isProcessing)}
                  onClick={() => void handleCreditsRemake()}
                  className={
                    remakeMode === "credits"
                      ? "brutal-btn-accent w-full min-h-[44px] px-3 text-xs flex items-center justify-center gap-1.5"
                      : "brutal-btn w-full min-h-[44px] px-3 text-xs flex items-center justify-center gap-1.5"
                  }
                >
                  <Coins className="w-4 h-4" />
                  <span>
                    {remaking
                      ? remakeStatus || "REMAKING..."
                      : `[✦ AI STUDIO REMAKE — 1 CREDIT (BAL: ${String(creditBalance).padStart(2, "0")})]`}
                  </span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={tagging || remaking}
                onClick={() => void handleRetag()}
                className="brutal-btn min-h-[44px] px-2 text-[11px] flex items-center justify-center gap-1.5"
              >
                <Tag className="w-3.5 h-3.5" />
                {tagging ? "TAGGING..." : "[RE-TAG]"}
              </button>
              <button
                type="button"
                onClick={handleUseInStudio}
                className="brutal-btn min-h-[44px] px-2 text-[11px] flex items-center justify-center gap-1.5"
              >
                <Layers className="w-3.5 h-3.5" />
                USE IN STUDIO
              </button>
            </div>
          </div>

          {/* Lifecycle Controls */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void handleToggleArchive()}
              className="brutal-btn min-h-[44px] text-xs flex items-center justify-center gap-1.5"
            >
              <Archive className="w-3.5 h-3.5" />
              {garment.isArchived ? "UNARCHIVE" : "ARCHIVE"}
            </button>
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(true)}
              className="brutal-btn min-h-[44px] text-xs flex items-center justify-center gap-1.5 bg-[#FF2A2A] text-white"
            >
              <Trash2 className="w-3.5 h-3.5" />
              DELETE
            </button>
          </div>
        </div>

        {/* Right: Metadata Form & Linked Outfits */}
        <div className="lg:col-span-7 space-y-5">
          <form onSubmit={handleSave} className="brutal-card p-4 lg:p-5 space-y-4 bg-white">
            <div className="flex items-center justify-between border-b-2 border-[#0A0A0A] pb-2.5">
              <h1 className="text-base font-bold uppercase tracking-tight">GARMENT SPECIFICATIONS</h1>
              <button
                type="submit"
                disabled={saving}
                className="brutal-btn-accent h-10 px-4 text-xs flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "SAVING..." : "SAVE"}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  NAME
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="brutal-input w-full h-11 px-3 text-sm font-bold"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  CATEGORY
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="brutal-input w-full h-11 px-2.5 font-mono text-xs font-bold uppercase"
                >
                  {GARMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  SUBCATEGORY
                </label>
                <input
                  type="text"
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  placeholder="e.g. Heavyweight Hoodie"
                  className="brutal-input w-full h-11 px-3 font-mono text-xs"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  FORMALITY
                </label>
                <select
                  value={formality}
                  onChange={(e) => setFormality(e.target.value)}
                  className="brutal-input w-full h-11 px-2.5 font-mono text-xs font-bold uppercase"
                >
                  {FORMALITIES.map((f) => (
                    <option key={f} value={f}>
                      {FORMALITY_LABELS[f]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  MATERIAL
                </label>
                <input
                  type="text"
                  value={material}
                  onChange={(e) => setMaterial(e.target.value)}
                  placeholder="e.g. 100% Cotton"
                  className="brutal-input w-full h-11 px-3 font-mono text-xs"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  BRAND
                </label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="Optional"
                  className="brutal-input w-full h-11 px-3 font-mono text-xs"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  TAGS (COMMA-SEPARATED)
                </label>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="boxy, vintage, rain"
                  className="brutal-input w-full h-11 px-3 font-mono text-xs"
                />
              </div>

              {/* Canonical 17-Color Swatch Picker */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-mono text-[10px] font-bold uppercase text-[#525252]">
                    PRIMARY COLOR
                  </label>
                  <span className="font-mono text-[11px] font-bold uppercase flex items-center gap-1.5">
                    <span
                      className="inline-block w-3 h-3 border border-[#0A0A0A]"
                      style={{ backgroundColor: getCanonicalHex(primaryColor) }}
                    />
                    {primaryColor}
                  </span>
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5">
                  {CANONICAL_COLORS.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      title={c.label}
                      onClick={() => setPrimaryColor(c.name)}
                      className={`aspect-square border-2 ${
                        primaryColor === c.name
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
                  ))}
                </div>
              </div>

              {/* Seasons */}
              <div className="sm:col-span-2">
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1.5">
                  SEASONS
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {SEASONS.map((s) => {
                    const active = seasons.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() =>
                          setSeasons(active ? seasons.filter((x) => x !== s) : [...seasons, s])
                        }
                        className={`h-10 border-2 border-[#0A0A0A] font-mono text-xs font-bold uppercase ${
                          active ? "bg-[#FF3B00] text-[#0A0A0A]" : "bg-white hover:bg-[#EAEAE3]"
                        }`}
                      >
                        {s}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  NOTES
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Fit details, care instructions, styling ideas..."
                  className="brutal-input w-full p-2.5 font-mono text-xs"
                />
              </div>
            </div>
          </form>

          {/* Used in Outfits */}
          <div className="brutal-card p-4 bg-white space-y-3">
            <div className="flex items-center justify-between border-b-2 border-[#0A0A0A] pb-2">
              <h2 className="text-xs font-bold uppercase tracking-tight">USED IN OUTFITS</h2>
              <span className="font-mono text-[10px] text-[#525252]">
                [{String(linkedOutfits.length).padStart(2, "0")}]
              </span>
            </div>
            {linkedOutfits.length === 0 ? (
              <p className="font-mono text-xs text-[#525252]">
                Not part of any saved outfit yet.{" "}
                <button
                  type="button"
                  onClick={handleUseInStudio}
                  className="underline text-[#0A0A0A] font-bold"
                >
                  Open in Outfit Studio
                </button>
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {linkedOutfits.map((outfit) => (
                  <Link
                    key={outfit.id}
                    href={`/outfits/${outfit.id}`}
                    className="border-2 border-[#0A0A0A] bg-[#EAEAE3] hover:bg-white transition-colors"
                  >
                    <div className="aspect-square p-2">
                      {outfit.previewUrl ? (
                        <img
                          src={outfit.previewUrl}
                          alt={outfit.name}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center font-mono text-[10px] text-[#525252]">
                          NO PREVIEW
                        </div>
                      )}
                    </div>
                    <div className="p-2 border-t-2 border-[#0A0A0A] bg-white">
                      <p className="text-xs font-bold uppercase truncate">{outfit.name}</p>
                      <p className="font-mono text-[9px] text-[#525252] uppercase">
                        {outfit.occasion || outfit.source}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Permanent Delete Confirmation Modal */}
      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-[#0A0A0A]/70 flex items-center justify-center p-4">
          <div className="brutal-card max-w-md w-full p-5 bg-white space-y-4">
            <h2 className="text-base font-bold uppercase tracking-tight">PERMANENTLY DELETE GARMENT?</h2>
            <p className="font-mono text-xs text-[#525252] leading-relaxed">
              This removes <strong>{garment.name}</strong> and all stored original, cutout, and AI
              studio image files. This action cannot be undone.
            </p>
            {linkedOutfits.length > 0 && (
              <div className="border-2 border-[#0A0A0A] bg-[#FFD600] p-3 font-mono text-xs font-bold">
                WARNING: This garment appears in {linkedOutfits.length} saved outfit
                {linkedOutfits.length === 1 ? "" : "s"}. Their thumbnails will be automatically
                updated.
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                disabled={deleting}
                className="brutal-btn h-11 text-xs"
              >
                CANCEL
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={deleting}
                className="brutal-btn h-11 text-xs bg-[#FF2A2A] text-white"
              >
                {deleting ? "DELETING..." : "CONFIRM DELETE"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
