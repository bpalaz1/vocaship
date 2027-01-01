"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  FileSpreadsheet,
  FileText,
  Presentation,
  Image as ImageIcon,
  Pencil,
  Download,
  Save,
  Loader2,
  Info,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useLanguage } from "../../../context/LanguageContext";

export type BoardFileType = "pdf" | "word" | "excel" | "ppt" | "image";

export interface PptSlideItem {
  index: number;
  title: string;
  bullets: string[];
  slidePath?: string;
}

export interface ExcelMergeRange {
  s: { r: number; c: number };
  e: { r: number; c: number };
}

export interface ExcelSheetData {
  rows: string[][];
  merges: ExcelMergeRange[];
}

export interface ParsedUniversalFileData {
  fileType: BoardFileType;
  wordHtml?: string;
  excelSheets?: string[];
  excelSheetsHtml?: Record<string, string>;
  excelSheetsData?: Record<string, ExcelSheetData>;
  pptSlides?: PptSlideItem[];
  imageDataUrl?: string;
  textContext: string;
}

export const PPT_VIRTUAL_WIDTH = 960;
export const PPT_VIRTUAL_HEIGHT = 540;
export const DOC_VIRTUAL_WIDTH = 800;
export const DOC_VIRTUAL_MIN_HEIGHT = 960;

