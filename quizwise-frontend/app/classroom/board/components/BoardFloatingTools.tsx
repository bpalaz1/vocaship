"use client";

import React, { useState, useRef } from "react";
import {
  X,
  GripHorizontal,
  RotateCw,
  Plus,
  Trash2,
  BookOpen,
  Copy,
  Check,
  Download,
  Send,
} from "lucide-react";
import type { CapturedTermItem } from "./boardToolsTypes";

/**
 * eval() kullanmayan güvenli dört işlem hesaplayıcı (+, -, *, /, %, parantez yok)
 */
function evaluateBasicExpression(expr: string): string {
  const cleaned = expr.replace(/×/g, "*").replace(/÷/g, "/").replace(/\s+/g, "");
  if (!cleaned || !/^[0-9.+\-*/%]+$/.test(cleaned)) return "Hata";

  const tokens = cleaned.match(/(\d+\.?\d*|\.\d+|[+\-*/%])/g);
  if (!tokens || tokens.length === 0) return "0";

  // İşaretli başlangıç sayısını birleştir
  const values: number[] = [];
  const ops: string[] = [];

  const precedence = (op: string) => (op === "*" || op === "/" || op === "%" ? 2 : 1);
  const applyOp = () => {
    const b = values.pop();
    const a = values.pop();
    const op = ops.pop();
    if (a === undefined || b === undefined || !op) return false;
    if (op === "+") values.push(a + b);
    else if (op === "-") values.push(a - b);
    else if (op === "*") values.push(a * b);
    else if (op === "/") {
      if (b === 0) return false;
      values.push(a / b);
    } else if (op === "%") {
      if (b === 0) return false;
      values.push(a % b);
    }
    return true;
  };

  let expectNumber = true;
  let pendingSign = 1;
  for (const tok of tokens) {
    if (expectNumber && (tok === "-" || tok === "+")) {
      pendingSign = tok === "-" ? -pendingSign : pendingSign;
      continue;
    }
    if (/^[0-9.]/.test(tok)) {
      const n = Number(tok);
      if (!Number.isFinite(n)) return "Hata";
      values.push(n * pendingSign);
      pendingSign = 1;
      expectNumber = false;
    } else {
      if (expectNumber) return "Hata";
      while (ops.length > 0 && precedence(ops[ops.length - 1]) >= precedence(tok)) {
        if (!applyOp()) return "Hata";
      }
      ops.push(tok);
      expectNumber = true;
    }
  }
  if (expectNumber) return "Hata";
  while (ops.length > 0) {
    if (!applyOp()) return "Hata";
  }
  const result = values[0];
  if (result === undefined || !Number.isFinite(result)) return "Hata";
  return Number.isInteger(result) ? String(result) : String(parseFloat(result.toFixed(6)));
}

/**
 * 🧮 Sürüklenebilir Kompakt Şeffaf Mini Hesap Makinesi
 */
