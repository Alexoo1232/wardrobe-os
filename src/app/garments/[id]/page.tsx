"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  RefreshCw,
  Save,
  Sparkles,
  Tag,
  Trash2,
} from "lucide-react";
import { CANONICAL_COLORS, getCanonicalHex } from "@/lib/domain/colors";
import {
  CATEGORY_LABELS,
  FORMALITIES,
  FORMALITY_LABELS,
  GARMENT_CATEGORIES,
  MAX_HINT_LENGTH,
  SEASONS,
  STATUS_COLORS,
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

export default function GarmentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;

  const [garment, setGarment] = useState<GarmentDTO | null>(null);
  const [linkedOutfits, setLinkedOutfits] = useState<LinkedOutfit[]>([]);
  const [loading, setLoading] = useState(true);
  const [imageMode, setImageMode] = useState<"studio" | "original">("studio");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Editable form state
  const [name, setName] = useState("");
  const [category, setCategory] = useState("TOP");
  const [subcategory, setSubcategory] = useState("");
  const [primaryColor, setPrimaryColor] = useState("Black");
  const [seasons, setSeasons] = useState<string[]>([]);
  const [formality, setFormality] = useState("CASUAL");
  const [material, setMaterial] = useState("");
  const [brand, setBrand] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [notes, setNotes] = useState("");

  // AI Re-process state
  const [hint, setHint] = useState("");
  const [reprocessing, setReprocessing] = useState(false);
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
  };

  const loadGarment = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch(`/api/garments/${id}`, { cache: "no-store" });
        if (!res.ok) {
          setError("Garment not found.");
          setGarment(null);
          return;
        }
        const data = await res.json();
        setGarment(data.garment);
        setLinkedOutfits(data.outfits ?? []);
        if (!silent) hydrateForm(data.garment);
      } catch {
        // Ignore transient network errors
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id]
  );

  useEffect(() => {
    void loadGarment(false);
  }, [loadGarment]);

  const isProcessing =
    garment &&
    (garment.processingStatus === "QUEUED" ||
      garment.processingStatus === "NORMALIZING" ||
      garment.processingStatus === "TAGGING");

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

  const handleReprocess = async (mode: "FULL" | "NORMALIZE_ONLY" | "TAG_ONLY") => {
    setReprocessing(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/garments/${id}/reprocess`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          hint: mode !== "TAG_ONLY" && hint.trim() ? hint.trim().slice(0, MAX_HINT_LENGTH) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to enqueue job.");
        return;
      }
      setGarment(data.garment);
      setMessage(`QUEUED ${mode.replace("_", " ")} JOB.`);
    } finally {
      setReprocessing(false);
    }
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
          <Link href="/" className="brutal-btn inline-flex items-center gap-2 h-9 px-3 text-xs">
            <ArrowLeft className="w-4 h-4" /> BACK TO CLOSET
          </Link>
        </div>
      </div>
    );
  }

  const statusInfo = STATUS_COLORS[garment.processingStatus as ProcessingStatus] ?? STATUS_COLORS.READY;
  const shownImage =
    imageMode === "studio" && garment.processedImageUrl
      ? garment.processedImageUrl
      : garment.originalImageUrl;

  return (
    <div className="max-w-6xl mx-auto p-3 lg:p-6 space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#0A0A0A] pb-3">
        <Link href="/" className="brutal-btn h-9 px-3 inline-flex items-center gap-1.5 text-xs">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>CLOSET</span>
        </Link>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-[#525252]">ID: {garment.id.slice(0, 10)}</span>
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

      {/* Status / Error Banners */}
      {garment.processingStatus === "FAILED" && garment.processingError && (
        <div className="border-2 border-[#0A0A0A] bg-[#FF2A2A] text-white p-3 flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-mono text-xs font-bold uppercase">PROCESSING FAILED</p>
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
        {/* Left: Studio / Original Image Viewer + AI Controls */}
        <div className="lg:col-span-5 space-y-4">
          <div className="brutal-card overflow-hidden">
            {/* Toggle Bar */}
            <div className="grid grid-cols-2 border-b-2 border-[#0A0A0A]">
              <button
                type="button"
                onClick={() => setImageMode("studio")}
                disabled={!garment.processedImageUrl}
                className={`h-10 font-mono text-xs font-bold uppercase border-r-2 border-[#0A0A0A] ${
                  imageMode === "studio" && garment.processedImageUrl
                    ? "bg-[#0A0A0A] text-[#F3F3EE]"
                    : "bg-white disabled:opacity-40"
                }`}
              >
                [STUDIO CUTOUT]
              </button>
              <button
                type="button"
                onClick={() => setImageMode("original")}
                className={`h-10 font-mono text-xs font-bold uppercase ${
                  imageMode === "original" || !garment.processedImageUrl
                    ? "bg-[#0A0A0A] text-[#F3F3EE]"
                    : "bg-white"
                }`}
              >
                [ORIGINAL PHOTO]
              </button>
            </div>

            <div className="aspect-[4/5] bg-[#EAEAE3] p-4 flex items-center justify-center">
              <img
                src={shownImage}
                alt={garment.name}
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          {/* AI Re-Process Box */}
          <div className="brutal-card p-4 space-y-3 bg-white">
            <div className="flex items-center justify-between border-b-2 border-[#0A0A0A] pb-2">
              <h2 className="text-xs font-bold uppercase tracking-tight">AI STUDIO PIPELINE</h2>
              <span className="font-mono text-[10px] text-[#525252]">
                {hint.length}/{MAX_HINT_LENGTH}
              </span>
            </div>

            <div>
              <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                OPTIONAL RE-NORMALIZE HINT
              </label>
              <input
                type="text"
                maxLength={MAX_HINT_LENGTH}
                value={hint}
                onChange={(e) => setHint(e.target.value.slice(0, MAX_HINT_LENGTH))}
                placeholder='e.g. "keep sleeves flat, remove hanger"'
                className="brutal-input w-full h-9 px-2.5 font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={reprocessing || Boolean(isProcessing)}
                onClick={() => void handleReprocess("NORMALIZE_ONLY")}
                className="brutal-btn h-9 px-2 text-[11px] flex items-center justify-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5" />
                RE-NORMALIZE
              </button>
              <button
                type="button"
                disabled={reprocessing || Boolean(isProcessing)}
                onClick={() => void handleReprocess("TAG_ONLY")}
                className="brutal-btn h-9 px-2 text-[11px] flex items-center justify-center gap-1"
              >
                <Tag className="w-3.5 h-3.5" />
                RE-TAG
              </button>
            </div>
            <button
              type="button"
              disabled={reprocessing || Boolean(isProcessing)}
              onClick={() => void handleReprocess("FULL")}
              className="brutal-btn-accent w-full h-9 text-xs flex items-center justify-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isProcessing ? "animate-spin" : ""}`} />
              RE-RUN FULL PIPELINE
            </button>
          </div>

          {/* Lifecycle Controls */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void handleToggleArchive()}
              className="brutal-btn h-10 text-xs flex items-center justify-center gap-1.5"
            >
              <Archive className="w-3.5 h-3.5" />
              {garment.isArchived ? "UNARCHIVE" : "ARCHIVE"}
            </button>
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(true)}
              className="brutal-btn h-10 text-xs flex items-center justify-center gap-1.5 bg-[#FF2A2A] text-white"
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
                className="brutal-btn-accent h-8 px-3 text-xs flex items-center gap-1.5"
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
                  className="brutal-input w-full h-10 px-3 text-sm font-bold"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  CATEGORY
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="brutal-input w-full h-10 px-2.5 font-mono text-xs font-bold uppercase"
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
                  className="brutal-input w-full h-10 px-3 font-mono text-xs"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                  FORMALITY
                </label>
                <select
                  value={formality}
                  onChange={(e) => setFormality(e.target.value)}
                  className="brutal-input w-full h-10 px-2.5 font-mono text-xs font-bold uppercase"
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
                  className="brutal-input w-full h-10 px-3 font-mono text-xs"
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
                  className="brutal-input w-full h-10 px-3 font-mono text-xs"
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
                  className="brutal-input w-full h-10 px-3 font-mono text-xs"
                />
              </div>

              {/* Canonical Color Picker */}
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
                <div className="grid grid-cols-8 sm:grid-cols-16 gap-1.5">
                  {CANONICAL_COLORS.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      title={c.name}
                      onClick={() => setPrimaryColor(c.name)}
                      className={`aspect-square border-2 ${
                        primaryColor === c.name
                          ? "border-[#FF3B00] scale-110 shadow-[2px_2px_0px_#0A0A0A]"
                          : "border-[#0A0A0A]"
                      }`}
                      style={{ backgroundColor: c.hex }}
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
                          setSeasons(
                            active ? seasons.filter((x) => x !== s) : [...seasons, s]
                          )
                        }
                        className={`h-9 border-2 border-[#0A0A0A] font-mono text-xs font-bold uppercase ${
                          active ? "bg-[#FF3B00] text-[#0A0A0A]" : "bg-white hover:bg-[#EAEAE3]"
                        }`}
                      >
                        {s}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Notes */}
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
                <Link href="/studio" className="underline text-[#0A0A0A] font-bold">
                  Open Studio
                </Link>
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {linkedOutfits.map((outfit) => (
                  <Link
                    key={outfit.id}
                    href={`/outfits/${outfit.id}`}
                    className="border-2 border-[#0A0A0A] bg-[#EAEAE3] hover:bg-white transition-colors"
                  >
                    <div className="aspect-[4/5] p-2">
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

      {/* Permanent Delete Confirmation Modal with Affected Outfit Count */}
      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-[#0A0A0A]/70 flex items-center justify-center p-4">
          <div className="brutal-card max-w-md w-full p-5 bg-white space-y-4">
            <h2 className="text-base font-bold uppercase tracking-tight">PERMANENTLY DELETE GARMENT?</h2>
            <p className="font-mono text-xs text-[#525252] leading-relaxed">
              This removes <strong>{garment.name}</strong> and its stored original &amp; studio image files
              from disk. This action cannot be undone.
            </p>
            {linkedOutfits.length > 0 && (
              <div className="border-2 border-[#0A0A0A] bg-[#FFD600] p-3 font-mono text-xs font-bold">
                WARNING: This garment appears in {linkedOutfits.length} saved outfit
                {linkedOutfits.length === 1 ? "" : "s"}. Their thumbnails will be automatically updated.
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                disabled={deleting}
                className="brutal-btn h-10 text-xs"
              >
                CANCEL
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={deleting}
                className="brutal-btn h-10 text-xs bg-[#FF2A2A] text-white"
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
