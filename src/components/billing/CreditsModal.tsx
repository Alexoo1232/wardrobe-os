"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Coins, RefreshCw, Sparkles, X } from "lucide-react";

interface CreditPack {
  id: "STARTER_50" | "CLOSET_150";
  name: string;
  credits: number;
  priceUsd: number;
  priceLabel: string;
  tagline: string;
  popular?: boolean;
}

interface TransactionRow {
  id: string;
  amount: number;
  reason: string;
  garmentId: string | null;
  provider: string | null;
  createdAt: string;
}

interface BillingStatus {
  remakeMode: string;
  remakeCost: number;
  paymentProvider: string;
  billingMockMode: boolean;
  creditBalance: number;
  tier: string;
  packs: CreditPack[];
  transactions: TransactionRow[];
}

interface CreditsModalProps {
  open: boolean;
  onClose: () => void;
  onBalanceChange?: (newBalance: number) => void;
}

export function CreditsModal({ open, onClose, onBalanceChange }: CreditsModalProps) {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [buyingPack, setBuyingPack] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/billing/status", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as BillingStatus;
      setStatus(data);
      onBalanceChange?.(data.creditBalance);
    } catch {
      // Ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [onBalanceChange]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch("/api/billing/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: BillingStatus | null) => {
        if (!active || !data) return;
        setStatus(data);
        setMessage(null);
        setError(null);
        onBalanceChange?.(data.creditBalance);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, onBalanceChange]);

  if (!open) return null;

  const handleCheckout = async (packId: "STARTER_50" | "CLOSET_150") => {
    setBuyingPack(packId);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Checkout failed.");
        return;
      }

      if (data.mockGranted) {
        setMessage(`+${data.creditsAdded} STUDIO CREDITS ADDED (MOCK CHECKOUT).`);
        await loadStatus();
      } else if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
      }
    } catch {
      setError("Network error initiating checkout.");
    } finally {
      setBuyingPack(null);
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
        <div className="flex items-center justify-between px-4 py-3 border-b-2 border-[#0A0A0A] bg-white">
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4" />
            <div>
              <p className="font-mono text-[10px] text-[#525252] uppercase">
                AI STUDIO STEAM &amp; REMAKE // {status?.paymentProvider?.toUpperCase() ?? "POLAR"}
              </p>
              <h2 className="text-sm font-bold uppercase tracking-tight">STUDIO CREDITS &amp; LEDGER</h2>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadStatus()}
              aria-label="Refresh credits"
              className="w-9 h-9 border-2 border-[#0A0A0A] bg-white hover:bg-[#EAEAE3] flex items-center justify-center"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 border-2 border-[#0A0A0A] bg-white hover:bg-[#0A0A0A] hover:text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Balance Banner */}
          <div className="brutal-card bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] text-[#525252] uppercase">AVAILABLE BALANCE</p>
              <p className="text-2xl font-bold font-mono">
                [{String(status?.creditBalance ?? 0).padStart(2, "0")} CREDITS]
              </p>
            </div>
            <div className="text-right font-mono text-[10px] uppercase">
              <span className="inline-block px-2 py-1 border-2 border-[#0A0A0A] bg-[#FFD600] font-bold">
                TIER: {status?.tier ?? "FREE"}
              </span>
              <p className="text-[#525252] mt-1">
                IN-BROWSER CUTOUTS: UNLIMITED ($0)
              </p>
            </div>
          </div>

          {message && (
            <div className="border-2 border-[#0A0A0A] bg-[#00C853] px-3 py-2 font-mono text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{message}</span>
            </div>
          )}
          {error && (
            <div className="border-2 border-[#0A0A0A] bg-[#FF2A2A] text-white px-3 py-2 font-mono text-xs">
              {error}
            </div>
          )}

          {/* Credit Packs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(status?.packs ?? []).map((pack) => (
              <div
                key={pack.id}
                className={`brutal-card p-4 flex flex-col justify-between gap-3 ${
                  pack.popular ? "bg-[#FFFBF7]" : "bg-white"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold uppercase">{pack.name}</span>
                    {pack.popular && (
                      <span className="px-1.5 py-0.5 border border-[#0A0A0A] bg-[#FF3B00] font-mono text-[9px] font-bold">
                        BEST VALUE
                      </span>
                    )}
                  </div>
                  <p className="text-2xl font-bold tracking-tight">{pack.priceLabel}</p>
                  <p className="font-mono text-[10px] text-[#525252]">{pack.tagline}</p>
                </div>

                <button
                  type="button"
                  disabled={buyingPack !== null}
                  onClick={() => void handleCheckout(pack.id)}
                  className={
                    pack.popular
                      ? "brutal-btn-accent w-full h-11 text-xs flex items-center justify-center gap-1.5"
                      : "brutal-btn w-full h-11 text-xs flex items-center justify-center gap-1.5"
                  }
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {buyingPack === pack.id
                      ? "PROCESSING..."
                      : status?.billingMockMode
                      ? `ADD ${pack.credits} CREDITS (MOCK)`
                      : `BUY ${pack.credits} CREDITS`}
                  </span>
                </button>
              </div>
            ))}
          </div>

          {/* Transaction Ledger */}
          <div className="brutal-card bg-white p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase border-b-2 border-[#0A0A0A] pb-2">
              TRANSACTION LEDGER [{status?.transactions.length ?? 0}]
            </h3>
            {!status || status.transactions.length === 0 ? (
              <p className="font-mono text-xs text-[#525252]">No credit transactions recorded yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {status.transactions.map((txn) => (
                  <div
                    key={txn.id}
                    className="border border-[#0A0A0A] bg-[#F3F3EE] px-2.5 py-1.5 flex items-center justify-between gap-2 font-mono text-[10px]"
                  >
                    <div className="min-w-0">
                      <p className="font-bold uppercase truncate">{txn.reason.replace(/_/g, " ")}</p>
                      <p className="text-[#525252]">
                        {txn.provider || "system"} &bull; {new Date(txn.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 border border-[#0A0A0A] font-bold ${
                        txn.amount > 0 ? "bg-[#00C853]" : "bg-[#FFD600]"
                      }`}
                    >
                      {txn.amount > 0 ? `+${txn.amount}` : txn.amount} CR
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
