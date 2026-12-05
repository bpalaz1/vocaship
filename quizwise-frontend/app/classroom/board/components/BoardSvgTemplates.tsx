"use client";

import React from "react";
import type {
  BoardBackgroundType,
  BoardTemplateType,
  SvgStampCategory,
  SvgStampId,
} from "./boardToolsTypes";

export interface StampCatalogEntry {
  id: SvgStampId;
  category: SvgStampCategory;
  en: string;
  tr: string;
}

export const STAMP_CATEGORIES: Array<{ id: SvgStampCategory; label: string }> = [
  { id: "animals", label: "Hayvanlar" },
  { id: "fruits", label: "Meyveler" },
  { id: "weather", label: "Hava" },
  { id: "faces", label: "İfadeler" },
  { id: "rewards", label: "Ödül" },
];

export const STAMP_CATALOG: StampCatalogEntry[] = [
  { id: "cat", category: "animals", en: "Cat", tr: "Kedi" },
  { id: "dog", category: "animals", en: "Dog", tr: "Köpek" },
  { id: "bird", category: "animals", en: "Bird", tr: "Kuş" },
  { id: "fish", category: "animals", en: "Fish", tr: "Balık" },
  { id: "apple", category: "fruits", en: "Apple", tr: "Elma" },
  { id: "banana", category: "fruits", en: "Banana", tr: "Muz" },
  { id: "orange", category: "fruits", en: "Orange", tr: "Portakal" },
  { id: "grape", category: "fruits", en: "Grape", tr: "Üzüm" },
  { id: "sun", category: "weather", en: "Sunny", tr: "Güneşli" },
  { id: "cloud", category: "weather", en: "Cloudy", tr: "Bulutlu" },
  { id: "rain", category: "weather", en: "Rainy", tr: "Yağmurlu" },
  { id: "rainbow", category: "weather", en: "Rainbow", tr: "Gökkuşağı" },
  { id: "happy", category: "faces", en: "Happy", tr: "Mutlu" },
  { id: "sad", category: "faces", en: "Sad", tr: "Üzgün" },
  { id: "surprised", category: "faces", en: "Surprised", tr: "Şaşkın" },
  { id: "star", category: "rewards", en: "Great!", tr: "Harika!" },
  { id: "clap", category: "rewards", en: "Bravo!", tr: "Alkış!" },
  { id: "trophy", category: "rewards", en: "Winner", tr: "Şampiyon" },
];

/**
 * %100 satır içi hafif SVG damga seti (harici stok görsel URL'si YOK).
 */
