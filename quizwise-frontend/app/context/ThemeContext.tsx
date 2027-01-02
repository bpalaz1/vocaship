"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";

export type Theme = "light" | "dark" | "ocean";

interface ThemeContextType {
  theme: Theme;
  isDark: boolean;
  isOcean: boolean;
  setAppTheme: (theme: Theme) => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: "dark",
  isDark: true,
  isOcean: false,
  setAppTheme: () => {},
  setTheme: () => {},
  toggleTheme: () => {},
});

export const useAppTheme = () => useContext(ThemeContext);
export const useTheme = useAppTheme;

function normalizeTheme(raw: unknown): Theme {
  const val = String(raw || "dark").trim().toLowerCase();
  if (val === "light") return "light";
  if (val === "ocean") return "ocean";
  return "dark";
}

function applyThemeToDocument(resolved: Theme) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.classList.toggle(
    "dark",
    resolved === "dark" || resolved === "ocean"
  );
  // PWA durum çubuğu / adres çubuğu rengini aktif temayla senkronize et
  const themeColorMap: Record<Theme, string> = {
    dark: "#020617",
    ocean: "#1E2C42",
    light: "#dce3ec",
  };
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", themeColorMap[resolved]);
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("dark");

  const setAppTheme = useCallback((newTheme: Theme) => {
    const resolved = normalizeTheme(newTheme);
    setThemeState(resolved);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("vocaship_app_theme", resolved);
        localStorage.setItem("vocaship_reader_theme", resolved);
      } catch {}
      applyThemeToDocument(resolved);
      window.dispatchEvent(new Event("vocaship-theme-change"));
    }
  }, []);

  const toggleTheme = useCallback(() => {
    const next: Theme =
      theme === "dark" ? "ocean" : theme === "ocean" ? "light" : "dark";
    setAppTheme(next);
  }, [theme, setAppTheme]);

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const stored =
          localStorage.getItem("vocaship_app_theme") ||
          localStorage.getItem("vocaship_reader_theme") ||
          "dark";
        const resolved = normalizeTheme(stored);
        setThemeState(resolved);
        applyThemeToDocument(resolved);
      } catch {}
    };

    syncFromStorage();

    window.addEventListener("vocaship-theme-change", syncFromStorage);
    window.addEventListener("storage", syncFromStorage);
    return () => {
      window.removeEventListener("vocaship-theme-change", syncFromStorage);
      window.removeEventListener("storage", syncFromStorage);
    };
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === "dark" || theme === "ocean",
        isOcean: theme === "ocean",
        setAppTheme,
        setTheme: setAppTheme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}
