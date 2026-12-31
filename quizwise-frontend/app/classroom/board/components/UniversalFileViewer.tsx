"use client";

import React from "react";
import { FileSpreadsheet, FileText, Presentation, Image as ImageIcon } from "lucide-react";

export type BoardFileType = "pdf" | "word" | "excel" | "ppt" | "image";

export interface PptSlideItem {
  index: number;
  title: string;
  bullets: string[];
}

export interface ParsedUniversalFileData {
  fileType: BoardFileType;
  wordHtml?: string;
  excelSheets?: string[];
  excelSheetsHtml?: Record<string, string>;
  pptSlides?: PptSlideItem[];
  imageDataUrl?: string;
  textContext: string;
}

export const PPT_VIRTUAL_WIDTH = 960;
export const PPT_VIRTUAL_HEIGHT = 540;
export const DOC_VIRTUAL_WIDTH = 800;
export const DOC_VIRTUAL_MIN_HEIGHT = 960;

export const BOARD_FILE_ACCEPT =
  ".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx";

export function detectBoardFileType(fileName?: string | null, mimeType?: string | null): BoardFileType {
  const lower = String(fileName || "").toLowerCase().trim();
  const mime = String(mimeType || "").toLowerCase().trim();

  if (lower.endsWith(".pdf") || mime.includes("pdf")) return "pdf";
  if (
    lower.endsWith(".docx") ||
    lower.endsWith(".doc") ||
    mime.includes("wordprocessingml") ||
    mime.includes("msword")
  ) {
    return "word";
  }
  if (
    lower.endsWith(".xlsx") ||
    lower.endsWith(".xls") ||
    mime.includes("spreadsheetml") ||
    mime.includes("ms-excel")
  ) {
    return "excel";
  }
  if (
    lower.endsWith(".pptx") ||
    lower.endsWith(".ppt") ||
    mime.includes("presentationml") ||
    mime.includes("ms-powerpoint")
  ) {
    return "ppt";
  }
  if (
    lower.endsWith(".png") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".webp") ||
    mime.startsWith("image/")
  ) {
    return "image";
  }
  return "pdf";
}

function guessImageMime(fileName: string, mimeType?: string): string {
  if (mimeType && mimeType.startsWith("image/")) return mimeType;
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function arrayBufferToDataUrl(buf: ArrayBuffer, mime: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([buf], { type: mime });
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Görsel okunamadı"));
    reader.readAsDataURL(blob);
  });
}

function stripHtmlToText(html: string): string {
  if (typeof document === "undefined") {
    return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
  const div = document.createElement("div");
  div.innerHTML = html;
  return (div.textContent || div.innerText || "").replace(/\s+/g, " ").trim();
}

function extractReadableStringsFromBinary(buf: ArrayBuffer): string {
  try {
    const raw = new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(buf));
    const matches = raw.match(/[A-Za-z0-9ÇçĞğİıÖöŞşÜü.,:;!?()\-\s]{6,}/g) || [];
    return matches.slice(0, 120).join("\n").trim();
  } catch {
    return "";
  }
}