export function InlineSvgStamp({
  stampId,
  className = "w-14 h-14",
}: {
  stampId: SvgStampId;
  className?: string;
}) {
  switch (stampId) {
    case "cat":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Cat">
          <polygon points="14,28 18,10 30,22" fill="#f59e0b" stroke="#92400e" strokeWidth="2" />
          <polygon points="50,28 46,10 34,22" fill="#f59e0b" stroke="#92400e" strokeWidth="2" />
          <circle cx="32" cy="36" r="19" fill="#fbbf24" stroke="#92400e" strokeWidth="2" />
          <circle cx="25" cy="33" r="2.8" fill="#1e293b" />
          <circle cx="39" cy="33" r="2.8" fill="#1e293b" />
          <polygon points="32,37 28.5,41 35.5,41" fill="#fb7185" />
          <path d="M27,44 Q32,48 37,44" fill="none" stroke="#92400e" strokeWidth="2" strokeLinecap="round" />
          <path d="M12,37 L22,39 M12,42 L22,42 M52,37 L42,39 M52,42 L42,42" stroke="#92400e" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "dog":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Dog">
          <ellipse cx="14" cy="34" rx="8" ry="15" transform="rotate(14 14 34)" fill="#92400e" />
          <ellipse cx="50" cy="34" rx="8" ry="15" transform="rotate(-14 50 34)" fill="#92400e" />
          <circle cx="32" cy="35" r="18" fill="#d97706" stroke="#78350f" strokeWidth="2" />
          <ellipse cx="32" cy="42" rx="10" ry="7" fill="#fef3c7" />
          <circle cx="25" cy="31" r="2.8" fill="#1e293b" />
          <circle cx="39" cy="31" r="2.8" fill="#1e293b" />
          <ellipse cx="32" cy="39" rx="4" ry="2.8" fill="#1e293b" />
          <path d="M29,45 Q32,50 35,45" fill="#fb7185" stroke="#78350f" strokeWidth="1.5" />
        </svg>
      );
    case "bird":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Bird">
          <ellipse cx="30" cy="38" rx="17" ry="13" fill="#38bdf8" stroke="#0369a1" strokeWidth="2" />
          <circle cx="42" cy="26" r="10" fill="#38bdf8" stroke="#0369a1" strokeWidth="2" />
          <polygon points="51,25 60,28 51,31" fill="#f59e0b" />
          <circle cx="45" cy="24" r="2.2" fill="#0f172a" />
          <path d="M18,36 Q28,28 34,40 Q24,45 18,36 Z" fill="#0284c7" />
          <polygon points="14,36 6,30 8,42" fill="#0284c7" />
          <path d="M26,50 L26,57 M34,50 L34,57" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
    case "fish":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Fish">
          <polygon points="14,32 4,20 4,44" fill="#fb923c" stroke="#c2410c" strokeWidth="2" />
          <ellipse cx="34" cy="32" rx="21" ry="14" fill="#34d399" stroke="#047857" strokeWidth="2" />
          <path d="M27,20 Q32,32 27,44 M36,19 Q41,32 36,45" fill="none" stroke="#059669" strokeWidth="2.5" />
          <circle cx="47" cy="29" r="3" fill="#fff" />
          <circle cx="48" cy="29" r="1.6" fill="#0f172a" />
          <path d="M51,36 Q48,38 45,36" fill="none" stroke="#047857" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "apple":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Apple">
          <path d="M32,19 C32,11 36,9 39,9" fill="none" stroke="#78350f" strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="40" cy="14" rx="7" ry="4" transform="rotate(-25 40 14)" fill="#22c55e" />
          <path d="M32,21 C22,15 11,23 13,37 C15,50 24,57 32,53 C40,57 49,50 51,37 C53,23 42,15 32,21 Z" fill="#ef4444" stroke="#991b1b" strokeWidth="2" />
          <ellipse cx="22" cy="30" rx="3" ry="6" transform="rotate(-15 22 30)" fill="#fca5a5" opacity="0.7" />
        </svg>
      );
    case "banana":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Banana">
          <path d="M14,44 C26,55 48,49 53,21 C54,17 51,14 48,15 C44,31 32,40 16,38 C12,38 11,42 14,44 Z" fill="#facc15" stroke="#a16207" strokeWidth="2.2" />
          <path d="M49,14 L52,10" stroke="#78350f" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );
    case "orange":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Orange">
          <ellipse cx="38" cy="13" rx="7" ry="3.8" transform="rotate(-20 38 13)" fill="#22c55e" />
          <circle cx="32" cy="36" r="20" fill="#f97316" stroke="#c2410c" strokeWidth="2" />
          <circle cx="24" cy="28" r="2" fill="#fed7aa" opacity="0.8" />
          <circle cx="38" cy="43" r="1.5" fill="#ea580c" />
          <circle cx="26" cy="44" r="1.5" fill="#ea580c" />
        </svg>
      );
    case "grape":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Grape">
          <path d="M32,12 L32,20" stroke="#15803d" strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="39" cy="14" rx="7" ry="3.5" transform="rotate(-20 39 14)" fill="#22c55e" />
          {[
            [24, 24], [32, 24], [40, 24],
            [20, 32], [28, 32], [36, 32], [44, 32],
            [24, 40], [32, 40], [40, 40],
            [28, 48], [36, 48],
            [32, 55],
          ].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="5.5" fill="#8b5cf6" stroke="#4c1d95" strokeWidth="1.5" />
          ))}
        </svg>
      );
    case "sun":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Sunny">
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <line
              key={deg}
              x1="32"
              y1="6"
              x2="32"
              y2="14"
              stroke="#f59e0b"
              strokeWidth="4"
              strokeLinecap="round"
              transform={`rotate(${deg} 32 32)`}
            />
          ))}
          <circle cx="32" cy="32" r="14" fill="#facc15" stroke="#d97706" strokeWidth="2.5" />
        </svg>
      );
    case "cloud":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Cloudy">
          <path d="M18,46 H48 C54,46 58,41 58,36 C58,31 54,27 49,26 C48,18 41,13 33,14 C26,15 21,20 20,26 C14,27 10,31 10,36 C10,42 13,46 18,46 Z" fill="#e2e8f0" stroke="#64748b" strokeWidth="2.5" />
        </svg>
      );
    case "rain":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Rainy">
          <path d="M16,38 H48 C53,38 56,34 56,30 C56,26 53,23 48,22 C47,15 41,11 33,12 C27,12 22,16 21,22 C16,22 12,26 12,30 C12,35 14,38 16,38 Z" fill="#cbd5e1" stroke="#475569" strokeWidth="2.2" />
          <path d="M22,44 L18,54 M33,44 L29,56 M44,44 L40,54" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );
    case "rainbow":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Rainbow">
          <path d="M8,46 A24,24 0 0,1 56,46" fill="none" stroke="#ef4444" strokeWidth="5" />
          <path d="M13,46 A19,19 0 0,1 51,46" fill="none" stroke="#facc15" strokeWidth="5" />
          <path d="M18,46 A14,14 0 0,1 46,46" fill="none" stroke="#22c55e" strokeWidth="5" />
          <path d="M23,46 A9,9 0 0,1 41,46" fill="none" stroke="#3b82f6" strokeWidth="5" />
          <circle cx="12" cy="48" r="7" fill="#f1f5f9" stroke="#94a3b8" strokeWidth="1.5" />
          <circle cx="52" cy="48" r="7" fill="#f1f5f9" stroke="#94a3b8" strokeWidth="1.5" />
        </svg>
      );
    case "happy":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Happy">
          <circle cx="32" cy="32" r="23" fill="#fde047" stroke="#ca8a04" strokeWidth="2.5" />
          <circle cx="24" cy="27" r="3" fill="#1e293b" />
          <circle cx="40" cy="27" r="3" fill="#1e293b" />
          <path d="M20,37 Q32,50 44,37" fill="none" stroke="#1e293b" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );
    case "sad":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Sad">
          <circle cx="32" cy="32" r="23" fill="#93c5fd" stroke="#1d4ed8" strokeWidth="2.5" />
          <circle cx="24" cy="27" r="3" fill="#1e293b" />
          <circle cx="40" cy="27" r="3" fill="#1e293b" />
          <path d="M21,44 Q32,34 43,44" fill="none" stroke="#1e293b" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );
    case "surprised":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Surprised">
          <circle cx="32" cy="32" r="23" fill="#fdba74" stroke="#c2410c" strokeWidth="2.5" />
          <circle cx="24" cy="25" r="3.2" fill="#1e293b" />
          <circle cx="40" cy="25" r="3.2" fill="#1e293b" />
          <ellipse cx="32" cy="41" rx="6" ry="7.5" fill="#7c2d12" />
        </svg>
      );
    case "star":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Star">
          <polygon
            points="32,6 39.8,22.2 57.6,24.6 44.6,37 47.8,54.6 32,46.1 16.2,54.6 19.4,37 6.4,24.6 24.2,22.2"
            fill="#facc15"
            stroke="#b45309"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "clap":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Bravo">
          <circle cx="32" cy="32" r="24" fill="#10b981" stroke="#047857" strokeWidth="2.5" />
          <path d="M22,12 L25,18 M32,8 L32,16 M42,12 L39,18" stroke="#fde047" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M22,38 L30,22 C31,20 34,21 33,24 L29,33 L39,23 C41,21 43,24 41,26 L34,35 L43,29 C45,28 47,31 44,33 L32,46 C28,50 22,47 21,42 Z" fill="#fef3c7" stroke="#92400e" strokeWidth="1.8" />
        </svg>
      );
    case "trophy":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-label="Trophy">
          <path d="M18,16 H10 C10,28 15,32 21,32" fill="none" stroke="#f59e0b" strokeWidth="4" />
          <path d="M46,16 H54 C54,28 49,32 43,32" fill="none" stroke="#f59e0b" strokeWidth="4" />
          <path d="M18,12 H46 V26 C46,35 40,41 32,41 C24,41 18,35 18,26 Z" fill="#facc15" stroke="#b45309" strokeWidth="2.2" />
          <rect x="28" y="41" width="8" height="10" fill="#d97706" />
          <rect x="20" y="51" width="24" height="6" rx="2" fill="#92400e" />
        </svg>
      );
  }
}

