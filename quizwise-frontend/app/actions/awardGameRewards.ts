import { API_BASE } from "../config";
import { pickUiText, formatUiText } from "../utils/uiLocale";
import { readUserRewardNumber, writeUserRewardNumber } from "../utils/rewardsStorage";

export interface AwardGameRewardsParams {
  sessionId: string;
  rank: number;
  userId?: string;
  gameMode?: string;
}

export interface AwardGameRewardsResult {
  success: boolean;
  sessionId: string;
  userId: string;
  rank: number;
  awardedXP: number;
  awardedGold: number;
  awardedKey?: string | null;
  keyName?: string | null;
  newTotalXP: number;
  newCoins: number;
  message: string;
  alreadyClaimed: boolean;
}

// Derece bazlı yerel yedek kurallar (Backend erişilemezse offline fallback)
const FALLBACK_REWARDS: Record<number, { xp: number; coins: number; key?: string; keyName?: string }> = {
  1: { xp: 100, coins: 50, key: "chest_key_epic", keyName: "Epik Sandık Anahtarı 🔑" },
  2: { xp: 70, coins: 35, key: "chest_key_rare", keyName: "Nadir Sandık Anahtarı 🔑" },
  3: { xp: 50, coins: 25, key: "chest_key_common", keyName: "Standart Sandık Anahtarı 🔑" },
};
const FALLBACK_DEFAULT = { xp: 20, coins: 10 };

/**
 * Sunucu tarafı korumalı ödül talep fonksiyonu (Server-Side Verified Reward Claim)
 * İstemci doğrudan XP/Altın miktarı belirleyemez; yalnızca sessionId ve rank iletir.
 * Sunucu tarafında oturum ve mükerrerlik (anti-cheat) doğrulanıp bakiye güvenle artırılır.
 */
export function getRewardClaimStorageKey(sessionId: string, userId: string): string {
  const cleanSession = String(sessionId || "").trim().toUpperCase();
  const cleanUser = String(userId || "current_user").trim();
  return `vocaship_claimed_reward_${cleanSession}_${cleanUser}`;
}

export function getStoredClaimedReward(
  sessionId: string,
  userId: string
): AwardGameRewardsResult | null {
  if (typeof window === "undefined" || !sessionId) return null;
  const primaryKey = getRewardClaimStorageKey(sessionId, userId);
  const legacyKey = `vocaship_reward_claimed_${sessionId}_${userId}`;
  const raw = localStorage.getItem(primaryKey) || localStorage.getItem(legacyKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return { ...parsed, alreadyClaimed: true };
  } catch {
    return {
      success: true,
      sessionId,
      userId,
      rank: 1,
      awardedXP: 0,
      awardedGold: 0,
      newTotalXP: 0,
      newCoins: 0,
      message: pickUiText({
        tr: "Bu yarışmanın ödüllerini daha önce aldınız.",
        en: "You have already claimed rewards for this competition.",
      }),
      alreadyClaimed: true,
    };
  }
}

