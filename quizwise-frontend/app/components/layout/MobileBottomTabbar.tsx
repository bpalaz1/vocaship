"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Mic,
  PenTool,
  Gamepad2,
  GraduationCap,
  Layers,
  Globe2,
  MoreHorizontal,
  X,
  ChevronRight,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";

export interface TabItem {
  id: string;
  label: string;
  labelKey?: string;
  href: string;
  icon: React.ReactNode;
  isActive: (pathname: string) => boolean;
}

export const PRIMARY_TABS: TabItem[] = [
  {
    id: "study",
    label: "Havuz",
    labelKey: "mob_tab_pool",
    href: "/",
    icon: <Layers className="w-5 h-5" />,
    isActive: (path) => path === "/" || path.startsWith("/study"),
  },
  {
    id: "reading",
    label: "Okuma",
    labelKey: "mob_tab_reading",
    href: "/reading",
    icon: <BookOpen className="w-5 h-5" />,
    isActive: (path) => path.startsWith("/reading"),
  },
  {
    id: "speaking",
    label: "Konuşma",
    labelKey: "mob_tab_speaking",
    href: "/speaking",
    icon: <Mic className="w-5 h-5" />,
    isActive: (path) => path.startsWith("/speaking"),
  },
  {
    id: "writing",
    label: "Yazma",
    labelKey: "mob_tab_writing",
    href: "/writing",
    icon: <PenTool className="w-5 h-5" />,
    isActive: (path) => path.startsWith("/writing"),
  },
];

export const MORE_DRAWER_TABS: TabItem[] = [
  {
    id: "games",
    label: "Oyun Arenası",
    labelKey: "mob_more_games_arena",
    href: "/games",
    icon: <Gamepad2 className="w-5 h-5" />,
    isActive: (path) =>
      path.startsWith("/games") ||
      path.startsWith("/classroom/host") ||
      path.includes("/lobby"),
  },
  {
    id: "classroom",
    label: "Sınıflar",
    labelKey: "mob_tab_classes",
    href: "/classroom",
    icon: <GraduationCap className="w-5 h-5" />,
    isActive: (path) =>
      path.startsWith("/classroom") &&
      !path.startsWith("/classroom/host") &&
      !path.includes("/lobby"),
  },
  {
    id: "clubs",
    label: "Kulüpler",
    labelKey: "nav_clubs",
    href: "/events",
    icon: <Globe2 className="w-5 h-5" />,
    isActive: (path) => path.startsWith("/events"),
  },
];

export const DEFAULT_TABS: TabItem[] = [...PRIMARY_TABS, ...MORE_DRAWER_TABS];

