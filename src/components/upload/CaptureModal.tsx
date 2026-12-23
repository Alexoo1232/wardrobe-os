"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, Cpu, Images, RefreshCw, Upload, X } from "lucide-react";
import { getClientCutoutEngine } from "@/lib/client-ai/rembgWebgpuEngine";
import type { CutoutProgress } from "@/lib/client-ai/types";
import { MAX_BATCH_FILES, MAX_UPLOAD_BYTES } from "@/lib/domain/constants";

interface QueueItemState {
  id: string;
  file: File;
  status: "PENDING" | "CUTTING" | "UPLOADING" | "DONE" | "FAILED";
  badge?: string;
  error?: string;
}

interface CaptureModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded: () => void;
}

export function CaptureModal({ open, onClose, onUploaded }: CaptureModalProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [dragActive, setDragActive] = useState(false);
  const [hardwareLabel, setHardwareLabel] = useState("ENGINE: DETECTING...");
  const [modelProgress, setModelProgress] = useState<CutoutProgress | null>(null);
  const [normalizeTone, setNormalizeTone] = useState(false);
  const [autoTag, setAutoTag] = useState(true);
  const [queue, setQueue] = useState<QueueItemState[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let unsub: (() => void) | undefined;
    const engine = getClientCutoutEngine();
    void engine.getHardwareLabel().then(setHardwareLabel);
    void engine.subscribe((p) => setModelProgress(p)).then((u) => {
      unsub = u;
    });
    return () => {
      unsub?.();
    };
  }, [open]);

  if (!open) return null;

  const uploadSingleItem = async (item: QueueItemState): Promise<void> => {
    if (item.file.size > MAX_UPLOAD_BYTES) {
      throw new Error("Exceeds 15 MB file size limit.");
    }

    setQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: "CUTTING", error: undefined } : q))
    );

    const engine = getClientCutoutEngine();
    const cutoutResult = await engine.processFile(item.file, { normalizeTone });

    setQueue((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? {
              ...q,
              status: "UPLOADING",
              badge: cutoutResult.rawHeic
                ? "RAW HEIC"
                : cutoutResult.assetTier === "FREE_CUTOUT"
                ? "FREE CUTOUT"
                : "RAW",
            }
          : q
      )
    );

    // Check whether storage uses direct-to-R2/S3 presigned URLs
    const origType =
      cutoutResult.originalBlob.type && cutoutResult.originalBlob.type.startsWith("image/")
        ? cutoutResult.originalBlob.type
        : "image/jpeg";
    const presignRes = await fetch("/api/uploads/presign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bucket: "originals",
        contentType: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(origType)
          ? origType
          : "image/jpeg",
        sizeBytes: Math.max(1, cutoutResult.originalBlob.size),
      }),
    });

    const presignData = presignRes.ok ? await presignRes.json() : { mode: "server" };

    if (presignData.mode === "presigned" && presignData.uploadUrl) {
      // Direct PUT original to R2/S3
      const putOrig = await fetch(presignData.uploadUrl, {
        method: "PUT",
        headers: presignData.headers,
        body: cutoutResult.originalBlob,
      });
      if (!putOrig.ok) throw new Error("Direct cloud upload failed for original photo.");

      let cutoutImageUrl: string | null = null;
      if (cutoutResult.cutoutBlob) {
        const cutPresignRes = await fetch("/api/uploads/presign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bucket: "cutouts",
            contentType: "image/png",
            sizeBytes: cutoutResult.cutoutBlob.size,
          }),
        });
        const cutPresign = await cutPresignRes.json();
        if (cutPresign.mode === "presigned" && cutPresign.uploadUrl) {
          const putCut = await fetch(cutPresign.uploadUrl, {
            method: "PUT",
            headers: cutPresign.headers,
            body: cutoutResult.cutoutBlob,
          });
          if (putCut.ok) cutoutImageUrl = cutPresign.mediaUrl;
        }
      }

      const commitRes = await fetch("/api/garments/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [
            {
              name: item.file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || "Untitled Garment",
              originalImageUrl: presignData.mediaUrl,
              cutoutImageUrl,
              primaryColor: cutoutResult.dominantColor,
              assetTier: cutoutResult.assetTier,
              autoTag,
            },
          ],
        }),
      });
      const commitData = await commitRes.json();
      if (!commitRes.ok) throw new Error(commitData.error || "Upload commit failed.");
    } else {
      // Local disk multipart upload
      const fd = new FormData();
      const origFile = new File([cutoutResult.originalBlob], item.file.name, {
        type: origType,
      });
      fd.append("files", origFile);
      if (cutoutResult.cutoutBlob) {
        fd.append("cutouts", new File([cutoutResult.cutoutBlob], "cutout.png", { type: "image/png" }));
      } else {
        fd.append("cutouts", new File([], "empty.png", { type: "image/png" }));
      }
      fd.append("colors", cutoutResult.dominantColor);
      fd.append("assetTiers", cutoutResult.assetTier);
      fd.append("autoTag", autoTag ? "true" : "false");

      const res = await fetch("/api/garments/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data.errors?.[0]?.error || data.error || "Upload failed.";
        throw new Error(errMsg);
      }
    }

    setQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: "DONE" } : q))
    );
    onUploaded();
  };

  const runQueue = async (itemsToRun: QueueItemState[]) => {
    setBusy(true);
    const concurrency = typeof window !== "undefined" && window.innerWidth < 1024 ? 1 : 2;
    let cursor = 0;

    const worker = async () => {
      while (cursor < itemsToRun.length) {
        const current = itemsToRun[cursor++];
        try {
          await uploadSingleItem(current);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Processing failed.";
          setQueue((prev) =>
            prev.map((q) => (q.id === current.id ? { ...q, status: "FAILED", error: msg } : q))
          );
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, itemsToRun.length) }, () => worker()));
    setBusy(false);
  };

  const handleFilesSelected = (rawFiles: FileList | File[]) => {
    const batch = Array.from(rawFiles).slice(0, MAX_BATCH_FILES);
    if (batch.length === 0) return;

    const entries: QueueItemState[] = batch.map((file, idx) => ({
      id: `${Date.now()}-${idx}-${file.name}`,
      file,
      status: "PENDING",
    }));
    setQueue(entries);
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
    void runQueue(entries);
  };

  const retryItem = (item: QueueItemState) => {
    void runQueue([{ ...item, status: "PENDING", error: undefined }]);
  };

  const doneCount = queue.filter((q) => q.status === "DONE").length;
  const activeCount = queue.filter((q) => q.status === "CUTTING" || q.status === "UPLOADING").length;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0A0A0A]/65 flex items-end lg:items-center justify-center p-0 lg:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="w-full lg:max-w-xl max-h-[90dvh] bg-[#F3F3EE] border-t-2 lg:border-2 border-[#0A0A0A] lg:shadow-[6px_6px_0px_#0A0A0A] flex flex-col"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b-2 border-[#0A0A0A] bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-[10px] text-[#525252] uppercase">
                FREE IN-BROWSER CUTOUT ($0)
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-[#0A0A0A] bg-[#EAEAE3] font-mono text-[9px] font-bold uppercase">
                <Cpu className="w-2.5 h-2.5" />
                [{hardwareLabel}]
              </span>
            </div>
            <h2 className="text-base font-bold uppercase tracking-tight mt-0.5">ADD TO WARDROBE</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="w-10 h-10 border-2 border-[#0A0A0A] bg-white flex items-center justify-center hover:bg-[#0A0A0A] hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Hidden native inputs */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => e.target.files && handleFilesSelected(e.target.files)}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            className="hidden"
            onChange={(e) => e.target.files && handleFilesSelected(e.target.files)}
          />

          {/* First-time WebGPU/WASM model download progress bar */}
          {modelProgress &&
            (modelProgress.phase === "downloading" || modelProgress.phase === "building") && (
              <div className="border-2 border-[#0A0A0A] bg-[#FFD600] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase">
                  <span>
                    {modelProgress.phase === "downloading"
                      ? "CACHING CUTOUT MODEL IN BROWSER..."
                      : "COMPILING WEBGPU/WASM ENGINE..."}
                  </span>
                  <span>{modelProgress.progress}%</span>
                </div>
                <div className="h-2.5 w-full border border-[#0A0A0A] bg-white">
                  <div
                    className="h-full bg-[#0A0A0A] transition-all"
                    style={{ width: `${Math.max(4, Math.min(100, modelProgress.progress))}%` }}
                  />
                </div>
              </div>
            )}

          {/* Action buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => cameraInputRef.current?.click()}
              className="brutal-btn-accent min-h-[56px] p-4 flex flex-col items-start gap-2 text-left"
            >
              <Camera className="w-6 h-6 stroke-[2.2]" />
              <div>
                <div className="text-sm font-bold uppercase">[TAKE PHOTO]</div>
                <div className="font-mono text-[10px] text-[#0A0A0A]/80">NATIVE REAR CAMERA</div>
              </div>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => galleryInputRef.current?.click()}
              className="brutal-btn min-h-[56px] p-4 flex flex-col items-start gap-2 text-left"
            >
              <Images className="w-6 h-6 stroke-[2.2]" />
              <div>
                <div className="text-sm font-bold uppercase">[BULK IMPORT]</div>
                <div className="font-mono text-[10px] text-[#525252]">UP TO {MAX_BATCH_FILES} FILES / 15MB EA</div>
              </div>
            </button>
          </div>

          {/* Desktop drag & drop */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files?.length) handleFilesSelected(e.dataTransfer.files);
            }}
            onClick={() => !busy && galleryInputRef.current?.click()}
            className={`hidden lg:flex flex-col items-center justify-center p-7 border-2 border-dashed border-[#0A0A0A] cursor-pointer transition-colors ${
              dragActive ? "bg-[#FF3B00]/15" : "bg-[#EAEAE3] hover:bg-white"
            }`}
          >
            <Upload className="w-7 h-7 mb-2" />
            <p className="text-sm font-bold uppercase">DRAG &amp; DROP GARMENT PHOTOS HERE</p>
            <p className="font-mono text-[11px] text-[#525252] mt-1">
              1024&times;1024 TRANSPARENT CUTOUT + 10% MARGIN RUNS LOCALLY ON YOUR DEVICE
            </p>
          </div>

          {/* Pre-process toggles */}
          <div className="border-2 border-[#0A0A0A] bg-white p-2.5 flex flex-wrap gap-4 font-mono text-[10px] uppercase">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={normalizeTone}
                onChange={(e) => setNormalizeTone(e.target.checked)}
                disabled={busy}
                className="w-4 h-4 accent-[#FF3B00]"
              />
              <span>SUBTLE BRIGHTNESS/CONTRAST POLISH</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoTag}
                onChange={(e) => setAutoTag(e.target.checked)}
                disabled={busy}
                className="w-4 h-4 accent-[#FF3B00]"
              />
              <span>AI AUTO-TAG METADATA</span>
            </label>
          </div>

          {/* Live Batch Queue Strip */}
          {queue.length > 0 && (
            <div className="border-2 border-[#0A0A0A] bg-white p-3 space-y-2">
              <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase border-b border-[#0A0A0A]/20 pb-1.5">
                <span>
                  [{String(doneCount).padStart(2, "0")}/{String(queue.length).padStart(2, "0")}{" "}
                  {activeCount > 0 ? "CUTTING OUT..." : "COMPLETE"}]
                </span>
                {!busy && doneCount === queue.length && (
                  <button
                    type="button"
                    onClick={() => {
                      setQueue([]);
                      onClose();
                    }}
                    className="px-2 py-0.5 border border-[#0A0A0A] bg-[#00C853]"
                  >
                    [DONE]
                  </button>
                )}
              </div>

              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {queue.map((item) => (
                  <div
                    key={item.id}
                    className="border border-[#0A0A0A] bg-[#F3F3EE] px-2.5 py-1.5 flex items-center justify-between gap-2 font-mono text-[10px]"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">{item.file.name}</p>
                      {item.error && <p className="text-[#FF2A2A] truncate">{item.error}</p>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.badge && (
                        <span className="px-1 py-0.5 border border-[#0A0A0A] bg-white text-[9px] font-bold">
                          [{item.badge}]
                        </span>
                      )}
                      {item.status === "DONE" && (
                        <span className="px-1.5 py-0.5 border border-[#0A0A0A] bg-[#00C853] font-bold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> DONE
                        </span>
                      )}
                      {(item.status === "CUTTING" || item.status === "UPLOADING") && (
                        <span className="px-1.5 py-0.5 border border-[#0A0A0A] bg-[#FFD600] font-bold animate-status-pulse">
                          {item.status === "CUTTING" ? "CUTTING..." : "SAVING..."}
                        </span>
                      )}
                      {item.status === "PENDING" && (
                        <span className="px-1.5 py-0.5 border border-[#0A0A0A] bg-white">QUEUED</span>
                      )}
                      {item.status === "FAILED" && (
                        <button
                          type="button"
                          onClick={() => retryItem(item)}
                          className="px-1.5 py-0.5 border border-[#0A0A0A] bg-[#FF2A2A] text-white font-bold inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" /> RETRY
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="font-mono text-[10px] text-[#525252] uppercase leading-relaxed">
            <AlertTriangle className="w-3 h-3 inline mr-1 -mt-0.5" />
            1 GARMENT PER PHOTO. CUTOUTS RUN 100% IN YOUR BROWSER ($0 SERVER COST). UPGRADE ANY
            ITEM TO A STEAMED STUDIO SHOT ON ITS DETAIL PAGE.
          </p>
        </div>
      </div>
    </div>
  );
}
