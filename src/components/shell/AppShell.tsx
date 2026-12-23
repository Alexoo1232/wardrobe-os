"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Camera,
  Coins,
  Grid2x2,
  Layers,
  LogOut,
  Plus,
  Search,
  Sparkles,
  Shirt,
} from "lucide-react";
import { CreditsModal } from "@/components/billing/CreditsModal";
import { CaptureModal } from "@/components/upload/CaptureModal";
import { SystemPanelModal } from "@/components/usage/SystemPanelModal";

export interface AuthStatusPayload {
  authenticated: boolean;
  user: {
    id: string;
    email: string;
    name: string | null;
    tier: string;
    creditBalance: number;
  } | null;
  devBypass: boolean;
  supabaseEnabled: boolean;
  remakeMode: "puter" | "credits" | "hybrid";
  puterImageModel: string;
  serverRemakeProvider: string;
  remakeCreditCost: number;
  paymentProvider: string;
  billingMockMode: boolean;
  mockMode: boolean;
  storageDriver: string;
}

export const GARMENTS_UPDATED_EVENT = "wardrobe:garments-updated";
export const AUTH_STATUS_UPDATED_EVENT = "wardrobe:auth-updated";
export const OPEN_CREDITS_MODAL_EVENT = "wardrobe:open-credits";

export function dispatchGarmentsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(GARMENTS_UPDATED_EVENT));
  }
}

export function dispatchAuthStatusUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AUTH_STATUS_UPDATED_EVENT));
  }
}

