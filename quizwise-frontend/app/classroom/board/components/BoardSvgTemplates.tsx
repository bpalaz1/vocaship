"use client";

import React from "react";
import type {
  BoardBackgroundType,
  BoardTemplateType,
} from "./boardToolsTypes";

/**
 * Defter & Tahta Zemin Katmanı (SVG <pattern> — sıfır harici görsel).
 */
export function BoardBackgroundLayer({
  background,
  hasPdf,
}: {
  background: BoardBackgroundType;
  hasPdf: boolean;
}) {
  if (background === "none") return null;

  // Açılan PDF / Word / Excel / PPT dokümanlarının üzerine yarı saydam sis katmanı bindirme
  if (hasPdf && (background === "blank_light" || background === "blank_dark")) {
    return null;
  }

  if (background === "blank_light") {
    return (
      <div className="absolute inset-0 pointer-events-none z-[1] bg-white opacity-100" />
    );
  }

  if (background === "blank_dark") {
    return (
      <div
        data-dark-surface="true"
        className="absolute inset-0 pointer-events-none z-[1] bg-[#0f172a] opacity-100"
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
 * Diyagram Vektör Şablon Katmanı (SVG — sıfır harici görsel).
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
    </svg>
  );
}
