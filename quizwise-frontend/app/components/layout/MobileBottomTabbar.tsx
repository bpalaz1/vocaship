"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, Mic, PenTool, Gamepad2, GraduationCap, Layers } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";

export interface TabItem {
  id: string;
  label: string;
  href: string;
  icon: React.ReactNode;
  isActive: (pathname: string) => boolean;
}

export const DEFAULT_TABS: TabItem[] = [
  {
    id: "study",
    label: "Kelimeler",
    href: "/",
    icon: <Layers className="w-4 h-4" />,
    isActive: (path) => path === "/" || path.startsWith("/study"),
  },
  {
    id: "reading",
    label: "Okuma",
    href: "/reading",
    icon: <BookOpen className="w-4 h-4" />,
    isActive: (path) => path.startsWith("/reading"),
  },
  {
    id: "speaking",
    label: "Speaking",
    href: "/speaking",
    icon: <Mic className="w-4 h-4" />,
    isActive: (path) => path.startsWith("/speaking"),
  },
  {
    id: "writing",
    label: "Writing",
    href: "/writing",
    icon: <PenTool className="w-4 h-4" />,
    isActive: (path) => path.startsWith("/writing"),
  },
  {
    id: "games",
    label: "Oyunlar",
    href: "/games",
    icon: <Gamepad2 className="w-4 h-4" />,
    isActive: (path) => path.startsWith("/games"),
  },
  {
    id: "classroom",
    label: "Sınıflar",
    href: "/classroom",
    icon: <GraduationCap className="w-4 h-4" />,
    isActive: (path) => path.startsWith("/classroom"),
  },
];

export default function MobileBottomTabbar({
  tabs = DEFAULT_TABS,
}: {
  tabs?: TabItem[];
}) {
  const pathname = usePathname() || "";
  const { language, t } = useLanguage();
  const isEn = language === "en";

  const fixedLabels: Record<string, { tr: string; en: string }> = {
    study: { tr: "Kelimeler", en: "Pool" },
    reading: { tr: "Okuma", en: "Reading" },
    speaking: { tr: "Speaking", en: "Speaking" },
    writing: { tr: "Writing", en: "Writing" },
    games: { tr: "Oyunlar", en: "Games" },
    classroom: { tr: "Sınıflar", en: "Classes" },
  };

  return (
    <nav
      data-testid="mobile-bottom-tabbar"
      data-theme-preserve="dark"
      className="fixed bottom-0 left-0 right-0 z-40 bg-slate-950/95 border-t border-slate-800/90 backdrop-blur-xl px-1 py-1.5 grid grid-cols-6 items-center md:hidden shadow-[0_-8px_24px_rgba(0,0,0,0.6)] pb-[env(safe-area-inset-bottom)]"
      aria-label={t("aria_mobile_nav", "Mobil Alt Navigasyon")}
    >
      {tabs.map((tab) => {
        const active = tab.isActive(pathname);
        const mapped = fixedLabels[tab.id];
        const displayLabel = mapped ? (isEn ? mapped.en : mapped.tr) : tab.label;

        return (
          <Link
            key={tab.id}
            href={tab.href}
            className={`min-w-0 flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-all duration-200 select-none relative group ${
              active
                ? "text-indigo-400 font-bold"
                : "text-slate-400 hover:text-slate-200 font-medium"
            }`}
          >
            {/* Aktif İkon ve Arka Plan Parıltısı */}
            <div className="relative flex items-center justify-center">
              {active && (
                <div className="absolute -inset-1.5 rounded-full bg-indigo-500/20 blur-sm pointer-events-none" />
              )}
              <span className={`transition-transform duration-200 ${active ? "scale-110" : ""}`}>
                {tab.icon}
              </span>
            </div>

            {/* Metin Etiketi */}
            <span className="text-[10px] font-semibold mt-0.5 tracking-tight truncate w-full text-center px-0.5">
              {displayLabel}
            </span>

            {/* Aktif Gösterge Noktası */}
            {active && (
              <span className="w-1 h-1 rounded-full bg-indigo-400 mt-0.5 shadow-sm shadow-indigo-400" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
