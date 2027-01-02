"use client";

import React from "react";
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

export const DEFAULT_TABS: TabItem[] = [
  {
    id: "study",
    label: "Havuz",
    labelKey: "mob_tab_pool",
    href: "/",
    icon: <Layers className="w-4 h-4" />,
    isActive: (path) => path === "/" || path.startsWith("/study"),
  },
  {
    id: "reading",
    label: "Okuma",
    labelKey: "mob_tab_reading",
    href: "/reading",
    icon: <BookOpen className="w-4 h-4" />,
    isActive: (path) => path.startsWith("/reading"),
  },
  {
    id: "speaking",
    label: "Konuşma",
    labelKey: "mob_tab_speaking",
    href: "/speaking",
    icon: <Mic className="w-4 h-4" />,
    isActive: (path) => path.startsWith("/speaking"),
  },
  {
    id: "writing",
    label: "Yazma",
    labelKey: "mob_tab_writing",
    href: "/writing",
    icon: <PenTool className="w-4 h-4" />,
    isActive: (path) => path.startsWith("/writing"),
  },
  {
    id: "games",
    label: "Oyun",
    labelKey: "mob_tab_games",
    href: "/games",
    icon: <Gamepad2 className="w-4 h-4" />,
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
    icon: <GraduationCap className="w-4 h-4" />,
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
    icon: <Globe2 className="w-4 h-4" />,
    isActive: (path) => path.startsWith("/events"),
  },
];

export default function MobileBottomTabbar({
  tabs = DEFAULT_TABS,
}: {
  tabs?: TabItem[];
}) {
  const pathname = usePathname() || "";
  const { t } = useLanguage();

  return (
    <nav
      data-testid="mobile-bottom-tabbar"
      data-theme-preserve="dark"
      className="fixed bottom-0 left-0 right-0 z-40 w-full max-w-[100vw] overflow-x-hidden bg-slate-950/95 border-t border-slate-800/90 backdrop-blur-xl px-0.5 grid grid-cols-7 items-center md:hidden shadow-[0_-8px_24px_rgba(0,0,0,0.6)] pb-[env(safe-area-inset-bottom)]"
      aria-label={t("aria_mobile_nav", "Mobil Alt Navigasyon")}
    >
      {tabs.map((tab) => {
        const active = tab.isActive(pathname);
        const displayLabel = tab.labelKey ? t(tab.labelKey, tab.label) : tab.label;

        return (
          <Link
            key={tab.id}
            href={tab.href}
            className={`flex flex-col items-center justify-center min-w-0 min-h-[48px] px-0.5 py-1.5 rounded-xl transition-all duration-200 select-none relative group ${
              active
                ? "text-indigo-400 font-bold"
                : "text-slate-400 hover:text-slate-200 font-medium"
            }`}
          >
            {/* Aktif İkon ve Arka Plan Parıltısı */}
            <div className="relative flex items-center justify-center shrink-0">
              {active && (
                <div className="absolute -inset-1.5 rounded-full bg-indigo-500/20 blur-sm pointer-events-none" />
              )}
              <span className={`transition-transform duration-200 ${active ? "scale-110" : ""}`}>
                {tab.icon}
              </span>
            </div>

            {/* Metin Etiketi */}
            <span className="text-[9px] sm:text-[10px] font-semibold mt-0.5 leading-tight tracking-tight truncate max-w-full text-center">
              {displayLabel}
            </span>

            {/* Aktif Gösterge Noktası */}
            {active && (
              <span className="w-1 h-1 rounded-full bg-indigo-400 mt-0.5 shadow-sm shadow-indigo-400 shrink-0" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
