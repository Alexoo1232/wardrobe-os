"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Camera,
  Grid2x2,
  Layers,
  Lock,
  Plus,
  Search,
  Sparkles,
  Shirt,
} from "lucide-react";
import { CaptureModal } from "@/components/upload/CaptureModal";
import { SystemPanelModal } from "@/components/usage/SystemPanelModal";

interface AuthStatus {
  authEnabled: boolean;
  authenticated: boolean;
  mockMode: boolean;
}

export const GARMENTS_UPDATED_EVENT = "wardrobe:garments-updated";

export function dispatchGarmentsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(GARMENTS_UPDATED_EVENT));
  }
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [captureOpen, setCaptureOpen] = useState(false);
  const [systemOpen, setSystemOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);

  const isLoginPage = pathname === "/login";

  useEffect(() => {
    if (isLoginPage) return;
    fetch("/api/auth/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setAuthStatus(data);
      })
      .catch(() => {});
  }, [isLoginPage]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = globalQuery.trim();
    router.push(trimmed ? `/?q=${encodeURIComponent(trimmed)}` : "/");
  };

  const handleLock = async () => {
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

  return (
    <div className="min-h-dvh flex flex-col bg-[#F3F3EE] text-[#0A0A0A]">
      {/* Fixed Top Bar */}
      <header className="sticky top-0 z-40 h-14 lg:h-16 bg-[#F3F3EE] border-b-2 border-[#0A0A0A] flex items-center justify-between px-3 lg:px-5 gap-3">
        <div className="flex items-center gap-4 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-2 font-bold tracking-tighter text-lg lg:text-xl whitespace-nowrap"
          >
            <span className="inline-block w-3.5 h-3.5 bg-[#FF3B00] border-2 border-[#0A0A0A]" />
            <span>WARDROBE//OS</span>
          </Link>

          {authStatus?.mockMode && (
            <span className="hidden sm:inline-block font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 bg-[#FFD600] border-2 border-[#0A0A0A]">
              MOCK AI
            </span>
          )}

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1 ml-2">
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

        {/* Desktop Search + Actions */}
        <div className="flex items-center gap-2 lg:gap-3">
          <form onSubmit={handleGlobalSearch} className="hidden lg:flex items-center relative">
            <Search className="w-4 h-4 absolute left-2.5 text-[#525252] pointer-events-none" />
            <input
              type="search"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="SEARCH CLOSET..."
              className="brutal-input h-9 w-56 xl:w-64 pl-8 pr-2.5 font-mono text-xs uppercase placeholder:text-[#525252]"
            />
          </form>

          <button
            type="button"
            onClick={() => setSystemOpen(true)}
            title="AI Usage, Batch Jobs & Backup"
            className="brutal-btn h-9 px-2.5 flex items-center gap-1.5 text-xs"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">DATA</span>
          </button>

          {authStatus?.authEnabled && (
            <button
              type="button"
              onClick={handleLock}
              title="Lock WARDROBE//OS"
              className="brutal-btn h-9 px-2.5 flex items-center gap-1.5 text-xs"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">LOCK</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCaptureOpen(true)}
            className="hidden lg:flex brutal-btn-accent h-9 px-3.5 items-center gap-1.5 text-xs"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>[+ ADD]</span>
          </button>

          {/* Compact mobile Studio link */}
          <Link
            href="/studio"
            className={`lg:hidden h-9 px-2.5 border-2 border-[#0A0A0A] flex items-center gap-1 text-[11px] font-bold uppercase ${
              pathname.startsWith("/studio") ? "bg-[#0A0A0A] text-[#F3F3EE]" : "bg-white text-[#0A0A0A]"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>STUDIO</span>
          </Link>
        </div>
      </header>

      {/* Main Content Area with Safe Area Bottom Padding for Mobile Nav */}
      <main className="flex-1 safe-pb-nav">{children}</main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FFFFFF] border-t-2 border-[#0A0A0A]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="grid grid-cols-5 items-stretch h-16">
          <Link
            href="/"
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold uppercase tracking-tight border-r border-[#0A0A0A]/20 ${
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
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold uppercase tracking-tight ${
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
            className="flex flex-col items-center justify-center gap-0.5 bg-[#FF3B00] text-[#0A0A0A] border-x-2 border-[#0A0A0A] text-[10px] font-bold uppercase tracking-tight active:translate-y-0.5"
          >
            <Camera className="w-5 h-5 stroke-[2.5]" />
            <span>CAPTURE</span>
          </button>

          <Link
            href="/generator"
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold uppercase tracking-tight border-r border-[#0A0A0A]/20 ${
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
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold uppercase tracking-tight ${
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
    </div>
  );
}