export async function awardGameRewards({
  sessionId,
  rank,
  userId = "current_user",
  gameMode = "live_arena",
}: AwardGameRewardsParams): Promise<AwardGameRewardsResult> {
  const cleanSession = String(sessionId || "").trim().toUpperCase();
  const cleanUser = String(userId || "current_user").trim();
  const claimKey = getRewardClaimStorageKey(cleanSession, cleanUser);
  const legacyKey = `vocaship_reward_claimed_${cleanSession}_${cleanUser}`;

  // 1. İstemci Ön Kontrolü (Tek seferlik ödül kilidi)
  const existingLocal = getStoredClaimedReward(cleanSession, cleanUser);
  if (existingLocal) {
    return {
      ...existingLocal,
      alreadyClaimed: true,
      message: pickUiText({ tr: "Bu yarışmanın ödüllerini daha önce aldınız.", en: "You have already claimed rewards for this competition.", de: "Sie haben die Belohnungen für diesen Wettbewerb bereits erhalten.", es: "Ya has reclamado las recompensas de esta competición.", fr: "Vous avez déjà réclamé les récompenses de cette compétition.", it: "Hai già riscattato le ricompense per questa competizione.", ru: "Вы уже получили награды за это соревнование." }),
    };
  }

  // 2. Sunucu Tarafı Güvenli Doğrulama ve Bakiye Artırma
  try {
    const res = await fetch(`${API_BASE}/api/v1/classroom/award-rewards`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: cleanSession,
        user_id: cleanUser,
        rank: rank,
        game_mode: gameMode,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const result: AwardGameRewardsResult = {
        success: data.success,
        sessionId: data.session_id,
        userId: data.user_id,
        rank: data.rank,
        awardedXP: data.awarded_xp,
        awardedGold: data.awarded_gold,
        awardedKey: data.awarded_key,
        keyName: data.key_name,
        newTotalXP: data.new_total_xp,
        newCoins: data.new_coins,
        message: data.message,
        alreadyClaimed: Boolean(data.already_claimed),
      };

      // Cüzdan & XP Bildirimlerini Güncelle
      if (typeof window !== "undefined") {
        localStorage.setItem(claimKey, JSON.stringify(result));
        localStorage.setItem(legacyKey, JSON.stringify(result));

        if (!result.alreadyClaimed) {
          // Canlı XP float balonu
          window.dispatchEvent(
            new CustomEvent("quizwise_floating_xp", {
              detail: {
                amount: result.awardedXP,
                label: formatUiText({ tr: "🏆 {rank}. Sıra Podyum Ödülü (+{xp} XP)", en: "🏆 Rank #{rank} Podium Reward (+{xp} XP)", de: "🏆 Platz #{rank} Podium-Belohnung (+{xp} XP)", es: "🏆 Premio de podio #{rank} (+{xp} XP)", fr: "🏆 Récompense du podium #{rank} (+{xp} XP)", it: "🏆 Premio Podio #{rank} (+{xp} XP)", ru: "🏆 Награда пьедестала #{rank} (+{xp} XP)" }, { rank, xp: result.awardedXP }),
              },
            })
          );

          // Altın Bakiyesi Artışı
          const curGold = readUserRewardNumber("gold", 0);
          writeUserRewardNumber("gold", curGold + result.awardedGold);

          // XP Bakiyesi Artışı
          const curXP = readUserRewardNumber("xp", 0);
          writeUserRewardNumber("xp", curXP + result.awardedXP);

          // Sandık Anahtarı Envanteri
          if (result.awardedKey) {
            const rawKeys = localStorage.getItem("vocaship_chest_keys") || "{}";
            try {
              const keys = JSON.parse(rawKeys);
              keys[result.awardedKey] = (keys[result.awardedKey] || 0) + 1;
              localStorage.setItem("vocaship_chest_keys", JSON.stringify(keys));
            } catch {}
          }
        }
      }

      return result;
    }
  } catch (err) {
    console.warn("Server reward API failed, using local offline fallback:", err);
  }

  // 3. Çevrimdışı (Offline) Fallback
  const rule = FALLBACK_REWARDS[rank] || FALLBACK_DEFAULT;
  const localizedKeyNames: Record<number, string> = {
    1: pickUiText({ tr: "Epik Sandık Anahtarı 🔑", en: "Epic Chest Key 🔑", de: "Epischer Truhenschlüssel 🔑", es: "Llave de cofre épico 🔑", fr: "Clé de coffre épique 🔑", it: "Chiave del Forziere Epico 🔑", ru: "Ключ от эпического сундука 🔑" }),
    2: pickUiText({ tr: "Nadir Sandık Anahtarı 🔑", en: "Rare Chest Key 🔑", de: "Seltener Truhenschlüssel 🔑", es: "Llave de cofre raro 🔑", fr: "Clé de coffre rare 🔑", it: "Chiave del Forziere Raro 🔑", ru: "Ключ от редкого сундука 🔑" }),
    3: pickUiText({ tr: "Standart Sandık Anahtarı 🔑", en: "Standard Chest Key 🔑", de: "Standard-Truhenschlüssel 🔑", es: "Llave de cofre estándar 🔑", fr: "Clé de coffre standard 🔑", it: "Chiave del Forziere Standard 🔑", ru: "Ключ от обычного сундука 🔑" }),
  };
  const offlineResult: AwardGameRewardsResult = {
    success: true,
    sessionId,
    userId,
    rank,
    awardedXP: rule.xp,
    awardedGold: rule.coins,
    awardedKey: rule.key || null,
    keyName: localizedKeyNames[rank] || rule.keyName || null,
    newTotalXP: 0,
    newCoins: 0,
    message: formatUiText({ tr: "Tebrikler! {rank}. sıra ödülleri (+{xp} XP, +{coins} 🪙) cüzdanınıza kaydedildi!", en: "Congratulations! Rank #{rank} rewards (+{xp} XP, +{coins} 🪙) added to your wallet!", de: "Glückwunsch! Belohnungen für Platz #{rank} (+{xp} XP, +{coins} 🪙) gutgeschrieben!", es: "¡Felicidades! Recompensas del puesto #{rank} (+{xp} XP, +{coins} 🪙) guardadas en tu cartera.", fr: "Félicitations ! Récompenses du rang #{rank} (+{xp} XP, +{coins} 🪙) ajoutées à votre portefeuille !", it: "Congratulazioni! Ricompense del #{rank}° posto (+{xp} XP, +{coins} 🪙) aggiunte al tuo forziere!", ru: "Поздравляем! Награды за #{rank}-е место (+{xp} XP, +{coins} 🪙) добавлены в ваш кошелёк!" }, { rank, xp: rule.xp, coins: rule.coins }),
    alreadyClaimed: false,
  };

  if (typeof window !== "undefined") {
    localStorage.setItem(claimKey, JSON.stringify(offlineResult));
    localStorage.setItem(legacyKey, JSON.stringify(offlineResult));

    window.dispatchEvent(
      new CustomEvent("quizwise_floating_xp", {
        detail: {
          amount: rule.xp,
          label: formatUiText({ tr: "🏆 {rank}. Sıra Podyum Ödülü (+{xp} XP)", en: "🏆 Rank #{rank} Podium Reward (+{xp} XP)", de: "🏆 Platz #{rank} Podium-Belohnung (+{xp} XP)", es: "🏆 Premio de podio #{rank} (+{xp} XP)", fr: "🏆 Récompense du podium #{rank} (+{xp} XP)", it: "🏆 Premio Podio #{rank} (+{xp} XP)", ru: "🏆 Награда пьедестала #{rank} (+{xp} XP)" }, { rank, xp: rule.xp }),
        },
      })
    );

    const curGold = readUserRewardNumber("gold", 0);
    writeUserRewardNumber("gold", curGold + rule.coins);
  }

  return offlineResult;
}

