/**
 * VocaShip Takvim ve Saat Dilimi Yardımcı Fonksiyonları (Faz 4)
 */

import { pickUiText, getCurrentUiLang } from "./uiLocale";
import { getEffectiveTimezone } from "./countries";

export function getUserTimeZone(profileCountry?: string | null): string {
  return getEffectiveTimezone(profileCountry);
}

/**
 * UTC ISO tarihini kullanıcının yerel tarih ve saatine dönüştürür.
 * Örn: "18 Kasım 2026 Çar 20:00 (Europe/Istanbul)"
 */
export function formatLocalDateTime(utcIso?: string | null): string {
  if (!utcIso) {
    return pickUiText({
      tr: "Tarih belirtilmedi",
      en: "Date not specified",
      de: "Kein Datum angegeben",
      es: "Fecha no especificada",
      fr: "Date non spécifiée",
      it: "Data non specificata",
      ru: "Дата не указана",
    });
  }
  try {
    const date = new Date(utcIso);
    if (isNaN(date.getTime())) {
      return pickUiText({
        tr: "Geçersiz Tarih",
        en: "Invalid Date",
        de: "Ungültiges Datum",
        es: "Fecha inválida",
        fr: "Date invalide",
        it: "Data non valida",
        ru: "Некорректная дата",
      });
    }

    const locMap: Record<string, string> = {
      tr: "tr-TR",
      en: "en-US",
      de: "de-DE",
      es: "es-ES",
      fr: "fr-FR",
      it: "it-IT",
      ru: "ru-RU",
    };
    const browserLocale =
      typeof navigator !== "undefined" && navigator.language ? navigator.language : "tr-TR";
    const locale = locMap[getCurrentUiLang()] || browserLocale || "tr-TR";
    const userTz = getUserTimeZone();
    const formatted = new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: userTz,
    }).format(date);

    return `${formatted} (${userTz})`;
  } catch {
    return utcIso;
  }
}

export function formatLocalSessionTime(utcIsoString?: string | null): string {
  return formatLocalDateTime(utcIsoString);
}

export interface DownloadSessionIcsOptions {
  title: string;
  scheduledAtUtc: string;
  durationMinutes?: number;
  joinUrl?: string;
  roleLabel?: string;
}

/**
 * Tek tıkla Google / Apple / Outlook takvimlerine eklenebilen evrensel RFC-5545 .ics dosyası indirir.
 */
export function downloadSessionIcs(options: DownloadSessionIcsOptions): void;
export function downloadSessionIcs(
  title: string,
  scheduledAtUtc: string,
  durationMinutes?: number,
  joinUrl?: string
): void;
export function downloadSessionIcs(
  titleOrOptions: string | DownloadSessionIcsOptions,
  scheduledAtUtcArg?: string,
  durationMinutesArg: number = 60,
  joinUrlArg: string = ""
): void {
  if (typeof window === "undefined") return;

  const opts: DownloadSessionIcsOptions =
    typeof titleOrOptions === "string"
      ? {
          title: titleOrOptions,
          scheduledAtUtc: scheduledAtUtcArg || "",
          durationMinutes: durationMinutesArg,
          joinUrl: joinUrlArg,
        }
      : titleOrOptions;

  const startDate = new Date(opts.scheduledAtUtc);
  if (isNaN(startDate.getTime())) {
    alert(
      pickUiText({
        tr: "Geçerli bir ders tarihi bulunamadı.",
        en: "No valid lesson date found.",
        de: "Kein gültiges Unterrichtsdatum gefunden.",
        es: "No se encontró una fecha de clase válida.",
        fr: "Aucune date de cours valide trouvée.",
        it: "Nessuna data di lezione valida trovata.",
        ru: "Подходящая дата урока не найдена.",
      })
    );
    return;
  }

  const duration = Math.max(15, Number(opts.durationMinutes) || 60);
  const endDate = new Date(startDate.getTime() + duration * 60 * 1000);

  const formatIcsDate = (date: Date): string =>
    date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

  const dtStart = formatIcsDate(startDate);
  const dtEnd = formatIcsDate(endDate);
  const dtStamp = formatIcsDate(new Date());
  const uid = `vocaship-session-${Date.now()}-${Math.random().toString(36).substring(2, 8)}@vocaship.com`;
  const cleanTitle = (opts.title || "VocaShip Canlı Ders").replace(/[\r\n]+/g, " ").trim();
  const summaryTitle = opts.roleLabel ? `${cleanTitle} (${opts.roleLabel})` : cleanTitle;
  const resolvedUrl = opts.joinUrl || window.location.origin;
  const descParts = [
    "VocaShip Canlı Ders",
    opts.roleLabel ? `Rol: ${opts.roleLabel}` : "",
    `Katılım Bağlantısı: ${resolvedUrl}`,
  ].filter(Boolean);
  const description = descParts.join("\\n");

  const icsLines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//VocaShip//Class Schedule//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${summaryTitle}`,
    `DESCRIPTION:${description}`,
    resolvedUrl ? `URL:${resolvedUrl}` : "",
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);

  const icsContent = icsLines.join("\r\n");
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safeFilename = cleanTitle.replace(/[^a-zA-Z0-9_\-\u00C0-\u017F]/g, "_").slice(0, 30);
  link.href = url;
  link.setAttribute("download", `${safeFilename}_takvim.ics`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}