export async function parseNonPdfBoardFile(
  arrayBuffer: ArrayBuffer,
  fileName: string,
  mimeType?: string
): Promise<ParsedUniversalFileData> {
  const fileType = detectBoardFileType(fileName, mimeType);

  if (fileType === "image") {
    const mime = guessImageMime(fileName, mimeType);
    const imageDataUrl = await arrayBufferToDataUrl(arrayBuffer, mime);
    return {
      fileType: "image",
      imageDataUrl,
      textContext: fileName,
    };
  }

  if (fileType === "word") {
    try {
      const mammothMod = await import("mammoth");
      const mammoth = (mammothMod as any).default || mammothMod;
      const result = await mammoth.convertToHtml({ arrayBuffer });
      const html = result?.value || "<p>(Doküman içeriği boş)</p>";
      return {
        fileType: "word",
        wordHtml: html,
        textContext: stripHtmlToText(html),
      };
    } catch {
      const fallbackText = extractReadableStringsFromBinary(arrayBuffer);
      const safeEscaped = fallbackText
        ? fallbackText
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\n/g, "<br/>")
        : "Eski .doc ikili formatı tarayıcıda tam dönüştürülemedi. En iyi görünüm için .docx formatı önerilir.";
      return {
        fileType: "word",
        wordHtml: `<p>${safeEscaped}</p>`,
        textContext: fallbackText || fileName,
      };
    }
  }

  if (fileType === "excel") {
    const XLSX = await import("xlsx");
    const workbook = XLSX.read(new Uint8Array(arrayBuffer), { type: "array" });
    const sheetNames = workbook.SheetNames || [];
    const sheetsHtml: Record<string, string> = {};
    const textParts: string[] = [];

    for (const sName of sheetNames) {
      const sheet = workbook.Sheets[sName];
      if (!sheet) continue;
      const html = XLSX.utils.sheet_to_html(sheet, { id: "vocaship-excel-grid" });
      sheetsHtml[sName] = html;
      const csv = XLSX.utils.sheet_to_csv(sheet);
      if (csv.trim()) {
        textParts.push(`[${sName}]\n${csv.slice(0, 3000)}`);
      }
    }

    return {
      fileType: "excel",
      excelSheets: sheetNames,
      excelSheetsHtml: sheetsHtml,
      textContext: textParts.join("\n\n") || fileName,
    };
  }

  // PowerPoint (.pptx / .ppt)
  try {
    const JSZipMod = await import("jszip");
    const JSZip = (JSZipMod as any).default || JSZipMod;
    const zip = await JSZip.loadAsync(arrayBuffer);
    const slidePaths = Object.keys(zip.files)
      .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
        const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
        return na - nb;
      });

    const slides: PptSlideItem[] = [];
    const parser = typeof DOMParser !== "undefined" ? new DOMParser() : null;

    for (let i = 0; i < slidePaths.length; i++) {
      const xmlStr = await zip.files[slidePaths[i]].async("string");
      const paragraphs: string[] = [];

      if (parser) {
        const doc = parser.parseFromString(xmlStr, "application/xml");
        const pNodes = Array.from(doc.getElementsByTagNameNS("*", "p"));
        for (const pNode of pNodes) {
          const tNodes = Array.from(pNode.getElementsByTagNameNS("*", "t"));
          const line = tNodes.map((t) => t.textContent || "").join("").trim();
          if (line) paragraphs.push(line);
        }
      } else {
        const matches: string[] = xmlStr.match(/<a:t[^>]*>([^<]+)<\/a:t>/g) || [];
        matches.forEach((m: string) => {
          const clean = m.replace(/<[^>]+>/g, "").trim();
          if (clean) paragraphs.push(clean);
        });
      }

      const uniqueLines = paragraphs.filter((v, idx, arr) => idx === 0 || v !== arr[idx - 1]);
      slides.push({
        index: i + 1,
        title: uniqueLines[0] || `Slayt ${i + 1}`,
        bullets: uniqueLines.slice(1),
      });
    }

    if (slides.length === 0) {
      slides.push({
        index: 1,
        title: fileName,
        bullets: ["Bu sunumda metin tabanlı slayt içeriği bulunamadı."],
      });
    }

    return {
      fileType: "ppt",
      pptSlides: slides,
      textContext: slides.map((s) => `${s.title}\n${s.bullets.join("\n")}`).join("\n\n"),
    };
  } catch {
    const fallbackText = extractReadableStringsFromBinary(arrayBuffer);
    const lines = fallbackText ? fallbackText.split(/\n+/).slice(0, 12) : [];
    return {
      fileType: "ppt",
      pptSlides: [
        {
          index: 1,
          title: fileName,
          bullets:
            lines.length > 0
              ? lines
              : ["Eski .ppt ikili formatı tarayıcıda tam çözülemedi. En iyi görünüm için .pptx kullanın."],
        },
      ],
      textContext: fallbackText || fileName,
    };
  }
}

/**
 * HTML/SVG/Tablo tabanlı dokümanları Snapshot PNG içine çizer (PDF/Görsel dışındaki formatlar için).
 */
