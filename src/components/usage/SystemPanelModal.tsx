"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, RefreshCw, X } from "lucide-react";

interface BatchJobRow {
  id: string;
  providerJobName: string;
  model: string;
  status: string;
  itemCount: number;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface UsageSummary {
  counts: {
    IMAGE_STANDARD: number;
    IMAGE_BATCH: number;
    TAG: number;
    OUTFIT_STYLE: number;
  };
  estimatedTotalUsd: number;
  mockUnits: number;
  unitCostsUsd: {
    IMAGE_STANDARD: number;
    IMAGE_BATCH: number;
    TAG: number;
    OUTFIT_STYLE: number;
  };
  isMockMode: boolean;
  activeBatchCount: number;
  batchJobs: BatchJobRow[];
}

interface SystemPanelModalProps {
  open: boolean;
  onClose: () => void;
}

export function SystemPanelModal({ open, onClose }: SystemPanelModalProps) {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [includeOriginals, setIncludeOriginals] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);

  const loadUsage = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/usage", { cache: "no-store" });
      if (!res.ok) return;
      setUsage(await res.json());
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch("/api/usage", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: UsageSummary | null) => {
        if (active && data) setUsage(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const handleDownloadBackup = async () => {
    setDownloading(true);
    setBackupError(null);
    try {
      const url = `/api/backup/export?includeOriginals=${includeOriginals ? "true" : "false"}`;
      const res = await fetch(url);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Backup download failed.");
      }
      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? "wardrobe-os-backup.zip";

      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : "Could not export backup.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0A0A0A]/65 flex items-end lg:items-center justify-center p-0 lg:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full lg:max-w-2xl max-h-[88dvh] bg-[#F3F3EE] border-t-2 lg:border-2 border-[#0A0A0A] lg:shadow-[6px_6px_0px_#0A0A0A] flex flex-col"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b-2 border-[#0A0A0A] bg-white">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4" />
            <div>
              <p className="font-mono text-[10px] text-[#525252] uppercase">
                USAGE // BATCH RECOVERY // BACKUP
              </p>
              <h2 className="text-sm font-bold uppercase tracking-tight">SYSTEM &amp; DATA</h2>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadUsage()}
              title="Refresh"
              className="w-8 h-8 border-2 border-[#0A0A0A] bg-white hover:bg-[#EAEAE3] flex items-center justify-center"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 border-2 border-[#0A0A0A] bg-white hover:bg-[#0A0A0A] hover:text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Usage & Rough Spend */}
          <section className="brutal-card bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#0A0A0A] pb-2">
              <h3 className="text-xs font-bold uppercase tracking-tight">AI USAGE &amp; ROUGH SPEND</h3>
              <span className="px-2 py-0.5 border-2 border-[#0A0A0A] bg-[#FFD600] font-mono text-xs font-bold">
                ~${(usage?.estimatedTotalUsd ?? 0).toFixed(3)} USD
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="border-2 border-[#0A0A0A] bg-[#F3F3EE] p-2.5">
                <p className="font-mono text-[9px] text-[#525252] uppercase">IMG STANDARD</p>
                <p className="text-xl font-bold font-mono">{usage?.counts.IMAGE_STANDARD ?? 0}</p>
                <p className="font-mono text-[9px] text-[#525252]">
                  ~${usage?.unitCostsUsd.IMAGE_STANDARD.toFixed(3) ?? "0.045"}/ea
                </p>
              </div>
              <div className="border-2 border-[#0A0A0A] bg-[#F3F3EE] p-2.5">
                <p className="font-mono text-[9px] text-[#525252] uppercase">IMG BATCH -50%</p>
                <p className="text-xl font-bold font-mono">{usage?.counts.IMAGE_BATCH ?? 0}</p>
                <p className="font-mono text-[9px] text-[#525252]">
                  ~${usage?.unitCostsUsd.IMAGE_BATCH.toFixed(3) ?? "0.023"}/ea
                </p>
              </div>
              <div className="border-2 border-[#0A0A0A] bg-[#F3F3EE] p-2.5">
                <p className="font-mono text-[9px] text-[#525252] uppercase">AUTO-TAG</p>
                <p className="text-xl font-bold font-mono">{usage?.counts.TAG ?? 0}</p>
                <p className="font-mono text-[9px] text-[#525252]">
                  ~${usage?.unitCostsUsd.TAG.toFixed(3) ?? "0.001"}/ea
                </p>
              </div>
              <div className="border-2 border-[#0A0A0A] bg-[#F3F3EE] p-2.5">
                <p className="font-mono text-[9px] text-[#525252] uppercase">AI STYLE</p>
                <p className="text-xl font-bold font-mono">{usage?.counts.OUTFIT_STYLE ?? 0}</p>
                <p className="font-mono text-[9px] text-[#525252]">
                  ~${usage?.unitCostsUsd.OUTFIT_STYLE.toFixed(3) ?? "0.002"}/ea
                </p>
              </div>
            </div>

            <p className="font-mono text-[10px] text-[#525252] leading-relaxed">
              Rough estimate computed from configurable <code>AI_COST_*_USD</code> env vars.
              {usage && usage.mockUnits > 0 ? ` (${usage.mockUnits} local/mock call(s) billed at $0.)` : ""}{" "}
              Verify exact charges in Google AI Studio Billing.
            </p>
          </section>

          {/* Persisted Batch Jobs */}
          <section className="brutal-card bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between border-b-2 border-[#0A0A0A] pb-2">
              <h3 className="text-xs font-bold uppercase tracking-tight">
                PERSISTED BATCH JOBS [{usage?.batchJobs.length ?? 0}]
              </h3>
              {(usage?.activeBatchCount ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 border border-[#0A0A0A] bg-[#FFD600] font-mono text-[9px] font-bold animate-status-pulse">
                  {usage?.activeBatchCount} RUNNING
                </span>
              )}
            </div>

            {!usage || usage.batchJobs.length === 0 ? (
              <p className="font-mono text-[11px] text-[#525252]">
                No Gemini Batch API jobs yet. Upload 4+ garments (or pick <strong>BATCH -50%</strong>)
                to create a restart-safe batch job.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {usage.batchJobs.map((job) => (
                  <div
                    key={job.id}
                    className="border border-[#0A0A0A] bg-[#F3F3EE] px-2.5 py-2 flex items-center justify-between gap-2 font-mono text-[10px]"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">{job.providerJobName}</p>
                      <p className="text-[#525252]">
                        {job.itemCount} items &bull; {job.model}
                      </p>
                      {job.error && <p className="text-[#FF2A2A] truncate">{job.error}</p>}
                    </div>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 border border-[#0A0A0A] font-bold uppercase ${
                        job.status === "SUCCEEDED"
                          ? "bg-[#00C853]"
                          : job.status === "RUNNING"
                          ? "bg-[#FFD600]"
                          : "bg-[#FF2A2A] text-white"
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* One-Click Backup / Export */}
          <section className="brutal-card bg-white p-4 space-y-3">
            <div className="border-b-2 border-[#0A0A0A] pb-2">
              <h3 className="text-xs font-bold uppercase tracking-tight">ONE-CLICK BACKUP / EXPORT</h3>
            </div>
            <p className="font-mono text-[11px] text-[#525252]">
              Downloads a standard <code>.zip</code> archive containing <code>metadata.json</code>{" "}
              (all garments, outfits &amp; usage logs), all processed studio cutouts, and outfit
              preview PNGs.
            </p>

            <label className="flex items-center gap-2 font-mono text-[11px] uppercase cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeOriginals}
                onChange={(e) => setIncludeOriginals(e.target.checked)}
                className="w-4 h-4 accent-[#FF3B00]"
              />
              <span>Include original raw photos (larger archive)</span>
            </label>

            {backupError && (
              <div className="border-2 border-[#0A0A0A] bg-[#FF2A2A] text-white px-2.5 py-1.5 font-mono text-[11px]">
                {backupError}
              </div>
            )}

            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadBackup()}
              className="brutal-btn-accent w-full h-10 flex items-center justify-center gap-2 text-xs"
            >
              <Download className="w-4 h-4" />
              {downloading ? "BUILDING ZIP ARCHIVE..." : "[DOWNLOAD BACKUP (.ZIP)]"}
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