export const BOARD_FILE_ACCEPT =
  ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp";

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
    const sheetsData: Record<string, ExcelSheetData> = {};
    const textParts: string[] = [];

    for (const sName of sheetNames) {
      const sheet = workbook.Sheets[sName];
      if (!sheet) continue;
      const html = XLSX.utils.sheet_to_html(sheet, { id: "vocaship-excel-grid" });
      sheetsHtml[sName] = html;

      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: "",
      });
      const maxCols = rawRows.reduce((m, r) => Math.max(m, Array.isArray(r) ? r.length : 0), 0);
      const colCount = Math.max(maxCols, 4);
      const normalizedRows: string[][] =
        rawRows.length > 0
          ? rawRows.map((r) => {
              const arr = Array.isArray(r) ? r : [];
              const padded: string[] = [];
              for (let c = 0; c < colCount; c++) {
                padded.push(arr[c] === null || arr[c] === undefined ? "" : String(arr[c]));
              }
              return padded;
            })
          : Array.from({ length: 12 }, () => Array.from({ length: 6 }, () => ""));

      const merges: ExcelMergeRange[] = Array.isArray(sheet["!merges"])
        ? sheet["!merges"].map((m) => ({
            s: { r: m.s.r, c: m.s.c },
            e: { r: m.e.r, c: m.e.c },
          }))
        : [];

      sheetsData[sName] = { rows: normalizedRows, merges };

      const csv = XLSX.utils.sheet_to_csv(sheet);
      if (csv.trim()) {
        textParts.push(`[${sName}]\n${csv.slice(0, 3000)}`);
      }
    }

    return {
      fileType: "excel",
      excelSheets: sheetNames,
      excelSheetsHtml: sheetsHtml,
      excelSheetsData: sheetsData,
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
        slidePath: slidePaths[i],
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
      const cellInput = cell.querySelector("input") as HTMLInputElement | null;
      const txt = (cellInput ? cellInput.value : cell.textContent || "").trim();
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

export async function buildExcelWorkbookBlob(
  sheetNames: string[],
  sheetsData: Record<string, ExcelSheetData>
): Promise<Blob> {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const names = sheetNames.length > 0 ? sheetNames : Object.keys(sheetsData);
  const safeNames = names.length > 0 ? names : ["Sheet1"];

  for (const name of safeNames) {
    const data = sheetsData[name];
    const ws = XLSX.utils.aoa_to_sheet(data?.rows || [[]]);
    if (data?.merges && data.merges.length > 0) {
      ws["!merges"] = data.merges.map((m) => ({
        s: { r: m.s.r, c: m.s.c },
        e: { r: m.e.r, c: m.e.c },
      }));
    }
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31) || "Sheet1");
  }

  const outArray = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return new Blob([outArray], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export async function exportExcelWorkbookToFile(
  fileName: string,
  sheetNames: string[],
  sheetsData: Record<string, ExcelSheetData>
) {
  const blob = await buildExcelWorkbookBlob(sheetNames, sheetsData);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const base = (fileName || "workbook").replace(/\.(xlsx|xls)$/i, "");
  link.href = url;
  link.download = `${base}.xlsx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function buildPptxWithEditsBlob(
  originalBuffer: ArrayBuffer | null,
  slides: PptSlideItem[]
): Promise<Blob> {
  if (!originalBuffer) {
    throw new Error("Orijinal sunum verisi bulunamadı.");
  }
  const JSZipMod = await import("jszip");
  const JSZip = (JSZipMod as any).default || JSZipMod;
  const zip = await JSZip.loadAsync(originalBuffer.slice(0));

  if (typeof DOMParser !== "undefined" && typeof XMLSerializer !== "undefined") {
    const parser = new DOMParser();
    const serializer = new XMLSerializer();

    for (const slide of slides) {
      const path = slide.slidePath || `ppt/slides/slide${slide.index}.xml`;
      const entry = zip.file(path);
      if (!entry) continue;
      const xmlStr = await entry.async("string");
      const doc = parser.parseFromString(xmlStr, "application/xml");
      const pNodes = Array.from(doc.getElementsByTagNameNS("*", "p"));
      const nonEmptyPNodes: Array<{ tNodes: Element[]; text: string }> = [];

      for (const pNode of pNodes) {
        const tNodes = Array.from(pNode.getElementsByTagNameNS("*", "t"));
        const combined = tNodes.map((t) => t.textContent || "").join("").trim();
        if (combined) {
          if (
            nonEmptyPNodes.length === 0 ||
            combined !== nonEmptyPNodes[nonEmptyPNodes.length - 1].text
          ) {
            nonEmptyPNodes.push({ tNodes, text: combined });
          }
        }
      }

      const desiredLines = [slide.title, ...slide.bullets];
      for (let idx = 0; idx < nonEmptyPNodes.length && idx < desiredLines.length; idx++) {
        const { tNodes } = nonEmptyPNodes[idx];
        if (tNodes.length > 0) {
          tNodes[0].textContent = desiredLines[idx] ?? "";
          for (let j = 1; j < tNodes.length; j++) {
            tNodes[j].textContent = "";
          }
        }
      }

      zip.file(path, serializer.serializeToString(doc));
    }
  }

  return await zip.generateAsync({ type: "blob" });
}

export async function exportPptxWithEditsToFile(
  fileName: string,
  originalBuffer: ArrayBuffer | null,
  slides: PptSlideItem[]
) {
  const blob = await buildPptxWithEditsBlob(originalBuffer, slides);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const base = (fileName || "presentation").replace(/\.(pptx|ppt)$/i, "");
  link.href = url;
  link.download = `${base}.pptx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildWordDocBlob(fileName: string, html: string): Blob {
  const wrapped = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${(fileName || "document").replace(/</g, "&lt;")}</title>
<style>
  body { font-family: Arial, sans-serif; color: #0f172a; background: #ffffff; line-height: 1.5; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #cbd5e1; padding: 6px; }
</style>
</head>
<body>${html || ""}</body>
</html>`;
  return new Blob(["\ufeff", wrapped], {
    type: "application/msword;charset=utf-8",
  });
}

export function exportWordHtmlToFile(fileName: string, html: string) {
  if (typeof document === "undefined") return;
  const blob = buildWordDocBlob(fileName, html);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const base = (fileName || "document").replace(/\.(docx|doc|html)$/i, "");
  link.href = url;
  link.download = `${base}.doc`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PptxEditableInfoBanner() {
  const { t } = useLanguage();
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    try {
      setHidden(localStorage.getItem("vocaship_hide_pptx_notice") === "1");
    } catch {
      setHidden(false);
    }
  }, []);

  if (hidden) return null;

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="relative z-20 pointer-events-auto mt-2 shrink-0 bg-amber-50 border border-amber-200 text-amber-900 text-xs px-3 py-1.5 rounded-lg flex items-center justify-between gap-2"
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <Info className="w-3.5 h-3.5 text-amber-600 shrink-0" />
        <span className="truncate">
          {t(
            "board_pptx_notice_text",
            "PowerPoint dosyaları düzenlenebilir metin görünümünde açılır. Birebir orijinal tasarım için dosyayı PDF olarak yükleyebilirsiniz."
          )}
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem("vocaship_hide_pptx_notice", "1");
            } catch {}
            setHidden(true);
          }}
          className="text-[11px] font-semibold text-amber-800 hover:text-amber-950 underline underline-offset-2 cursor-pointer whitespace-nowrap"
        >
          {t("board_pptx_notice_dont_show", "Bir daha gösterme")}
        </button>
        <button
          type="button"
          onClick={() => setHidden(true)}
          className="p-0.5 rounded hover:bg-amber-200/70 text-amber-800 hover:text-amber-950 cursor-pointer"
          aria-label="Close"
          title="Close"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

function WordEditableBody({
  wordHtml,
  editable,
  onChange,
}: {
  wordHtml: string;
  editable: boolean;
  onChange?: (html: string) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const lastHtmlRef = useRef<string>("");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const nextHtml = wordHtml || "<p></p>";
    if (nextHtml !== lastHtmlRef.current) {
      el.innerHTML = nextHtml;
      lastHtmlRef.current = nextHtml;
    }
  }, [wordHtml]);

  return (
    <div
      ref={ref}
      contentEditable={editable}
      suppressContentEditableWarning
      onMouseDown={(e) => {
        if (editable) e.stopPropagation();
      }}
      onTouchStart={(e) => {
        if (editable) e.stopPropagation();
      }}
      onInput={(e) => {
        const html = e.currentTarget.innerHTML;
        lastHtmlRef.current = html;
        onChange?.(html);
      }}
      className={`text-[15px] leading-[1.65] text-slate-900 bg-white space-y-3 break-words min-h-[700px] rounded-xl transition ${
        editable
          ? "p-3 border border-indigo-300 ring-2 ring-indigo-500/15 outline-none select-text cursor-text"
          : "select-none"
      } [&_h1]:text-[24px] [&_h1]:leading-[1.3] [&_h1]:font-black [&_h1]:text-slate-950 [&_h1]:mt-4 [&_h2]:text-[20px] [&_h2]:leading-[1.35] [&_h2]:font-extrabold [&_h2]:text-slate-900 [&_h2]:mt-3 [&_h3]:text-[17px] [&_h3]:font-bold [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:p-2 [&_th]:font-bold`}
    />
  );
}

export interface UniversalFileStageContentProps {
  fileType: BoardFileType;
  fileName: string;
  wordHtml: string;
  excelSheets: string[];
  excelSheetsHtml: Record<string, string>;
  excelSheetsData?: Record<string, ExcelSheetData>;
  activeExcelSheet: string;
  onSelectExcelSheet: (sheetName: string) => void;
  pptSlides: PptSlideItem[];
  currentPage: number;
  onChangePage?: (nextPage: number) => void;
  imageUrl: string | null;
  isTeacher: boolean;
  isDocEditMode?: boolean;
  canEditDoc?: boolean;
  isSavingDoc?: boolean;
  onToggleDocEditMode?: () => void;
  onSaveDoc?: () => void;
  onExportDoc?: () => void;
  onExcelCellChange?: (sheetName: string, row: number, col: number, value: string) => void;
  onWordHtmlChange?: (html: string) => void;
  onPptxTextChange?: (slideIndex: number, textIndex: number, value: string) => void;
  onContentLoaded?: () => void;
}

export function UniversalFileStageContent({
  fileType,
  fileName,
  wordHtml,
  excelSheets,
  excelSheetsHtml,
  excelSheetsData,
  activeExcelSheet,
  onSelectExcelSheet,
  pptSlides,
  currentPage,
  onChangePage,
  imageUrl,
  isTeacher,
  isDocEditMode = false,
  canEditDoc = false,
  isSavingDoc = false,
  onToggleDocEditMode,
  onSaveDoc,
  onExportDoc,
  onExcelCellChange,
  onWordHtmlChange,
  onPptxTextChange,
  onContentLoaded,
}: UniversalFileStageContentProps) {
  const { t } = useLanguage();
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
    const isEditable = Boolean(isDocEditMode && canEditDoc);
    return (
      <div
        style={{ width: DOC_VIRTUAL_WIDTH, minHeight: DOC_VIRTUAL_MIN_HEIGHT }}
        className={`bg-white opacity-100 text-slate-900 p-[32px] box-border shrink-0 overflow-hidden ${
          isEditable ? "select-text" : "select-none"
        }`}
      >
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="relative z-20 pointer-events-auto flex items-center gap-2 pb-3 mb-4 border-b border-slate-200 text-[12px] font-bold text-indigo-700 flex-wrap"
        >
          <FileText className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-[320px]">{fileName}</span>
          <div className="ml-auto flex items-center gap-1.5 shrink-0">
            {onToggleDocEditMode && canEditDoc && (
              <button
                type="button"
                onClick={onToggleDocEditMode}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  isDocEditMode
                    ? "bg-indigo-600 border-indigo-700 text-white shadow-sm"
                    : "bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100"
                }`}
              >
                <Pencil className="w-3 h-3" />
                <span>
                  {isDocEditMode
                    ? t("board_doc_edit_on", "Düzenle (Açık)")
                    : t("board_doc_edit_draw", "Düzenle / Çiz")}
                </span>
              </button>
            )}
            {onSaveDoc && canEditDoc && (
              <button
                type="button"
                disabled={isSavingDoc}
                onClick={onSaveDoc}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 border border-emerald-700 text-white transition cursor-pointer"
              >
                {isSavingDoc ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                <span>
                  {isSavingDoc
                    ? t("board_doc_saving", "Kaydediliyor...")
                    : t("board_doc_save", "Kaydet")}
                </span>
              </button>
            )}
            {onExportDoc && (
              <button
                type="button"
                onClick={onExportDoc}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>{t("board_doc_download", "İndir")}</span>
              </button>
            )}
          </div>
        </div>
        <WordEditableBody
          wordHtml={wordHtml || `<p>${t("board_doc_loading", "Doküman yükleniyor...")}</p>`}
          editable={isEditable}
          onChange={onWordHtmlChange}
        />
      </div>
    );
  }

  if (fileType === "excel") {
    const activeName =
      activeExcelSheet && (excelSheetsData?.[activeExcelSheet] || excelSheetsHtml[activeExcelSheet])
        ? activeExcelSheet
        : excelSheets[0] || "";
    const activeData = activeName ? excelSheetsData?.[activeName] : undefined;
    const activeHtml = activeName ? excelSheetsHtml[activeName] || "" : "";
    const isEditable = Boolean(isDocEditMode && canEditDoc);

    // Birleşik hücre (rowSpan / colSpan) haritalarını hazırla
    const mergeSpanMap = new Map<string, { rowSpan: number; colSpan: number }>();
    const coveredCells = new Set<string>();
    if (activeData?.merges) {
      for (const m of activeData.merges) {
        const rs = Math.max(1, m.e.r - m.s.r + 1);
        const cs = Math.max(1, m.e.c - m.s.c + 1);
        mergeSpanMap.set(`${m.s.r}:${m.s.c}`, { rowSpan: rs, colSpan: cs });
        for (let r = m.s.r; r <= m.e.r; r++) {
          for (let c = m.s.c; c <= m.e.c; c++) {
            if (r !== m.s.r || c !== m.s.c) {
              coveredCells.add(`${r}:${c}`);
            }
          }
        }
      }
    }

    return (
      <div
        style={{ width: DOC_VIRTUAL_WIDTH, minHeight: DOC_VIRTUAL_MIN_HEIGHT }}
        className={`bg-white opacity-100 text-slate-900 flex flex-col box-border shrink-0 overflow-hidden ${
          isEditable ? "select-text" : "select-none"
        }`}
      >
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="relative z-20 pointer-events-auto px-4 py-2.5 bg-emerald-50 border-b border-emerald-200 flex items-center gap-2 flex-wrap"
        >
          <div className="flex items-center gap-1.5 text-[12px] font-extrabold text-emerald-800 mr-1">
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span className="truncate max-w-[180px]">{fileName}</span>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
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
          <div className="ml-auto flex items-center gap-1.5 shrink-0">
            {onToggleDocEditMode && canEditDoc && (
              <button
                type="button"
                onClick={onToggleDocEditMode}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  isDocEditMode
                    ? "bg-indigo-600 border-indigo-700 text-white shadow-sm"
                    : "bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                }`}
              >
                <Pencil className="w-3 h-3" />
                <span>
                  {isDocEditMode
                    ? t("board_doc_edit_on", "Düzenle (Açık)")
                    : t("board_doc_edit_draw", "Düzenle / Çiz")}
                </span>
              </button>
            )}
            {onSaveDoc && canEditDoc && (
              <button
                type="button"
                disabled={isSavingDoc}
                onClick={onSaveDoc}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 border border-emerald-700 text-white transition cursor-pointer"
              >
                {isSavingDoc ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                <span>
                  {isSavingDoc
                    ? t("board_doc_saving", "Kaydediliyor...")
                    : t("board_doc_save", "Kaydet")}
                </span>
              </button>
            )}
            {onExportDoc && (
              <button
                type="button"
                onClick={onExportDoc}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>{t("board_doc_download", "İndir")}</span>
              </button>
            )}
          </div>
        </div>

        {activeData && activeData.rows.length > 0 ? (
          <div
            onMouseDown={(e) => {
              if (isEditable) e.stopPropagation();
            }}
            onTouchStart={(e) => {
              if (isEditable) e.stopPropagation();
            }}
            className="p-4 overflow-x-auto bg-white"
          >
            <table className="w-full border-collapse bg-white text-[12px] text-slate-900">
              <tbody>
                {activeData.rows.map((row, rIdx) => (
                  <tr key={rIdx} className={rIdx % 2 === 1 ? "bg-slate-50/70" : "bg-white"}>
                    {row.map((cellVal, cIdx) => {
                      const key = `${rIdx}:${cIdx}`;
                      if (coveredCells.has(key)) return null;
                      const span = mergeSpanMap.get(key);
                      const isHeaderRow = rIdx === 0;
                      return (
                        <td
                          key={key}
                          rowSpan={span?.rowSpan}
                          colSpan={span?.colSpan}
                          className={`border border-slate-300 p-0 align-top min-w-[72px] ${
                            isHeaderRow ? "bg-slate-100 font-semibold text-slate-950" : "text-slate-900"
                          }`}
                        >
                          {isEditable ? (
                            <input
                              type="text"
                              value={cellVal}
                              onChange={(e) =>
                                onExcelCellChange?.(activeName, rIdx, cIdx, e.target.value)
                              }
                              className="w-full h-full min-h-[28px] px-2 py-1 bg-transparent text-[12px] text-slate-900 outline-none focus:bg-indigo-50/80 focus:ring-2 focus:ring-inset focus:ring-indigo-500"
                            />
                          ) : (
                            <div className="min-h-[26px] px-2 py-1 whitespace-pre-wrap break-words">
                              {cellVal}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            className="p-4 overflow-hidden text-[12px] leading-[1.4] [&_table]:w-full [&_table]:table-fixed [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1.5 [&_td]:text-slate-800 [&_td]:break-words [&_td]:align-top [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2 [&_th]:py-1.5 [&_th]:font-bold [&_th]:break-words [&_tr:nth-child(even)]:bg-slate-50/60"
            dangerouslySetInnerHTML={{
              __html:
                activeHtml ||
                `<p class='text-slate-500 p-4'>${t("board_doc_sheet_empty", "Çalışma sayfası boş.")}</p>`,
            }}
          />
        )}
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
    const isEditable = Boolean(isDocEditMode && canEditDoc);

    return (
      <div
        style={{ width: PPT_VIRTUAL_WIDTH, height: PPT_VIRTUAL_HEIGHT }}
        className={`bg-gradient-to-br from-slate-50 via-white to-indigo-50/70 opacity-100 text-slate-900 p-[36px] box-border shrink-0 overflow-hidden flex flex-col justify-between relative ${
          isEditable ? "select-text" : "select-none"
        }`}
      >
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="relative z-20 pointer-events-auto flex items-center gap-2 border-b border-indigo-200/70 pb-[10px] shrink-0 flex-wrap"
        >
          <div className="flex items-center gap-2 text-[13px] font-bold text-indigo-700 min-w-0">
            <Presentation className="w-4 h-4 shrink-0" />
            <span className="truncate max-w-[320px]">{fileName}</span>
          </div>
          <div className="ml-auto flex items-center gap-1.5 shrink-0">
            {onToggleDocEditMode && canEditDoc && (
              <button
                type="button"
                onClick={onToggleDocEditMode}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  isDocEditMode
                    ? "bg-indigo-600 border-indigo-700 text-white shadow-sm"
                    : "bg-white border-indigo-200 text-indigo-700 hover:bg-indigo-100"
                }`}
              >
                <Pencil className="w-3 h-3" />
                <span>
                  {isDocEditMode
                    ? t("board_doc_edit_on", "Düzenle (Açık)")
                    : t("board_doc_edit_draw", "Düzenle / Çiz")}
                </span>
              </button>
            )}
            {onSaveDoc && canEditDoc && (
              <button
                type="button"
                disabled={isSavingDoc}
                onClick={onSaveDoc}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 border border-emerald-700 text-white transition cursor-pointer"
              >
                {isSavingDoc ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                <span>
                  {isSavingDoc
                    ? t("board_doc_saving", "Kaydediliyor...")
                    : t("board_doc_save", "Kaydet")}
                </span>
              </button>
            )}
            {onExportDoc && (
              <button
                type="button"
                onClick={onExportDoc}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>{t("board_doc_download", "İndir")}</span>
              </button>
            )}
            {onChangePage && pptSlides.length > 1 ? (
              <div
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-mono font-bold shrink-0 shadow-sm"
              >
                <button
                  type="button"
                  disabled={safeIdx <= 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangePage(safeIdx);
                  }}
                  title={t("board_prev_slide", "Önceki Slayt")}
                  className="p-0.5 rounded-full hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-1 whitespace-nowrap">
                  {t("board_doc_slide_counter", "Slayt {current} / {total}", {
                    current: String(safeIdx + 1),
                    total: String(Math.max(1, pptSlides.length)),
                  })}
                </span>
                <button
                  type="button"
                  disabled={safeIdx >= pptSlides.length - 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangePage(safeIdx + 2);
                  }}
                  title={t("board_next_slide", "Sonraki Slayt")}
                  className="p-0.5 rounded-full hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-mono font-bold shrink-0">
                {t("board_doc_slide_counter", "Slayt {current} / {total}", {
                  current: String(safeIdx + 1),
                  total: String(Math.max(1, pptSlides.length)),
                })}
              </span>
            )}
          </div>
        </div>

        <PptxEditableInfoBanner />

        <div
          onMouseDown={(e) => {
            if (isEditable) e.stopPropagation();
          }}
          onTouchStart={(e) => {
            if (isEditable) e.stopPropagation();
          }}
          className="my-auto py-[12px] space-y-[12px] overflow-y-auto"
        >
          {isEditable ? (
            <input
              type="text"
              value={slide.title}
              onChange={(e) => onPptxTextChange?.(safeIdx, 0, e.target.value)}
              className="w-full px-2.5 py-1 rounded-lg bg-white/90 border border-indigo-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-[28px] leading-[1.2] font-black text-slate-950 outline-none"
            />
          ) : (
            <h2 className="text-[32px] leading-[1.2] font-black text-slate-950 break-words">
              {slide.title}
            </h2>
          )}
          {slide.bullets.length > 0 && (
            <ul className="space-y-[8px] text-[18px] leading-[1.4] text-slate-800 font-medium list-disc pl-[26px]">
              {slide.bullets.slice(0, 8).map((b, idx) => (
                <li key={idx} className="break-words">
                  {isEditable ? (
                    <input
                      type="text"
                      value={b}
                      onChange={(e) => onPptxTextChange?.(safeIdx, idx + 1, e.target.value)}
                      className="w-full px-2 py-0.5 rounded-md bg-white/90 border border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-[18px] text-slate-900 outline-none"
                    />
                  ) : (
                    b
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between text-[12px] font-mono text-slate-400 pt-[8px] border-t border-slate-200/70 shrink-0">
          <span>{t("board_doc_ppt_stage_label", "POWERPOINT SUNUM SAHNESİ • 960×540")}</span>
          <span>{safeIdx + 1}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full p-8 text-center text-slate-500 flex items-center justify-center gap-2">
      <ImageIcon className="w-4 h-4" />
      <span>{t("board_doc_preparing", "Dosya hazırlanıyor...")}</span>
    </div>
  );
}
