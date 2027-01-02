import { ImageResponse } from "next/og";

export const size = {
  width: 512,
  height: 512,
};

export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(145deg, #0F172A 0%, #0B1222 100%)",
          borderRadius: 112,
          border: "8px solid rgba(16, 185, 129, 0.35)",
          position: "relative",
        }}
      >
        <svg
          width="360"
          height="330"
          viewBox="0 0 120 110"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="vocaLeftStroke" x1="16" y1="16" x2="48" y2="80" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="55%" stopColor="#0EA5E9" />
              <stop offset="100%" stopColor="#4F46E5" />
            </linearGradient>
            <linearGradient id="vocaPageSail" x1="46" y1="76" x2="96" y2="16" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#4F46E5" />
              <stop offset="45%" stopColor="#06B6D4" />
              <stop offset="100%" stopColor="#10B981" />
            </linearGradient>
            <linearGradient id="vocaWaveLine" x1="20" y1="92" x2="100" y2="92" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#4F46E5" />
              <stop offset="50%" stopColor="#0EA5E9" />
              <stop offset="100%" stopColor="#10B981" />
            </linearGradient>
          </defs>
          <path
            d="M18 18 L34 18 L52 66 L44 78 Z"
            stroke="url(#vocaLeftStroke)"
            strokeWidth="5.5"
            strokeLinejoin="round"
            fill="none"
          />
          <path
            d="M44 78 C50 48, 66 26, 96 16 C92 44, 86 60, 82 68 C66 66, 54 70, 44 78 Z"
            fill="url(#vocaPageSail)"
          />
          <path
            d="M22 92 Q 42 84, 60 92 T 98 92"
            stroke="url(#vocaWaveLine)"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      </div>
    ),
    {
      ...size,
    }
  );
}