export function drawDocumentDomFallbackToCanvas(
  ctx: CanvasRenderingContext2D,
  container: HTMLElement,
  w: number,
  h: number,
  fileType: BoardFileType,
  fileName: string
) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  const cRect = container.getBoundingClientRect();
  if (cRect.width <= 0 || cRect.height <= 0) return;
  const sx = w / cRect.width;
  const sy = h / cRect.height;

  // Excel tablosu hücrelerini çiz
  if (fileType === "excel") {
    const cells = container.querySelectorAll("td, th");
    cells.forEach((cell) => {
      const r = cell.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const x = (r.left - cRect.left) * sx;
      const y = (r.top - cRect.top) * sy;
      const cw = r.width * sx;
      const ch = r.height * sy;
      const isHeader = cell.tagName.toLowerCase() === "th";
      ctx.fillStyle = isHeader ? "#e2e8f0" : "#ffffff";
      ctx.fillRect(x, y, cw, ch);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, cw, ch);
      const txt = (cell.textContent || "").trim();
      if (txt) {
        ctx.fillStyle = "#0f172a";
        ctx.font = `${isHeader ? "bold " : ""}${Math.max(10, Math.round(12 * sy))}px Inter, sans-serif`;
        ctx.fillText(txt.slice(0, 28), x + 6 * sx, y + ch * 0.65);
      }
    });
    return;
  }

  // Word veya PowerPoint metin bloklarını çiz
  const blocks = container.querySelectorAll("h1, h2, h3, h4, p, li");
  let drawn = 0;
  blocks.forEach((el) => {
    const txt = (el.textContent || "").trim();
    if (!txt) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const x = Math.max(16, (r.left - cRect.left) * sx);
    const y = Math.max(24, (r.top - cRect.top) * sy + 14 * sy);
    const isHeading = /^h[1-4]$/i.test(el.tagName);
    ctx.fillStyle = isHeading ? "#1e1b4b" : "#1e293b";
    ctx.font = `${isHeading ? "bold " : ""}${Math.max(12, Math.round((isHeading ? 18 : 13) * sy))}px Inter, sans-serif`;
    ctx.fillText(txt.slice(0, 110), x, y);
    drawn++;
  });

  if (drawn === 0) {
    ctx.fillStyle = "#334155";
    ctx.font = "bold 18px Inter, sans-serif";
    ctx.fillText(fileName || "Ders Dosyası", 32, 48);
  }
}

export interface UniversalFileStageContentProps {
  fileType: BoardFileType;
  fileName: string;
  wordHtml: string;
  excelSheets: string[];
  excelSheetsHtml: Record<string, string>;
  activeExcelSheet: string;
  onSelectExcelSheet: (sheetName: string) => void;
  pptSlides: PptSlideItem[];
  currentPage: number;
  imageUrl: string | null;
  isTeacher: boolean;
  onContentLoaded?: () => void;
}

