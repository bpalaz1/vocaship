"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../utils/supabaseClient";
import { normalizePinCode } from "../utils/pinCodes";

export interface SharedRoomDeckCard {
  id: string;
  word: string;
  translation: string;
  meaning?: string;
  phonetic?: string;
}

export interface RealtimeRoomPlayer {
  id: string;
  name: string;
  avatarUrl?: string;
  status: "ready" | "in_game";
  joinedAt?: string;
}

export interface RealtimeHostState {
  hostId: string;
  hostName: string;
  mode: string;
  durationGoal: string;
  roomName: string;
  status: "lobby" | "running" | "ended";
  deckId?: string;
  deckTitle?: string;
  deckCards?: SharedRoomDeckCard[];
}

interface UseGameRoomRealtimeOptions {
  roomCode: string;
  role: "host" | "player";
  userId: string;
  userName: string;
  avatarUrl?: string;
  mode?: string;
  durationGoal?: string;
  roomName?: string;
  status?: "lobby" | "running" | "ended";
  deckId?: string;
  deckTitle?: string;
  deckCards?: SharedRoomDeckCard[];
  enabled?: boolean;
  onRoomState?: (state: Partial<RealtimeHostState>) => void;
  onStartGame?: (payload: {
    mode: string;
    durationGoal?: string;
    deckId?: string;
    deckTitle?: string;
    deckCards?: SharedRoomDeckCard[];
  }) => void;
}

export function sanitizeSharedCards(
  raw?: Array<{ id?: string; word?: string; translation?: string; meaning?: string; phonetic?: string }> | null
): SharedRoomDeckCard[] {
  if (!Array.isArray(raw)) return [];
  const out: SharedRoomDeckCard[] = [];
  for (let i = 0; i < raw.length && out.length < 120; i++) {
    const c = raw[i];
    const word = String(c?.word || "").trim();
    const translation = String(c?.translation || c?.meaning || "").trim();
    if (!word || !translation) continue;
    out.push({
      id: String(c?.id || `card-${i}`),
      word,
      translation,
      meaning: translation,
      phonetic: c?.phonetic ? String(c.phonetic).trim() : undefined,
    });
  }
  return out;
}

