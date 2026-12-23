"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Lock, UserPlus } from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";

  const [tab, setTab] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const endpoint = tab === "register" ? "/api/auth/register" : "/api/auth/login";
      const payload =
        tab === "register"
          ? { email, password, name: name.trim() || undefined }
          : { email, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed.");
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
      <div className="w-full max-w-md brutal-card bg-white p-6 space-y-5">
        <div className="flex items-center justify-between border-b-2 border-[#0A0A0A] pb-3">
          <div className="flex items-center gap-2 font-bold text-xl tracking-tighter">
            <span className="inline-block w-3.5 h-3.5 bg-[#FF3B00] border-2 border-[#0A0A0A]" />
            <span>WARDROBE//OS</span>
          </div>
          <Lock className="w-4 h-4" />
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 border-2 border-[#0A0A0A]">
          <button
            type="button"
            onClick={() => {
              setTab("login");
              setError(null);
            }}
            className={`h-11 font-mono text-xs font-bold uppercase border-r-2 border-[#0A0A0A] ${
              tab === "login" ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white hover:bg-[#EAEAE3]"
            }`}
          >
            [SIGN IN]
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("register");
              setError(null);
            }}
            className={`h-11 font-mono text-xs font-bold uppercase ${
              tab === "register" ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white hover:bg-[#EAEAE3]"
            }`}
          >
            [CREATE ACCOUNT]
          </button>
        </div>

        <div>
          <p className="font-mono text-[10px] text-[#525252] uppercase">
            {tab === "register"
              ? "UNLIMITED FREE CUTOUTS + 5 STARTER STUDIO CREDITS"
              : "MULTI-USER ISOLATED WARDROBE"}
          </p>
          <h1 className="text-lg font-bold uppercase tracking-tight mt-0.5">
            {tab === "register" ? "INITIALIZE YOUR CLOSET" : "ACCESS YOUR CLOSET"}
          </h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {tab === "register" && (
            <div>
              <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
                NAME (OPTIONAL)
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex"
                className="brutal-input w-full h-11 px-3 font-mono text-sm"
              />
            </div>
          )}

          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
              EMAIL
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              autoFocus
              required
              className="brutal-input w-full h-11 px-3 font-mono text-sm"
            />
          </div>

          <div>
            <label className="block font-mono text-[10px] font-bold uppercase text-[#525252] mb-1">
              PASSWORD {tab === "register" ? "(MIN 8 CHARS)" : ""}
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              minLength={tab === "register" ? 8 : 1}
              required
              className="brutal-input w-full h-11 px-3 font-mono text-sm"
            />
          </div>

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
            {tab === "register" ? (
              <>
                <UserPlus className="w-4 h-4" />
                <span>{loading ? "CREATING..." : "CREATE ACCOUNT"}</span>
              </>
            ) : (
              <>
                <span>{loading ? "SIGNING IN..." : "SIGN IN"}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <p className="font-mono text-[10px] text-[#525252] uppercase pt-2 border-t border-[#0A0A0A]/20">
          PRIVATE PER-USER STORAGE &bull; IN-BROWSER WEBGPU CUTOUTS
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