export function dispatchOpenCreditsModal(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_CREDITS_MODAL_EVENT));
  }
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [captureOpen, setCaptureOpen] = useState(false);
  const [systemOpen, setSystemOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  const [authStatus, setAuthStatus] = useState<AuthStatusPayload | null>(null);

  const isLoginPage = pathname === "/login";

  const refreshAuthStatus = useCallback(async () => {
    if (isLoginPage) return;
    try {
      const r = await fetch("/api/auth/status", { cache: "no-store" });
      if (!r.ok) return;
      setAuthStatus((await r.json()) as AuthStatusPayload);
    } catch {
      // Ignore transient errors
    }
  }, [isLoginPage]);

  useEffect(() => {
    if (isLoginPage) return;
    let active = true;
    fetch("/api/auth/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: AuthStatusPayload | null) => {
        if (active && data) setAuthStatus(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isLoginPage]);

  useEffect(() => {
    const onAuthUpdated = () => void refreshAuthStatus();
    const onOpenCredits = () => setCreditsOpen(true);
    window.addEventListener(AUTH_STATUS_UPDATED_EVENT, onAuthUpdated);
    window.addEventListener(OPEN_CREDITS_MODAL_EVENT, onOpenCredits);
    return () => {
      window.removeEventListener(AUTH_STATUS_UPDATED_EVENT, onAuthUpdated);
      window.removeEventListener(OPEN_CREDITS_MODAL_EVENT, onOpenCredits);
    };
  }, [refreshAuthStatus]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = globalQuery.trim();
    router.push(trimmed ? `/?q=${encodeURIComponent(trimmed)}` : "/");
  };

  const handleSignOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const navItems = [
    { href: "/", label: "CLOSET", icon: Grid2x2, match: (p: string) => p === "/" || p.startsWith("/garments") },
    { href: "/outfits", label: "OUTFITS", icon: Shirt, match: (p: string) => p.startsWith("/outfits") },
    { href: "/studio", label: "STUDIO", icon: Layers, match: (p: string) => p.startsWith("/studio") },
    { href: "/generator", label: "GENERATOR", icon: Sparkles, match: (p: string) => p.startsWith("/generator") },
  ];

  const remakeMode = authStatus?.remakeMode ?? "puter";
  const creditBalance = authStatus?.user?.creditBalance ?? 0;

  return (
    <div className="min-h-dvh flex flex-col bg-[#F3F3EE] text-[#0A0A0A] overflow-x-hidden">
      {/* Fixed Top Bar */}
      <header className="sticky top-0 z-40 h-14 lg:h-16 bg-[#F3F3EE] border-b-2 border-[#0A0A0A] flex items-center justify-between px-2.5 lg:px-5 gap-2">
        <div className="flex items-center gap-2.5 lg:gap-4 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-1.5 font-bold tracking-tighter text-base sm:text-lg lg:text-xl whitespace-nowrap"
          >
            <span className="inline-block w-3 h-3 sm:w-3.5 sm:h-3.5 bg-[#FF3B00] border-2 border-[#0A0A0A] shrink-0" />
            <span>WARDROBE//OS</span>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1 ml-1">
            {navItems.map((item) => {
              const active = item.match(pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3 py-1.5 text-xs font-bold uppercase tracking-tight border-2 transition-colors ${
                    active
                      ? "bg-[#0A0A0A] text-[#F3F3EE] border-[#0A0A0A]"
                      : "bg-transparent text-[#0A0A0A] border-transparent hover:border-[#0A0A0A] hover:bg-white"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Utility Controls */}
        <div className="flex items-center gap-1.5 lg:gap-2.5 shrink-0">
          <form onSubmit={handleGlobalSearch} className="hidden xl:flex items-center relative">
            <Search className="w-4 h-4 absolute left-2.5 text-[#525252] pointer-events-none" />
            <input
              type="search"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="SEARCH CLOSET..."
              className="brutal-input h-9 w-52 pl-8 pr-2.5 font-mono text-xs uppercase placeholder:text-[#525252]"
            />
          </form>

          {/* Studio Mode / Credits Badge */}
          {remakeMode === "puter" ? (
            <span className="hidden md:inline-flex items-center h-9 px-2.5 border-2 border-[#0A0A0A] bg-[#EAEAE3] font-mono text-[10px] font-bold uppercase whitespace-nowrap">
              [STUDIO: PUTER FREE]
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setCreditsOpen(true)}
              className="brutal-btn h-9 sm:h-9 px-2 sm:px-2.5 flex items-center gap-1 font-mono text-[10px] sm:text-xs whitespace-nowrap bg-[#FFD600]"
              title="Studio Credits & Packs"
            >
              <Coins className="w-3.5 h-3.5 shrink-0" />
              <span>[CREDITS: {String(creditBalance).padStart(2, "0")}]</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSystemOpen(true)}
            title="AI Usage & Backup"
            className="brutal-btn h-10 lg:h-9 min-w-[40px] px-2 lg:px-2.5 flex items-center justify-center gap-1.5 text-xs"
          >
            <BarChart3 className="w-4 h-4" />
            <span className="hidden sm:inline">DATA</span>
          </button>

          <button
            type="button"
            onClick={() => setCaptureOpen(true)}
            className="hidden lg:flex brutal-btn-accent h-9 px-3.5 items-center gap-1.5 text-xs whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>[+ ADD]</span>
          </button>

          {authStatus?.user && !authStatus.devBypass && (
            <button
              type="button"
              onClick={handleSignOut}
              title={`Sign out (${authStatus.user.email})`}
              className="brutal-btn h-10 lg:h-9 min-w-[40px] px-2 flex items-center justify-center gap-1 text-xs"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden xl:inline font-mono text-[10px]">OUT</span>
            </button>
          )}

          {authStatus?.devBypass && (
            <Link
              href="/login"
              title={`Local DEV_AUTH_BYPASS (${authStatus.user?.email})`}
              className="hidden md:inline-flex items-center h-9 px-2 border-2 border-[#0A0A0A] bg-white font-mono text-[10px] font-bold uppercase"
            >
              DEMO
            </Link>
          )}
        </div>
      </header>

      {/* Main Content Area with pb-24 & Safe Area Bottom Clearance for Mobile Nav */}
      <main className="flex-1 pb-24 lg:pb-10" style={{ paddingBottom: "calc(6rem + env(safe-area-inset-bottom))" }}>
        {children}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (44px+ tap targets) */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FFFFFF] border-t-2 border-[#0A0A0A]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="grid grid-cols-5 items-stretch h-16">
          <Link
            href="/"
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold uppercase tracking-tight border-r border-[#0A0A0A]/20 ${
              pathname === "/" || pathname.startsWith("/garments")
                ? "bg-[#0A0A0A] text-[#F3F3EE]"
                : "text-[#0A0A0A]"
            }`}
          >
            <Grid2x2 className="w-4 h-4" />
            <span>CLOSET</span>
          </Link>

          <Link
            href="/outfits"
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold uppercase tracking-tight ${
              pathname.startsWith("/outfits")
                ? "bg-[#0A0A0A] text-[#F3F3EE]"
                : "text-[#0A0A0A]"
            }`}
          >
            <Shirt className="w-4 h-4" />
            <span>OUTFITS</span>
          </Link>

          {/* Prominent central [+ CAPTURE] */}
          <button
            type="button"
            onClick={() => setCaptureOpen(true)}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 bg-[#FF3B00] text-[#0A0A0A] border-x-2 border-[#0A0A0A] text-[10px] font-bold uppercase tracking-tight active:translate-y-0.5"
          >
            <Camera className="w-5 h-5 stroke-[2.5]" />
            <span>CAPTURE</span>
          </button>

          <Link
            href="/generator"
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold uppercase tracking-tight border-r border-[#0A0A0A]/20 ${
              pathname.startsWith("/generator")
                ? "bg-[#0A0A0A] text-[#F3F3EE]"
                : "text-[#0A0A0A]"
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>GEN</span>
          </Link>

          <Link
            href="/studio"
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold uppercase tracking-tight ${
              pathname.startsWith("/studio")
                ? "bg-[#0A0A0A] text-[#F3F3EE]"
                : "text-[#0A0A0A]"
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>STUDIO</span>
          </Link>
        </div>
      </nav>

      <CaptureModal
        open={captureOpen}
        onClose={() => setCaptureOpen(false)}
        onUploaded={() => {
          dispatchGarmentsUpdated();
          if (pathname !== "/") {
            router.push("/");
          }
        }}
      />

      <SystemPanelModal open={systemOpen} onClose={() => setSystemOpen(false)} />

      <CreditsModal
        open={creditsOpen}
        onClose={() => setCreditsOpen(false)}
        onBalanceChange={() => void refreshAuthStatus()}
      />
    </div>
  );
}