export function useGameRoomRealtime({
  roomCode,
  role,
  userId,
  userName,
  avatarUrl = "",
  mode = "coop_boss",
  durationGoal = "boss_barrage",
  roomName = "Sosyal Oyun Odası",
  status = "lobby",
  deckId = "",
  deckTitle = "",
  deckCards = [],
  enabled = true,
  onRoomState,
  onStartGame,
}: UseGameRoomRealtimeOptions) {
  const normalizedCode = normalizePinCode(roomCode, "GAM");
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [presencePlayers, setPresencePlayers] = useState<RealtimeRoomPlayer[]>([]);
  const [hostPresence, setHostPresence] = useState<RealtimeHostState | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const latestMetaRef = useRef({
    userId,
    userName,
    avatarUrl,
    mode,
    durationGoal,
    roomName,
    status,
    deckId,
    deckTitle,
    deckCards,
  });
  const onRoomStateRef = useRef(onRoomState);
  const onStartGameRef = useRef(onStartGame);

  latestMetaRef.current = {
    userId,
    userName,
    avatarUrl,
    mode,
    durationGoal,
    roomName,
    status,
    deckId,
    deckTitle,
    deckCards,
  };
  onRoomStateRef.current = onRoomState;
  onStartGameRef.current = onStartGame;

  const syncFromPresence = useCallback((channel: RealtimeChannel) => {
    try {
      const state = channel.presenceState() as Record<string, Array<Record<string, any>>>;
      const playersMap = new Map<string, RealtimeRoomPlayer>();
      let detectedHost: RealtimeHostState | null = null;

      Object.values(state || {}).forEach((entries) => {
        if (!Array.isArray(entries)) return;
        for (const entry of entries) {
          if (!entry || typeof entry !== "object") continue;
          if (entry.role === "host") {
            detectedHost = {
              hostId: String(entry.id || ""),
              hostName: String(entry.name || "Host"),
              mode: String(entry.mode || "coop_boss"),
              durationGoal: String(entry.durationGoal || "boss_barrage"),
              roomName: String(entry.roomName || "Sosyal Oyun Odası"),
              status:
                entry.status === "running" || entry.status === "ended"
                  ? entry.status
                  : "lobby",
              deckTitle: entry.deckTitle ? String(entry.deckTitle) : undefined,
            };
          } else if (entry.role === "player" && entry.id) {
            const pid = String(entry.id);
            playersMap.set(pid, {
              id: pid,
              name: String(entry.name || "Oyuncu"),
              avatarUrl: typeof entry.avatarUrl === "string" ? entry.avatarUrl : "",
              status: entry.status === "in_game" ? "in_game" : "ready",
              joinedAt: entry.joinedAt ? String(entry.joinedAt) : undefined,
            });
          }
        }
      });

      setPresencePlayers(Array.from(playersMap.values()));
      if (detectedHost) {
        setHostPresence((prev) => ({
          ...detectedHost!,
          deckCards: prev?.deckCards,
        }));
        if (onRoomStateRef.current) {
          onRoomStateRef.current(detectedHost);
        }
      } else {
        setHostPresence(null);
      }
    } catch {
      // Presence parse hatasını sessizce yut
    }
  }, []);

  useEffect(() => {
    if (!enabled || !normalizedCode || !userId) return;

    const channelName = `game-room-${normalizedCode.toUpperCase()}`;
    const presenceKey = `${role}:${userId}`;
    let active = true;

    const channel = supabase.channel(channelName, {
      config: {
        presence: { key: presenceKey },
        broadcast: { self: false },
      },
    });
    channelRef.current = channel;

    const handleRoomInitPayload = (payload: any) => {
      if (!active || !payload || role !== "player") return;
      const cards = sanitizeSharedCards(payload.deckCards);
      setHostPresence((prev) => ({
        hostId: String(payload.hostId || prev?.hostId || ""),
        hostName: String(payload.hostName || prev?.hostName || "Host"),
        mode: String(payload.mode || prev?.mode || "coop_boss"),
        durationGoal: String(payload.durationGoal || prev?.durationGoal || "boss_barrage"),
        roomName: String(payload.roomName || prev?.roomName || "Sosyal Oyun Odası"),
        status:
          payload.status === "running" || payload.status === "ended"
            ? payload.status
            : "lobby",
        deckTitle: payload.deckTitle ? String(payload.deckTitle) : prev?.deckTitle,
        deckCards: cards.length > 0 ? cards : prev?.deckCards,
      }));
      if (onRoomStateRef.current) {
        onRoomStateRef.current({
          ...payload,
          deckCards: cards.length > 0 ? cards : undefined,
        });
      }
      if (payload.status === "running" && onStartGameRef.current) {
        onStartGameRef.current({
          mode: String(payload.mode || "coop_boss"),
          durationGoal: payload.durationGoal ? String(payload.durationGoal) : undefined,
          deckTitle: payload.deckTitle ? String(payload.deckTitle) : undefined,
          deckCards: cards.length > 0 ? cards : undefined,
        });
      }
    };

    channel
      .on("presence", { event: "sync" }, () => {
        if (!active) return;
        syncFromPresence(channel);
      })
      .on("presence", { event: "join" }, () => {
        if (!active) return;
        syncFromPresence(channel);
      })
      .on("presence", { event: "leave" }, () => {
        if (!active) return;
        syncFromPresence(channel);
      })
      .on("broadcast", { event: "room-init" }, ({ payload }: { payload: any }) => {
        handleRoomInitPayload(payload);
      })
      .on("broadcast", { event: "deck-changed" }, ({ payload }: { payload: any }) => {
        handleRoomInitPayload(payload);
      })
      .on("broadcast", { event: "room_state" }, ({ payload }: { payload: any }) => {
        handleRoomInitPayload(payload);
      })
      .on("broadcast", { event: "start_game" }, ({ payload }: { payload: any }) => {
        if (!active || role !== "player") return;
        const cards = sanitizeSharedCards(payload?.deckCards);
        const resolvedMode = String(payload?.gameMode || payload?.mode || "coop_boss");
        if (onStartGameRef.current) {
          onStartGameRef.current({
            mode: resolvedMode,
            durationGoal: payload?.durationGoal ? String(payload.durationGoal) : undefined,
            deckTitle: payload?.deckTitle ? String(payload.deckTitle) : undefined,
            deckCards: cards.length > 0 ? cards : undefined,
          });
        }
      })
      .on("broadcast", { event: "game-start" }, ({ payload }: { payload: any }) => {
        if (!active || role !== "player") return;
        const cards = sanitizeSharedCards(payload?.deckCards);
        const resolvedMode = String(payload?.gameMode || payload?.mode || "coop_boss");
        if (onStartGameRef.current) {
          onStartGameRef.current({
            mode: resolvedMode,
            durationGoal: payload?.durationGoal ? String(payload.durationGoal) : undefined,
            deckTitle: payload?.deckTitle ? String(payload.deckTitle) : undefined,
            deckCards: cards.length > 0 ? cards : undefined,
          });
        }
      })
      .on("broadcast", { event: "request_state" }, () => {
        if (!active || role !== "host") return;
        const meta = latestMetaRef.current;
        const sharedCards = sanitizeSharedCards(meta.deckCards);
        channel
          .send({
            type: "broadcast",
            event: "room-init",
            payload: {
              hostId: meta.userId,
              hostName: meta.userName,
              mode: meta.mode,
              durationGoal: meta.durationGoal,
              roomName: meta.roomName,
              status: meta.status,
              deckId: meta.deckId,
              deckTitle: meta.deckTitle,
              deckCards: sharedCards,
            },
          })
          .catch(() => {});
      })
      .subscribe(async (subStatus: string) => {
        if (!active) return;
        if (subStatus === "SUBSCRIBED") {
          setIsSubscribed(true);
          const meta = latestMetaRef.current;
          try {
            if (role === "host") {
              await channel.track({
                id: meta.userId,
                name: meta.userName,
                role: "host",
                mode: meta.mode,
                durationGoal: meta.durationGoal,
                roomName: meta.roomName,
                status: meta.status,
                deckTitle: meta.deckTitle,
                updatedAt: new Date().toISOString(),
              });
            } else {
              await channel.track({
                id: meta.userId,
                name: meta.userName,
                avatarUrl: meta.avatarUrl || "",
                role: "player",
                status: "ready",
                joinedAt: new Date().toISOString(),
              });
              await channel.send({
                type: "broadcast",
                event: "request_state",
                payload: { playerId: meta.userId },
              });
            }
          } catch {}
        } else if (subStatus === "CLOSED" || subStatus === "CHANNEL_ERROR") {
          setIsSubscribed(false);
        }
      });

    return () => {
      active = false;
      setIsSubscribed(false);
      channelRef.current = null;
      try {
        supabase.removeChannel(channel);
      } catch {}
    };
  }, [enabled, normalizedCode, role, userId, syncFromPresence]);

  // Host ayarları/destesi veya oyuncu profili değiştiğinde presence + room-init broadcast güncelle
  useEffect(() => {
    const channel = channelRef.current;
    if (!channel || !isSubscribed) return;

    if (role === "host") {
      const sharedCards = sanitizeSharedCards(deckCards);
      channel
        .track({
          id: userId,
          name: userName,
          role: "host",
          mode,
          durationGoal,
          roomName,
          status,
          deckTitle,
          updatedAt: new Date().toISOString(),
        })
        .catch(() => {});

      channel
        .send({
          type: "broadcast",
          event: "room-init",
          payload: {
            hostId: userId,
            hostName: userName,
            mode,
            durationGoal,
            roomName,
            status,
            deckId,
            deckTitle,
            deckCards: sharedCards,
          },
        })
        .catch(() => {});

      if (deckId || deckTitle) {
        channel
          .send({
            type: "broadcast",
            event: "deck-changed",
            payload: {
              hostId: userId,
              hostName: userName,
              mode,
              durationGoal,
              roomName,
              status,
              deckId,
              deckTitle,
              deckCards: sharedCards,
            },
          })
          .catch(() => {});
      }
    } else {
      channel
        .track({
          id: userId,
          name: userName,
          avatarUrl: avatarUrl || "",
          role: "player",
          status: "ready",
          updatedAt: new Date().toISOString(),
        })
        .catch(() => {});
    }
  }, [isSubscribed, role, userId, userName, avatarUrl, mode, durationGoal, roomName, status, deckId, deckTitle, deckCards]);

  const broadcastStartGame = useCallback(
    async (
      launchMode: string,
      launchDuration?: string,
      launchDeckTitle?: string,
      launchDeckCards?: SharedRoomDeckCard[]
    ) => {
      const channel = channelRef.current;
      if (!channel) return;
      try {
        const startPayload = {
          mode: launchMode,
          gameMode: launchMode,
          durationGoal: launchDuration,
          deckTitle: launchDeckTitle || latestMetaRef.current.deckTitle || "",
          deckCards: sanitizeSharedCards(launchDeckCards || latestMetaRef.current.deckCards),
          startedAt: new Date().toISOString(),
        };
        await Promise.all([
          channel.send({
            type: "broadcast",
            event: "start_game",
            payload: startPayload,
          }),
          channel.send({
            type: "broadcast",
            event: "game-start",
            payload: startPayload,
          }),
        ]);
      } catch {}
    },
    []
  );

  return {
    channelName: normalizedCode ? `game-room-${normalizedCode.toUpperCase()}` : "",
    isSubscribed,
    presencePlayers,
    hostPresence,
    broadcastStartGame,
  };
}