export default function MobileBottomTabbar({
  tabs,
}: {
  tabs?: TabItem[];
}) {
  const pathname = usePathname() || "";
  const { t } = useLanguage();
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  const primaryTabs = tabs ? tabs.slice(0, 4) : PRIMARY_TABS;
  const drawerTabs = tabs ? tabs.slice(4) : MORE_DRAWER_TABS;
  const isMoreRouteActive = drawerTabs.some((tab) => tab.isActive(pathname));

  useEffect(() => {
    setIsMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isMoreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMoreOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMoreOpen]);

  return (
    <>
      {/* "Daha Fazla" Alt Çekmece Menüsü */}
      {isMoreOpen && drawerTabs.length > 0 && (
        <div
          data-theme-preserve="dark"
          className="fixed inset-0 z-50 md:hidden flex flex-col justify-end bg-slate-950/65 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setIsMoreOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={t("mob_tab_more", "Daha Fazla")}
        >
          <div
            className="w-full rounded-t-3xl bg-slate-900 border-t border-slate-700/80 shadow-2xl px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+4.5rem)] space-y-2 animate-in slide-in-from-bottom-4 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-800/80">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                {t("mob_tab_more", "Daha Fazla")}
              </span>
              <button
                type="button"
                onClick={() => setIsMoreOpen(false)}
                aria-label={t("close", "Kapat")}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 pt-1">
              {drawerTabs.map((item) => {
                const active = item.isActive(pathname);
                const label = item.labelKey ? t(item.labelKey, item.label) : item.label;
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={() => setIsMoreOpen(false)}
                    className={`min-h-[48px] w-full px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 transition active:scale-[0.99] ${
                      active
                        ? "bg-indigo-600/20 border-indigo-400/50 text-indigo-200"
                        : "bg-slate-950/60 border-slate-800 text-slate-100 hover:bg-slate-800/80"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          active
                            ? "bg-indigo-500/25 text-indigo-300"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {item.icon}
                      </span>
                      <span className="text-sm font-bold truncate">{label}</span>
                    </div>
                    <ChevronRight
                      className={`w-4 h-4 shrink-0 ${
                        active ? "text-indigo-300" : "text-slate-500"
                      }`}
                    />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 5 Öğeli Sade Mobil Alt Tab Bar */}
      <nav
        data-testid="mobile-bottom-tabbar"
        data-theme-preserve="dark"
        className="fixed bottom-0 left-0 right-0 z-40 w-full max-w-[100vw] overflow-x-hidden bg-slate-950/95 border-t border-slate-800/90 backdrop-blur-xl px-1 pt-1 grid grid-cols-5 items-center md:hidden shadow-[0_-8px_24px_rgba(0,0,0,0.6)] pb-[env(safe-area-inset-bottom)]"
        aria-label={t("aria_mobile_nav", "Mobil Alt Navigasyon")}
      >
        {primaryTabs.map((tab) => {
          const active = tab.isActive(pathname);
          const displayLabel = tab.labelKey ? t(tab.labelKey, tab.label) : tab.label;

          return (
            <Link
              key={tab.id}
              href={tab.href}
              className={`min-w-0 min-h-[48px] flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-all duration-200 select-none relative group ${
                active
                  ? "text-indigo-400 font-bold"
                  : "text-slate-400 hover:text-slate-200 font-medium"
              }`}
            >
              <div className="relative flex items-center justify-center">
                {active && (
                  <div className="absolute -inset-1.5 rounded-full bg-indigo-500/20 blur-sm pointer-events-none" />
                )}
                <span className={`transition-transform duration-200 ${active ? "scale-110" : ""}`}>
                  {tab.icon}
                </span>
              </div>

              <span className="text-[10px] font-semibold mt-1 tracking-tight truncate w-full text-center leading-tight">
                {displayLabel}
              </span>

              {active && (
                <span className="w-1 h-1 rounded-full bg-indigo-400 mt-0.5 shadow-sm shadow-indigo-400" />
              )}
            </Link>
          );
        })}

        {/* 5. Sekme: Daha Fazla */}
        {drawerTabs.length > 0 && (
          <button
            type="button"
            onClick={() => setIsMoreOpen((prev) => !prev)}
            aria-expanded={isMoreOpen}
            aria-label={t("mob_tab_more", "Daha Fazla")}
            className={`min-w-0 min-h-[48px] flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-all duration-200 select-none relative cursor-pointer ${
              isMoreRouteActive || isMoreOpen
                ? "text-indigo-400 font-bold"
                : "text-slate-400 hover:text-slate-200 font-medium"
            }`}
          >
            <div className="relative flex items-center justify-center">
              {(isMoreRouteActive || isMoreOpen) && (
                <div className="absolute -inset-1.5 rounded-full bg-indigo-500/20 blur-sm pointer-events-none" />
              )}
              <span
                className={`transition-transform duration-200 ${
                  isMoreRouteActive || isMoreOpen ? "scale-110" : ""
                }`}
              >
                <MoreHorizontal className="w-5 h-5" />
              </span>
            </div>

            <span className="text-[10px] font-semibold mt-1 tracking-tight truncate w-full text-center leading-tight">
              {t("mob_tab_more", "Daha Fazla")}
            </span>

            {(isMoreRouteActive || isMoreOpen) && (
              <span className="w-1 h-1 rounded-full bg-indigo-400 mt-0.5 shadow-sm shadow-indigo-400" />
            )}
          </button>
        )}
      </nav>
    </>
  );
}
