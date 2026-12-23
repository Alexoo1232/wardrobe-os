"use client";

import React, { useRef, useState } from "react";
import { Camera, Images, Upload, X, AlertTriangle, CheckCircle2 } from "lucide-react";
import { prepareImageForUpload } from "@/lib/client/image-prep";
import { MAX_BATCH_FILES } from "@/lib/domain/constants";

interface CaptureModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded: () => void;
}

export function CaptureModal({ open, onClose, onUploaded }: CaptureModalProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [processingTier, setProcessingTier] = useState<"auto" | "standard" | "batch">("auto");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errors, setErrors] = useState<Array<{ filename: string; error: string }>>([]);

  if (!open) return null;

  const processFiles = async (rawFiles: FileList | File[]) => {
    const fileArr = Array.from(rawFiles);
    if (fileArr.length === 0) return;

    setUploading(true);
    setErrors([]);
    setStatusMsg(`PREPARING ${Math.min(fileArr.length, MAX_BATCH_FILES)} FILE(S)...`);

    const batch = fileArr.slice(0, MAX_BATCH_FILES);
    const localErrors: Array<{ filename: string; error: string }> = [];
    if (fileArr.length > MAX_BATCH_FILES) {
      localErrors.push({
        filename: "Batch limit",
        error: `Only the first ${MAX_BATCH_FILES} files were queued.`,
      });
    }

    const formData = new FormData();
    formData.append("processingTier", processingTier);
    let preparedCount = 0;
    for (const file of batch) {
      try {
        const { file: ready } = await prepareImageForUpload(file);
        formData.append("files", ready);
        preparedCount++;
      } catch (err) {
        localErrors.push({
          filename: file.name,
          error: err instanceof Error ? err.message : "Pre-processing failed.",
        });
      }
    }

    if (preparedCount === 0) {
      setUploading(false);
      setStatusMsg(null);
      setErrors(localErrors);
      return;
    }

    setStatusMsg(`UPLOADING ${preparedCount} GARMENT(S)...`);
    try {
      const res = await fetch("/api/garments", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      const serverErrors: Array<{ filename: string; error: string }> = data.errors ?? [];
      const combinedErrors = [...localErrors, ...serverErrors];
      setErrors(combinedErrors);

      const createdCount = Array.isArray(data.created) ? data.created.length : 0;
      const tierLabel = data.processingTierUsed === "batch" ? "BATCH API (-50%)" : "STANDARD";
      if (createdCount > 0) {
        onUploaded();
        if (combinedErrors.length === 0) {
          setStatusMsg(`QUEUED ${createdCount} GARMENT(S) VIA ${tierLabel}.`);
          setTimeout(() => {
            setStatusMsg(null);
            setUploading(false);
            onClose();
          }, 700);
          return;
        }
        setStatusMsg(
          `QUEUED ${createdCount} GARMENT(S) VIA ${tierLabel} WITH ${combinedErrors.length} WARNING(S).`
        );
      } else {
        setStatusMsg(null);
        if (combinedErrors.length === 0 && data.error) {
          setErrors([{ filename: "Upload", error: String(data.error) }]);
        }
      }
    } catch (err) {
      setStatusMsg(null);
      setErrors([
        ...localErrors,
        {
          filename: "Network",
          error: err instanceof Error ? err.message : "Upload failed.",
        },
      ]);
    } finally {
      setUploading(false);
      if (cameraInputRef.current) cameraInputRef.current.value = "";
      if (galleryInputRef.current) galleryInputRef.current.value = "";
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files?.length) {
      void processFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0A0A0A]/60 flex items-end lg:items-center justify-center p-0 lg:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget && !uploading) onClose();
      }}
    >
      <div
        className="w-full lg:max-w-xl bg-[#F3F3EE] border-t-2 lg:border-2 border-[#0A0A0A] shadow-none lg:shadow-[6px_6px_0px_#0A0A0A]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b-2 border-[#0A0A0A] bg-[#FFFFFF]">
          <div>
            <p className="font-mono text-[10px] text-[#525252] uppercase">INGESTION // 1 GARMENT PER PHOTO</p>
            <h2 className="text-base font-bold uppercase tracking-tight">ADD TO WARDROBE</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={uploading}
            aria-label="Close"
            className="w-8 h-8 border-2 border-[#0A0A0A] bg-white flex items-center justify-center hover:bg-[#0A0A0A] hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 lg:p-5 space-y-4">
          {/* Hidden native inputs */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => e.target.files && void processFiles(e.target.files)}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            className="hidden"
            onChange={(e) => e.target.files && void processFiles(e.target.files)}
          />

          {/* Mobile Action Sheet Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={uploading}
              onClick={() => cameraInputRef.current?.click()}
              className="brutal-btn-accent p-4 flex flex-col items-start gap-2 text-left"
            >
              <Camera className="w-6 h-6 stroke-[2.2]" />
              <div>
                <div className="text-sm font-bold uppercase">[TAKE PHOTO]</div>
                <div className="font-mono text-[10px] text-[#0A0A0A]/80">NATIVE REAR CAMERA</div>
              </div>
            </button>

            <button
              type="button"
              disabled={uploading}
              onClick={() => galleryInputRef.current?.click()}
              className="brutal-btn p-4 flex flex-col items-start gap-2 text-left"
            >
              <Images className="w-6 h-6 stroke-[2.2]" />
              <div>
                <div className="text-sm font-bold uppercase">[BULK IMPORT]</div>
                <div className="font-mono text-[10px] text-[#525252]">UP TO {MAX_BATCH_FILES} FILES / 15MB EA</div>
              </div>
            </button>
          </div>

          {/* Desktop Drag & Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            onClick={() => !uploading && galleryInputRef.current?.click()}
            className={`hidden lg:flex flex-col items-center justify-center p-8 border-2 border-dashed border-[#0A0A0A] cursor-pointer transition-colors ${
              dragActive ? "bg-[#FF3B00]/15" : "bg-[#EAEAE3] hover:bg-[#FFFFFF]"
            }`}
          >
            <Upload className="w-7 h-7 mb-2" />
            <p className="text-sm font-bold uppercase">DRAG &amp; DROP GARMENT PHOTOS HERE</p>
            <p className="font-mono text-[11px] text-[#525252] mt-1">
              AUTO-ROTATED &amp; RESIZED &le; 2048PX &bull; QUEUES IMMEDIATELY
            </p>
          </div>

          {/* Cost-Control API Tier Selector */}
          <div className="border-2 border-[#0A0A0A] bg-white p-2.5 space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[10px] uppercase">
              <span className="font-bold">AI PROCESSING TIER (1K &bull; MINIMAL THINKING)</span>
              <span className="text-[#525252]">BATCH = 50% OFF</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "auto", label: "AUTO (4+ BATCH)" },
                  { id: "standard", label: "STANDARD FAST" },
                  { id: "batch", label: "BATCH -50%" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={uploading}
                  onClick={() => setProcessingTier(opt.id)}
                  className={`h-8 border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase ${
                    processingTier === opt.id
                      ? "bg-[#0A0A0A] text-[#F3F3EE]"
                      : "bg-[#F3F3EE] hover:bg-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <p className="font-mono text-[10px] text-[#525252] uppercase leading-relaxed">
            NOTE: UPLOAD SAVES IMMEDIATELY AS <span className="bg-[#FFD600] text-[#0A0A0A] px-1">QUEUED</span>{" "}
            WHILE 1K NATIVE-TRANSPARENT STUDIO NORMALIZATION &amp; AUTO-TAGGING RUN IN THE BACKGROUND.
          </p>

          {/* Status Feedback */}
          {statusMsg && (
            <div className="border-2 border-[#0A0A0A] bg-[#FFD600] px-3 py-2 flex items-center gap-2 font-mono text-xs font-bold">
              {uploading ? (
                <span className="inline-block w-2.5 h-2.5 bg-[#0A0A0A] animate-status-pulse" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{statusMsg}</span>
            </div>
          )}

          {errors.length > 0 && (
            <div className="border-2 border-[#0A0A0A] bg-[#FF2A2A] text-white p-3 space-y-1">
              <div className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase">
                <AlertTriangle className="w-4 h-4" />
                <span>UPLOAD WARNINGS ({errors.length})</span>
              </div>
              <ul className="font-mono text-[11px] space-y-0.5 max-h-28 overflow-y-auto">
                {errors.map((err, i) => (
                  <li key={`${err.filename}-${i}`}>
                    &bull; {err.filename}: {err.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