export function FloatingCalculator({ onClose }: { onClose: () => void }) {
  const [pos, setPos] = useState({ x: 84, y: 84 });
  const [expr, setExpr] = useState("");
  const [display, setDisplay] = useState("0");
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const onHeaderPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
  };

  const onHeaderPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    setPos({
      x: Math.max(12, dragRef.current.origX + (e.clientX - dragRef.current.startX)),
      y: Math.max(12, dragRef.current.origY + (e.clientY - dragRef.current.startY)),
    });
  };

  const onHeaderPointerUp = () => {
    dragRef.current = null;
  };

  const pressKey = (key: string) => {
    if (key === "C") {
      setExpr("");
      setDisplay("0");
      return;
    }
    if (key === "⌫") {
      const next = expr.slice(0, -1);
      setExpr(next);
      setDisplay(next || "0");
      return;
    }
    if (key === "=") {
      if (!expr) return;
      const res = evaluateBasicExpression(expr);
      setDisplay(res);
      setExpr(res === "Hata" ? "" : res);
      return;
    }
    const next = (expr === "Hata" ? "" : expr) + key;
    setExpr(next);
    setDisplay(next);
  };

  const buttons = [
    "C", "⌫", "%", "÷",
    "7", "8", "9", "×",
    "4", "5", "6", "-",
    "1", "2", "3", "+",
    "0", ".", "=",
  ];

  return (
    <div
      style={{ left: pos.x, top: pos.y }}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="absolute z-40 w-56 rounded-2xl bg-slate-900/88 border border-slate-600/70 backdrop-blur-md shadow-2xl overflow-hidden select-none text-white"
    >
      <div
        onPointerDown={onHeaderPointerDown}
        onPointerMove={onHeaderPointerMove}
        onPointerUp={onHeaderPointerUp}
        className="flex items-center justify-between px-3 py-1.5 bg-slate-800/90 border-b border-slate-700/80 cursor-grab active:cursor-grabbing touch-none"
      >
        <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
          <GripHorizontal className="w-3.5 h-3.5 text-slate-400" />
          🧮 Hesap Makinesi
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-0.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
          aria-label="Kapat"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-2.5 space-y-2">
        <div className="px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-700/80 text-right font-mono text-lg font-extrabold text-emerald-300 truncate">
          {display}
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {buttons.map((b) => {
            const isOp = ["÷", "×", "-", "+", "%"].includes(b);
            const isEq = b === "=";
            const isClear = b === "C" || b === "⌫";
            return (
              <button
                key={b}
                type="button"
                onClick={() => pressKey(b)}
                className={`h-9 rounded-lg font-mono text-xs font-black transition active:scale-95 cursor-pointer ${
                  isEq
                    ? "col-span-2 bg-emerald-600 hover:bg-emerald-500 text-white shadow"
                    : isOp
                    ? "bg-indigo-600/85 hover:bg-indigo-500 text-white"
                    : isClear
                    ? "bg-rose-600/25 hover:bg-rose-600/40 text-rose-200 border border-rose-500/30"
                    : "bg-slate-800/90 hover:bg-slate-700 text-slate-100 border border-slate-700/60"
                }`}
              >
                {b}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * 📏 Sürüklenebilir & Döndürülebilir Sanal Cetvel / Açıölçer
 */
export function FloatingRuler({ onClose }: { onClose: () => void }) {
  const [pos, setPos] = useState({ x: 180, y: 220 });
  const [angle, setAngle] = useState(0);
  const [lengthPx, setLengthPx] = useState(360);
  const modeRef = useRef<
    | { kind: "drag"; startX: number; startY: number; origX: number; origY: number }
    | { kind: "rotate"; centerX: number; centerY: number; startAngle: number; origAngle: number }
    | { kind: "resize"; startX: number; origLen: number }
    | null
  >(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  const cmCount = Math.max(5, Math.round(lengthPx / 32));

  const startDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    modeRef.current = { kind: "drag", startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
  };

  const startRotate = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = boxRef.current?.getBoundingClientRect();
    const cx = rect ? rect.left + rect.width / 2 : e.clientX;
    const cy = rect ? rect.top + rect.height / 2 : e.clientY;
    const startA = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
    modeRef.current = { kind: "rotate", centerX: cx, centerY: cy, startAngle: startA, origAngle: angle };
  };

  const startResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    modeRef.current = { kind: "resize", startX: e.clientX, origLen: lengthPx };
  };

  const handleMove = (e: React.PointerEvent) => {
    const m = modeRef.current;
    if (!m) return;
    if (m.kind === "drag") {
      setPos({
        x: Math.max(0, m.origX + (e.clientX - m.startX)),
        y: Math.max(0, m.origY + (e.clientY - m.startY)),
      });
    } else if (m.kind === "rotate") {
      const currA = (Math.atan2(e.clientY - m.centerY, e.clientX - m.centerX) * 180) / Math.PI;
      let next = Math.round(m.origAngle + (currA - m.startAngle));
      next = ((next % 360) + 360) % 360;
      // 15° derecelik hafif manyetik yapışma
      const snap = Math.round(next / 15) * 15;
      if (Math.abs(next - snap) <= 2) next = snap % 360;
      setAngle(next);
    } else if (m.kind === "resize") {
      setLengthPx(Math.max(200, Math.min(680, m.origLen + (e.clientX - m.startX))));
    }
  };

  const handleUp = () => {
    modeRef.current = null;
  };

  return (
    <div
      ref={boxRef}
      style={{
        left: pos.x,
        top: pos.y,
        width: lengthPx,
        transform: `rotate(${angle}deg)`,
        transformOrigin: "center center",
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      className="absolute z-40 h-16 rounded-xl bg-amber-200/82 border-2 border-amber-700/70 backdrop-blur-[2px] shadow-2xl select-none text-slate-900 flex flex-col justify-between overflow-visible"
    >
      {/* Üst cm çizgileri */}
      <div
        onPointerDown={startDrag}
        className="w-full h-9 relative cursor-grab active:cursor-grabbing touch-none overflow-hidden rounded-t-lg"
      >
        <svg className="w-full h-full" preserveAspectRatio="none">
          {Array.from({ length: cmCount * 2 + 1 }).map((_, idx) => {
            const x = idx * 16;
            const isMajor = idx % 2 === 0;
            const cmVal = idx / 2;
            return (
              <g key={idx}>
                <line
                  x1={x}
                  y1={0}
                  x2={x}
                  y2={isMajor ? 18 : 10}
                  stroke="#78350f"
                  strokeWidth={isMajor ? 1.8 : 1}
                />
                {isMajor && cmVal <= cmCount && (
                  <text
                    x={x + 2}
                    y={30}
                    fontSize="9"
                    fontWeight="800"
                    fill="#451a03"
                    fontFamily="monospace"
                  >
                    {cmVal}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Alt kontrol barı (Açı + Uzunluk + Döndür + Kapat) */}
      <div className="flex items-center justify-between px-2 pb-1 text-[10px] font-mono font-extrabold text-amber-950">
        <span onPointerDown={startDrag} className="cursor-grab touch-none">
          📐 {angle}° • {cmCount} cm
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAngle(0)}
            className="px-1.5 py-0.5 rounded bg-amber-900/15 hover:bg-amber-900/25 text-[9px] cursor-pointer"
            title="Açıyı Sıfırla (0°)"
          >
            0°
          </button>
          <button
            type="button"
            onPointerDown={startRotate}
            className="p-1 rounded bg-amber-900/20 hover:bg-amber-900/35 cursor-ew-resize touch-none"
            title="Sürükleyerek Döndür"
          >
            <RotateCw className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-0.5 rounded bg-rose-600/20 hover:bg-rose-600/40 text-rose-950 cursor-pointer"
            title="Cetveli Kapat"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Sağ kenar uzatma tutamacı */}
      <div
        onPointerDown={startResize}
        title="Cetvel uzunluğunu ayarla"
        className="absolute -right-2 top-1/2 -translate-y-1/2 w-3.5 h-8 rounded-full bg-amber-700 hover:bg-amber-600 border border-white cursor-ew-resize touch-none shadow"
      />
    </div>
  );
}

/**
 * 👔 Yetişkin Modu — Canlı Terim Yakalayıcı (Ders içi hedef kelime listesi & tek tıkla kart/özet aktarımı)
 */
export function LiveTermCatcherPanel({
  terms,
  currentPage,
  classNameTitle,
  onAddTerm,
  onRemoveTerm,
  onShareTerms,
  onClose,
}: {
  terms: CapturedTermItem[];
  currentPage: number;
  classNameTitle: string;
  onAddTerm: (word: string, note?: string) => void;
  onRemoveTerm: (id: string) => void;
  onShareTerms?: (terms: CapturedTermItem[]) => void;
  onClose: () => void;
}) {
  const [wordInput, setWordInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 2600);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = wordInput.trim();
    if (!clean) return;
    onAddTerm(clean, noteInput.trim() || undefined);
    setWordInput("");
    setNoteInput("");
  };

  const handleExportToFlashcards = () => {
    if (terms.length === 0 || typeof window === "undefined") return;
    try {
      const existingRaw = localStorage.getItem("vocaship_student_sm2_queue") || "[]";
      const existing = JSON.parse(existingRaw);
      const list = Array.isArray(existing) ? existing : [];
      const seen = new Set(list.map((it: any) => String(it?.word || "").toLowerCase()));
      let added = 0;
      for (const item of terms) {
        if (!seen.has(item.word.toLowerCase())) {
          list.push({
            id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            word: item.word,
            meaning: item.note || `${classNameTitle} — Sayfa ${item.pageNum}`,
            source: classNameTitle,
            createdAt: new Date().toISOString(),
          });
          seen.add(item.word.toLowerCase());
          added += 1;
        }
      }
      localStorage.setItem("vocaship_student_sm2_queue", JSON.stringify(list));

      // Ders özeti arşivine de ekle
      const archRaw = localStorage.getItem("vocaship_board_archives") || "[]";
      const archList = JSON.parse(archRaw);
      const safeArch = Array.isArray(archList) ? archList : [];
      safeArch.unshift({
        id: `terms-${Date.now()}`,
        className: classNameTitle,
        date: new Date().toISOString(),
        terms: terms.map((t) => ({ word: t.word, turkish: t.note || "" })),
      });
      localStorage.setItem("vocaship_board_archives", JSON.stringify(safeArch.slice(0, 30)));
      flashStatus(`✓ ${added > 0 ? `${added} terim` : "Tüm terimler"} kelime kartı kuyruğuna aktarıldı!`);
    } catch {
      flashStatus("Yerel aktarım sırasında hata oluştu.");
    }
  };

  const buildSummaryText = () => {
    const lines = [
      `VocaShip Ders Terimleri • ${classNameTitle}`,
      `Tarih: ${new Date().toLocaleDateString("tr-TR")}`,
      "----------------------------------------",
      ...terms.map((t, i) => `${i + 1}. ${t.word}${t.note ? ` — ${t.note}` : ""} (s.${t.pageNum})`),
    ];
    return lines.join("\n");
  };

  const handleCopySummary = () => {
    if (terms.length === 0) return;
    try {
      navigator.clipboard.writeText(buildSummaryText());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleDownloadTxt = () => {
    if (terms.length === 0) return;
    const blob = new Blob([buildSummaryText()], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ders-terimleri-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="absolute right-3 top-3 z-40 w-72 max-w-[88vw] max-h-[76%] rounded-2xl bg-slate-900/95 border border-indigo-500/40 backdrop-blur-md shadow-2xl flex flex-col overflow-hidden text-white"
    >
      <div className="px-3.5 py-2.5 bg-slate-800/90 border-b border-slate-700/80 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm">🔖</span>
          <div className="min-w-0">
            <h4 className="text-xs font-black text-white truncate">Canlı Terim Yakalayıcı</h4>
            <p className="text-[10px] text-slate-400">Tahta metinleri otomatik yakalanır</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
          aria-label="Kapat"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Hızlı terim ekleme */}
      <form onSubmit={handleSubmit} className="p-2.5 border-b border-slate-800 space-y-1.5">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={wordInput}
            onChange={(e) => setWordInput(e.target.value)}
            placeholder="Hedef kelime / terim..."
            className="flex-1 min-w-0 bg-slate-950 border border-slate-700 focus:border-indigo-500 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!wordInput.trim()}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
        <input
          type="text"
          value={noteInput}
          onChange={(e) => setNoteInput(e.target.value)}
          placeholder={`Anlam / not (opsiyonel • s.${currentPage})`}
          className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-lg px-2.5 py-1 text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none"
        />
      </form>

      {/* Yakalanan terimler listesi */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 min-h-[110px]">
        {terms.length === 0 ? (
          <div className="py-6 px-3 text-center text-[11px] text-slate-400">
            Henüz terim yok. Tahtaya <b>Metin (T)</b> ile kelime yazın veya yukarıdan ekleyin.
          </div>
        ) : (
          terms.map((item) => (
            <div
              key={item.id}
              className="px-2.5 py-1.5 rounded-xl bg-slate-950/90 border border-slate-800 flex items-start justify-between gap-2 group"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-indigo-200 break-words">{item.word}</div>
                {item.note && (
                  <div className="text-[10px] text-slate-400 break-words">{item.note}</div>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[9px] font-mono text-slate-500">s.{item.pageNum}</span>
                <button
                  type="button"
                  onClick={() => onRemoveTerm(item.id)}
                  className="p-0.5 rounded text-slate-500 hover:text-rose-400 opacity-75 group-hover:opacity-100 cursor-pointer"
                  title="Sil"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {statusMsg && (
        <div className="mx-2.5 mb-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-[10px] font-bold">
          {statusMsg}
        </div>
      )}

      {/* Tek tıkla aktarım aksiyonları */}
      <div className="p-2.5 border-t border-slate-800 bg-slate-950/70 space-y-1.5">
        <button
          type="button"
          disabled={terms.length === 0}
          onClick={handleExportToFlashcards}
          className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Kelime Kartına / Özete Aktar ({terms.length})</span>
        </button>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            disabled={terms.length === 0}
            onClick={handleCopySummary}
            className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? "OK" : "Kopyala"}</span>
          </button>
          <button
            type="button"
            disabled={terms.length === 0}
            onClick={handleDownloadTxt}
            className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>.TXT</span>
          </button>
          {onShareTerms && (
            <button
              type="button"
              disabled={terms.length === 0}
              onClick={() => {
                onShareTerms(terms);
                flashStatus("✓ Terim listesi odaya gönderildi!");
              }}
              className="py-1.5 px-2 rounded-lg bg-indigo-600/80 hover:bg-indigo-500 disabled:opacity-40 text-white text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
              title="Öğrenci ekranlarına özet terim gönder"
            >
              <Send className="w-3 h-3" />
              <span>Paylaş</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
