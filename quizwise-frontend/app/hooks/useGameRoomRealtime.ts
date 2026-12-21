"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../utils/supabaseClient";
import { normalizePinCode } from "../utils/pinCodes";

export interface RealtimeRoomPlayer {
  id: string;
  name: string;
  avatar: string;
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
}

interface UseGameRoomRealtimeOptions {
  roomCode: string;
  role: "host" | "player";
  userId: string;
  userName: string;
  avatar?: string;
  mode?: string;
  durationGoal?: string;
  roomName?: string;
  status?: "lobby" | "running" | "ended";
  enabled?: boolean;
  onRoomState?: (state: Partial<RealtimeHostState>) => void;
  onStartGame?: (payload: { mode: string; durationGoal?: string }) => void;
}

export function useGameRoomRealtime({
  roomCode,
  role,
  userId,
  userName,
  avatar = "🦊",
  mode = "coop_boss",
  durationGoal = "boss_barrage",
  roomName = "Sosyal Oyun Odası",
  status = "lobby",
  enabled = true,
  onRoomState,
  onStartGame,
}: UseGameRoomRealtimeOptions) {
  const normalizedCode = normalizePinCode(roomCode, "GAM");
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [presencePlayers, setPresencePlayers] = useState<RealtimeRoomPlayer[]>([]);
  const [hostPresence, setHostPresence] = useState<RealtimeHostState | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const latestHostMetaRef = useRef({
    userId,
    userName,
    avatar,
    mode,
    durationGoal,
    roomName,
    status,
  });
  const onRoomStateRef = useRef(onRoomState);
  const onStartGameRef = useRef(onStartGame);

  latestHostMetaRef.current = {
    userId,
    userName,
    avatar,
    mode,
    durationGoal,
    roomName,
    status,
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
            };
          } else if (entry.role === "player" && entry.id) {
            const pid = String(entry.id);
            playersMap.set(pid, {
              id: pid,
              name: String(entry.name || "Oyuncu"),
              avatar: String(entry.avatar || "🦊"),
              status: entry.status === "in_game" ? "in_game" : "ready",
              joinedAt: entry.joinedAt ? String(entry.joinedAt) : undefined,
            });
          }
        }
      });

      setPresencePlayers(Array.from(playersMap.values()));
      setHostPresence(detectedHost);

      if (detectedHost && onRoomStateRef.current) {
        onRoomStateRef.current(detectedHost);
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
      .on("broadcast", { event: "room_state" }, ({ payload }: { payload: any }) => {
        if (!active || !payload) return;
        if (role === "player") {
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
          }));
          if (onRoomStateRef.current) {
            onRoomStateRef.current(payload);
          }
          if (payload.status === "running" && onStartGameRef.current) {
            onStartGameRef.current({
              mode: String(payload.mode || "coop_boss"),
              durationGoal: payload.durationGoal ? String(payload.durationGoal) : undefined,
            });
          }
        }
      })
      .on("broadcast", { event: "start_game" }, ({ payload }: { payload: any }) => {
        if (!active || role !== "player") return;
        if (onStartGameRef.current) {
          onStartGameRef.current({
            mode: String(payload?.mode || "coop_boss"),
            durationGoal: payload?.durationGoal ? String(payload.durationGoal) : undefined,
          });
        }
      })
      .on("broadcast", { event: "request_state" }, () => {
        if (!active || role !== "host") return;
        const meta = latestHostMetaRef.current;
        channel
          .send({
            type: "broadcast",
            event: "room_state",
            payload: {
              hostId: meta.userId,
              hostName: meta.userName,
              mode: meta.mode,
              durationGoal: meta.durationGoal,
              roomName: meta.roomName,
              status: meta.status,
            },
          })
          .catch(() => {});
      })
      .subscribe(async (subStatus: string) => {
        if (!active) return;
        if (subStatus === "SUBSCRIBED") {
          setIsSubscribed(true);
          const meta = latestHostMetaRef.current;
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
                updatedAt: new Date().toISOString(),
              });
            } else {
              await channel.track({
                id: meta.userId,
                name: meta.userName,
                avatar: meta.avatar || "🦊",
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

  // Host ayarları veya oyuncu adı değiştiğinde presence + broadcast güncelle
  useEffect(() => {
    const channel = channelRef.current;
    if (!channel || !isSubscribed) return;

    if (role === "host") {
      channel
        .track({
          id: userId,
          name: userName,
          role: "host",
          mode,
          durationGoal,
          roomName,
          status,
          updatedAt: new Date().toISOString(),
        })
        .catch(() => {});

      channel
        .send({
          type: "broadcast",
          event: "room_state",
          payload: {
            hostId: userId,
            hostName: userName,
            mode,
            durationGoal,
            roomName,
            status,
          },
        })
        .catch(() => {});
    } else {
      channel
        .track({
          id: userId,
          name: userName,
          avatar: avatar || "🦊",
          role: "player",
          status: "ready",
          updatedAt: new Date().toISOString(),
        })
        .catch(() => {});
    }
  }, [isSubscribed, role, userId, userName, avatar, mode, durationGoal, roomName, status]);

  const broadcastStartGame = useCallback(
    async (launchMode: string, launchDuration?: string) => {
      const channel = channelRef.current;
      if (!channel) return;
      try {
        await channel.send({
          type: "broadcast",
          event: "start_game",
          payload: {
            mode: launchMode,
            durationGoal: launchDuration,
            startedAt: new Date().toISOString(),
          },
        });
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
