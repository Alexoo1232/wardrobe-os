"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, ArrowRight } from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";

  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Access denied.");
        setLoading(false);
        return;
      }
      const safeNext = nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";
      router.push(safeNext);
      router.refresh();
    } catch {
      setError("Connection error. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F3F3EE] flex items-center justify-center p-4">
      <div className="w-full max-w-sm brutal-card bg-white p-6 space-y-5">
        <div className="flex items-center justify-between border-b-2 border-[#0A0A0A] pb-3">
          <div className="flex items-center gap-2 font-bold text-xl tracking-tighter">
            <span className="inline-block w-3.5 h-3.5 bg-[#FF3B00] border-2 border-[#0A0A0A]" />
            <span>WARDROBE//OS</span>
          </div>
          <Lock className="w-4 h-4" />
        </div>

        <div>
          <p className="font-mono text-[10px] text-[#525252] uppercase">SINGLE-USER ACCESS GATE</p>
          <h1 className="text-lg font-bold uppercase tracking-tight mt-0.5">ENTER PASSCODE</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="••••••••"
            autoFocus
            required
            className="brutal-input w-full h-11 px-3 font-mono text-sm tracking-widest"
          />

          {error && (
            <div className="border-2 border-[#0A0A0A] bg-[#FF2A2A] text-white px-3 py-2 font-mono text-xs uppercase">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="brutal-btn-accent w-full h-11 flex items-center justify-center gap-2 text-sm"
          >
            <span>{loading ? "VERIFYING..." : "UNLOCK CLOSET"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <p className="font-mono text-[10px] text-[#525252] uppercase pt-2 border-t border-[#0A0A0A]/20">
          HTTP-ONLY SIGNED SESSION &bull; PRIVATE MEDIA GATE
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[#F3F3EE]" />}>
      <LoginForm />
    </Suspense>
  );
}
