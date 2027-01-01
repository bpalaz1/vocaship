"use client";

import React from "react";
import { MessageSquare, Send } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";

export interface LiveRoomChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  isHost: boolean;
  text: string;
  timestamp: number;
}

export function playChatPing(): void {
  try {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.06);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.12);
    osc.onended = () => {
      try {
        void ctx.close();
      } catch {}
    };
  } catch {
    // Autoplay veya ses kısıtlarını sessizce yoksay
  }
}

export interface LiveRoomChatPanelProps {
  messages: LiveRoomChatMessage[];
  localIdentity: string;
  input: string;
  onInputChange: (val: string) => void;
  onSend: () => void;
  chatEndRef: React.RefObject<HTMLDivElement | null>;
  badgeLabel?: string;
}

export function LiveRoomChatPanel({
  messages,
  localIdentity,
  input,
  onInputChange,
  onSend,
  chatEndRef,
  badgeLabel,
}: LiveRoomChatPanelProps) {
  const { t } = useLanguage();
  const hostBadge = badgeLabel || t("board_chat_teacher_badge", "Eğitmen");

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-slate-950/50 rounded-2xl border border-slate-200 dark:border-slate-800/80">
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-2 scrollbar-thin">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 text-slate-600 dark:text-slate-400 gap-2">
            <MessageSquare className="w-6 h-6 text-slate-400 dark:text-slate-600" />
            <p className="text-[11px] leading-snug">
              {t("board_chat_empty", "Henüz mesaj yok. İlk mesajı siz yazın!")}
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isSelf = Boolean(localIdentity && m.senderId === localIdentity);
            const timeStr = new Date(m.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });
            return (
              <div
                key={m.id}
                className={`flex flex-col max-w-[92%] ${
                  isSelf ? "ml-auto items-end" : "mr-auto items-start"
                }`}
              >
                <div className="flex items-center gap-1.5 mb-0.5 px-0.5">
                  <span className="text-[10px] font-semibold truncate max-w-[140px] text-slate-900 dark:text-slate-100">
                    {m.senderName}
                  </span>
                  {m.isHost && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white dark:bg-indigo-500/30 dark:text-indigo-200 text-[8px] font-bold uppercase tracking-wide leading-none">
                      {hostBadge}
                    </span>
                  )}
                  <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">
                    {timeStr}
                  </span>
                </div>
                <div
                  className={`px-2.5 py-1.5 rounded-xl border text-xs leading-snug whitespace-pre-wrap break-words ${
                    m.isHost
                      ? "bg-indigo-600 border-indigo-700 text-white font-medium dark:bg-indigo-600/30 dark:border-indigo-500/40 dark:text-indigo-50"
                      : isSelf
                      ? "bg-emerald-600 border-emerald-700 text-white font-medium dark:bg-emerald-600/30 dark:border-emerald-500/40 dark:text-emerald-50"
                      : "bg-slate-200 border-slate-300 text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={chatEndRef} />
      </div>

      <div className="shrink-0 p-1.5 border-t border-slate-300 bg-slate-50 dark:border-slate-800/80 dark:bg-slate-900/90 flex items-end gap-1.5">
        <textarea
          rows={1}
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSend();
            }
          }}
          placeholder={t("board_chat_placeholder", "Mesaj yazın...")}
          className="flex-1 min-w-0 max-h-20 resize-none px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-500 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100 dark:placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
        />
        <button
          type="button"
          onClick={onSend}
          disabled={!input.trim()}
          className="p-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white transition cursor-pointer shrink-0 active:scale-95"
          title={t("board_chat_send", "Gönder")}
          aria-label={t("board_chat_send", "Gönder")}
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