export function UniversalFileStageContent({
  fileType,
  fileName,
  wordHtml,
  excelSheets,
  excelSheetsHtml,
  activeExcelSheet,
  onSelectExcelSheet,
  pptSlides,
  currentPage,
  imageUrl,
  isTeacher,
  onContentLoaded,
}: UniversalFileStageContentProps) {
  if (fileType === "image" && imageUrl) {
    return (
      <div className="w-full bg-slate-950 flex items-center justify-center">
        <img
          src={imageUrl}
          alt={fileName || "Tahta Görseli"}
          onLoad={onContentLoaded}
          className="w-full h-auto max-h-[82vh] object-contain block opacity-100 select-none pointer-events-none"
        />
      </div>
    );
  }

  if (fileType === "word") {
    return (
      <div
        style={{ width: DOC_VIRTUAL_WIDTH, minHeight: DOC_VIRTUAL_MIN_HEIGHT }}
        className="bg-white opacity-100 text-slate-900 p-[40px] box-border shrink-0 select-none overflow-hidden"
      >
        <div className="flex items-center gap-2 pb-3 mb-5 border-b border-slate-200 text-[12px] font-bold text-indigo-700">
          <FileText className="w-4 h-4 shrink-0" />
          <span className="truncate">{fileName}</span>
          <span className="ml-auto px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-mono shrink-0">
            WORD • 800px
          </span>
        </div>
        <div
          className="text-[15px] leading-[1.65] text-slate-800 space-y-3 break-words [&_h1]:text-[24px] [&_h1]:leading-[1.3] [&_h1]:font-black [&_h1]:text-slate-950 [&_h1]:mt-4 [&_h2]:text-[20px] [&_h2]:leading-[1.35] [&_h2]:font-extrabold [&_h2]:text-slate-900 [&_h2]:mt-3 [&_h3]:text-[17px] [&_h3]:font-bold [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:p-2 [&_th]:font-bold"
          dangerouslySetInnerHTML={{ __html: wordHtml || "<p>Doküman yükleniyor...</p>" }}
        />
      </div>
    );
  }

  if (fileType === "excel") {
    const activeName =
      activeExcelSheet && excelSheetsHtml[activeExcelSheet]
        ? activeExcelSheet
        : excelSheets[0] || "";
    const activeHtml = activeName ? excelSheetsHtml[activeName] || "" : "";

    return (
      <div
        style={{ width: DOC_VIRTUAL_WIDTH, minHeight: DOC_VIRTUAL_MIN_HEIGHT }}
        className="bg-white opacity-100 text-slate-900 flex flex-col box-border shrink-0 select-none overflow-hidden"
      >
        <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-200 flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-[12px] font-extrabold text-emerald-800 mr-2">
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span className="truncate max-w-[220px]">{fileName}</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {excelSheets.map((sheetName) => {
              const isSel = sheetName === activeName;
              return (
                <button
                  key={sheetName}
                  type="button"
                  disabled={!isTeacher}
                  onClick={() => isTeacher && onSelectExcelSheet(sheetName)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                    isSel
                      ? "bg-emerald-600 border-emerald-700 text-white shadow-sm"
                      : "bg-white border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                  } ${isTeacher ? "cursor-pointer pointer-events-auto" : "cursor-default"}`}
                >
                  {sheetName}
                </button>
              );
            })}
          </div>
        </div>
        <div
          className="p-4 overflow-hidden text-[12px] leading-[1.4] [&_table]:w-full [&_table]:table-fixed [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1.5 [&_td]:text-slate-800 [&_td]:break-words [&_td]:align-top [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2 [&_th]:py-1.5 [&_th]:font-bold [&_th]:break-words [&_tr:nth-child(even)]:bg-slate-50/60"
          dangerouslySetInnerHTML={{
            __html: activeHtml || "<p class='text-slate-500 p-4'>Çalışma sayfası boş.</p>",
          }}
        />
      </div>
    );
  }

  if (fileType === "ppt") {
    const safeIdx = Math.max(0, Math.min(pptSlides.length - 1, currentPage - 1));
    const slide = pptSlides[safeIdx] || {
      index: 1,
      title: fileName || "Sunum",
      bullets: [],
    };

    return (
      <div
        style={{ width: PPT_VIRTUAL_WIDTH, height: PPT_VIRTUAL_HEIGHT }}
        className="bg-gradient-to-br from-slate-50 via-white to-indigo-50/70 opacity-100 text-slate-900 p-[44px] box-border shrink-0 overflow-hidden flex flex-col justify-between relative select-none"
      >
        <div className="flex items-center justify-between border-b border-indigo-200/70 pb-[12px] shrink-0">
          <div className="flex items-center gap-2 text-[13px] font-bold text-indigo-700 min-w-0">
            <Presentation className="w-4 h-4 shrink-0" />
            <span className="truncate max-w-[560px]">{fileName}</span>
          </div>
          <span className="px-3 py-0.5 rounded-full bg-indigo-600 text-white text-[12px] font-mono font-bold shrink-0">
            Slayt {safeIdx + 1} / {Math.max(1, pptSlides.length)}
          </span>
        </div>

        <div className="my-auto py-[16px] space-y-[16px] overflow-hidden">
          <h2 className="text-[32px] leading-[1.2] font-black text-slate-950 break-words">
            {slide.title}
          </h2>
          {slide.bullets.length > 0 && (
            <ul className="space-y-[10px] text-[19px] leading-[1.4] text-slate-700 font-medium list-disc pl-[28px]">
              {slide.bullets.slice(0, 8).map((b, idx) => (
                <li key={idx} className="break-words">
                  {b}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between text-[12px] font-mono text-slate-400 pt-[10px] border-t border-slate-200/70 shrink-0">
          <span>POWERPOINT SUNUM SAHNESİ • 960×540</span>
          <span>{safeIdx + 1}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full p-8 text-center text-slate-500 flex items-center justify-center gap-2">
      <ImageIcon className="w-4 h-4" />
      <span>Dosya hazırlanıyor...</span>
    </div>
  );
}