/**
 * Defter Zeminleri (Boş Beyaz, Boş Koyu, Kareli Matematik, 4 Çizgili Güzel Yazı)
 * Tamamen hafif SVG <pattern> ile çizilir.
 */
export function BoardBackgroundLayer({
  background,
  hasPdf,
}: {
  background: BoardBackgroundType;
  hasPdf: boolean;
}) {
  if (background === "none") return null;

  if (background === "blank_light") {
    return (
      <div
        className={`absolute inset-0 pointer-events-none z-[1] ${
          hasPdf ? "bg-white/65" : "bg-white"
        }`}
      />
    );
  }

  if (background === "blank_dark") {
    return (
      <div
        className={`absolute inset-0 pointer-events-none z-[1] ${
          hasPdf ? "bg-slate-900/75" : "bg-[#0f172a]"
        }`}
      />
    );
  }

  if (background === "grid") {
    return (
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none z-[2]"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <pattern id="vocaship-grid-sm" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(100,116,139,0.22)" strokeWidth="1" />
          </pattern>
          <pattern id="vocaship-grid-lg" width="120" height="120" patternUnits="userSpaceOnUse">
            <rect width="120" height="120" fill="url(#vocaship-grid-sm)" />
            <path d="M 120 0 L 0 0 0 120" fill="none" stroke="rgba(59,130,246,0.3)" strokeWidth="1.4" />
          </pattern>
        </defs>
        {!hasPdf && <rect width="100%" height="100%" fill="#f8fafc" />}
        <rect width="100%" height="100%" fill="url(#vocaship-grid-lg)" />
      </svg>
    );
  }

  // 4 çizgili güzel yazı defteri (harf / kelime yazımı)
  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none z-[2]"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <pattern id="vocaship-handwriting" width="100" height="92" patternUnits="userSpaceOnUse">
          {/* Üst kılavuz çizgisi */}
          <line x1="0" y1="16" x2="100" y2="16" stroke="#93c5fd" strokeWidth="1.2" />
          {/* Orta kesikli x-height çizgisi */}
          <line x1="0" y1="36" x2="100" y2="36" stroke="#60a5fa" strokeWidth="1.2" strokeDasharray="5 4" />
          {/* Ana taban çizgisi (kırmızı/rose) */}
          <line x1="0" y1="56" x2="100" y2="56" stroke="#f43f5e" strokeWidth="1.6" />
          {/* Alt uzantı çizgisi */}
          <line x1="0" y1="74" x2="100" y2="74" stroke="#93c5fd" strokeWidth="1.2" />
        </pattern>
      </defs>
      {!hasPdf && <rect width="100%" height="100%" fill="#fffef7" />}
      <rect width="100%" height="100%" fill="url(#vocaship-handwriting)" />
      <line x1="56" y1="0" x2="56" y2="100%" stroke="rgba(244,63,94,0.35)" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * Diyagram & İş/Akademik Vektör Şablon Katmanı (SVG — sıfır harici görsel).
 */
export function BoardDiagramTemplateLayer({
  template,
  isDarkSurface,
}: {
  template: BoardTemplateType;
  isDarkSurface: boolean;
}) {
  if (template === "none") return null;

  const stroke = isDarkSurface ? "#94a3b8" : "#334155";
  const subtleFill = isDarkSurface ? "rgba(30,41,59,0.55)" : "rgba(248,250,252,0.82)";
  const titleColor = isDarkSurface ? "#f8fafc" : "#0f172a";
  const mutedText = isDarkSurface ? "#cbd5e1" : "#475569";

  return (
    <svg
      viewBox="0 0 1000 562"
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full pointer-events-none z-[3]"
      aria-label={`Template ${template}`}
    >
      {template === "t_chart" && (
        <g>
          <rect x="40" y="36" width="920" height="490" rx="18" fill={subtleFill} stroke={stroke} strokeWidth="2.5" />
          <line x1="40" y1="108" x2="960" y2="108" stroke={stroke} strokeWidth="2.5" />
          <line x1="500" y1="36" x2="500" y2="526" stroke={stroke} strokeWidth="2.5" />
          <rect x="42" y="38" width="457" height="69" fill="rgba(16,185,129,0.18)" />
          <rect x="501" y="38" width="457" height="69" fill="rgba(244,63,94,0.16)" />
          <text x="270" y="81" textAnchor="middle" fill="#059669" fontSize="24" fontWeight="800" fontFamily="Inter, sans-serif">
            PROS / AVANTAJLAR (+)
          </text>
          <text x="730" y="81" textAnchor="middle" fill="#e11d48" fontSize="24" fontWeight="800" fontFamily="Inter, sans-serif">
            CONS / DEZAVANTAJLAR (−)
          </text>
          {[190, 274, 358, 442].map((y) => (
            <line key={y} x1="60" y1={y} x2="940" y2={y} stroke={stroke} strokeOpacity="0.22" strokeDasharray="6 6" />
          ))}
        </g>
      )}

      {template === "venn" && (
        <g>
          <text x="500" y="52" textAnchor="middle" fill={titleColor} fontSize="22" fontWeight="800" fontFamily="Inter, sans-serif">
            VENN ŞEMASI • KARŞILAŞTIRMA
          </text>
          <circle cx="370" cy="300" r="190" fill="rgba(59,130,246,0.16)" stroke="#3b82f6" strokeWidth="3.5" />
          <circle cx="630" cy="300" r="190" fill="rgba(16,185,129,0.16)" stroke="#10b981" strokeWidth="3.5" />
          <text x="275" y="158" textAnchor="middle" fill="#2563eb" fontSize="19" fontWeight="800" fontFamily="Inter, sans-serif">
            KONU A
          </text>
          <text x="725" y="158" textAnchor="middle" fill="#059669" fontSize="19" fontWeight="800" fontFamily="Inter, sans-serif">
            KONU B
          </text>
          <text x="500" y="218" textAnchor="middle" fill={titleColor} fontSize="16" fontWeight="800" fontFamily="Inter, sans-serif">
            ORTAK
          </text>
        </g>
      )}

      {template === "timeline" && (
        <g>
          <text x="500" y="62" textAnchor="middle" fill={titleColor} fontSize="24" fontWeight="800" fontFamily="Inter, sans-serif">
            ZAMAN ÇİZELGESİ (TIMELINE)
          </text>
          <line x1="80" y1="285" x2="900" y2="285" stroke="#6366f1" strokeWidth="5" strokeLinecap="round" />
          <polygon points="900,273 930,285 900,297" fill="#6366f1" />
          {[
            { x: 165, label: "1. Aşama", top: true, color: "#3b82f6" },
            { x: 380, label: "2. Aşama", top: false, color: "#10b981" },
            { x: 595, label: "3. Aşama", top: true, color: "#f59e0b" },
            { x: 810, label: "4. Aşama", top: false, color: "#ec4899" },
          ].map((m, idx) => (
            <g key={idx}>
              <line x1={m.x} y1="285" x2={m.x} y2={m.top ? 215 : 355} stroke={m.color} strokeWidth="2.5" strokeDasharray="4 4" />
              <circle cx={m.x} cy="285" r="14" fill={m.color} stroke="#ffffff" strokeWidth="3" />
              <rect
                x={m.x - 86}
                y={m.top ? 105 : 355}
                width="172"
                height="110"
                rx="14"
                fill={subtleFill}
                stroke={m.color}
                strokeWidth="2.2"
              />
              <text
                x={m.x}
                y={m.top ? 132 : 382}
                textAnchor="middle"
                fill={m.color}
                fontSize="15"
                fontWeight="800"
                fontFamily="Inter, sans-serif"
              >
                {m.label}
              </text>
            </g>
          ))}
        </g>
      )}

      {template === "swot" && (
        <g>
          <text x="500" y="34" textAnchor="middle" fill={titleColor} fontSize="20" fontWeight="900" fontFamily="Inter, sans-serif">
            SWOT ANALİZİ
          </text>
          {[
            { x: 40, y: 50, title: "S • STRENGTHS (Güçlü Yönler)", bg: "rgba(16,185,129,0.14)", bd: "#10b981" },
            { x: 512, y: 50, title: "W • WEAKNESSES (Zayıf Yönler)", bg: "rgba(245,158,11,0.14)", bd: "#f59e0b" },
            { x: 40, y: 296, title: "O • OPPORTUNITIES (Fırsatlar)", bg: "rgba(59,130,246,0.14)", bd: "#3b82f6" },
            { x: 512, y: 296, title: "T • THREATS (Tehditler)", bg: "rgba(244,63,94,0.14)", bd: "#f43f5e" },
          ].map((box, i) => (
            <g key={i}>
              <rect x={box.x} y={box.y} width="448" height="230" rx="16" fill={box.bg} stroke={box.bd} strokeWidth="2.5" />
              <text x={box.x + 18} y={box.y + 32} fill={box.bd} fontSize="16" fontWeight="800" fontFamily="Inter, sans-serif">
                {box.title}
              </text>
              <line x1={box.x + 16} y1={box.y + 44} x2={box.x + 432} y2={box.y + 44} stroke={box.bd} strokeOpacity="0.4" />
            </g>
          ))}
        </g>
      )}

      {template === "agenda" && (
        <g>
          <rect x="40" y="32" width="920" height="498" rx="18" fill={subtleFill} stroke="#6366f1" strokeWidth="2.5" />
          <rect x="42" y="34" width="916" height="58" rx="14" fill="rgba(99,102,241,0.18)" />
          <text x="68" y="70" fill={titleColor} fontSize="22" fontWeight="900" fontFamily="Inter, sans-serif">
            📋 TOPLANTI GÜNDEMİ (MEETING AGENDA)
          </text>
          <line x1="40" y1="138" x2="960" y2="138" stroke={stroke} strokeWidth="1.8" />
          <line x1="170" y1="92" x2="170" y2="530" stroke={stroke} strokeOpacity="0.35" />
          <line x1="650" y1="92" x2="650" y2="530" stroke={stroke} strokeOpacity="0.35" />
          <text x="105" y="121" textAnchor="middle" fill={mutedText} fontSize="14" fontWeight="800" fontFamily="Inter, sans-serif">SÜRE</text>
          <text x="410" y="121" textAnchor="middle" fill={mutedText} fontSize="14" fontWeight="800" fontFamily="Inter, sans-serif">GÜNDEM MADDESİ &amp; NOTLAR</text>
          <text x="805" y="121" textAnchor="middle" fill={mutedText} fontSize="14" fontWeight="800" fontFamily="Inter, sans-serif">AKSİYON / SORUMLU</text>
          {[216, 294, 372, 450].map((y, idx) => (
            <g key={y}>
              <line x1="40" y1={y} x2="960" y2={y} stroke={stroke} strokeOpacity="0.22" />
              <text x="68" y={y - 34} fill={mutedText} fontSize="13" fontWeight="700" fontFamily="monospace">
                0{idx + 1}.
              </text>
            </g>
          ))}
        </g>
      )}

      {template === "case_study" && (
        <g>
          <text x="500" y="48" textAnchor="middle" fill={titleColor} fontSize="22" fontWeight="900" fontFamily="Inter, sans-serif">
            VAKA ANALİZİ (PROBLEM → KÖK NEDEN → ÇÖZÜM)
          </text>
          {[
            { x: 36, title: "1. PROBLEM", sub: "Gözlemlenen durum & etki", bg: "rgba(244,63,94,0.12)", bd: "#f43f5e" },
            { x: 362, title: "2. KÖK NEDEN", sub: "Neden ortaya çıktı? (5 Whys)", bg: "rgba(245,158,11,0.12)", bd: "#f59e0b" },
            { x: 688, title: "3. ÇÖZÜM & PLAN", sub: "Önerilen aksiyonlar & KPI", bg: "rgba(16,185,129,0.12)", bd: "#10b981" },
          ].map((col, idx) => (
            <g key={idx}>
              <rect x={col.x} y="82" width="276" height="430" rx="18" fill={col.bg} stroke={col.bd} strokeWidth="2.5" />
              <text x={col.x + 138} y="118" textAnchor="middle" fill={col.bd} fontSize="18" fontWeight="900" fontFamily="Inter, sans-serif">
                {col.title}
              </text>
              <text x={col.x + 138} y="140" textAnchor="middle" fill={mutedText} fontSize="12" fontWeight="600" fontFamily="Inter, sans-serif">
                {col.sub}
              </text>
              <line x1={col.x + 16} y1="154" x2={col.x + 260} y2="154" stroke={col.bd} strokeOpacity="0.4" />
            </g>
          ))}
          <path d="M318,295 H354 M346,286 L356,295 L346,304" fill="none" stroke="#6366f1" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M644,295 H680 M672,286 L682,295 L672,304" fill="none" stroke="#6366f1" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}
