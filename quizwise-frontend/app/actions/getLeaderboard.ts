import { API_BASE } from "../config";

export interface LeaderboardEntry {
  rank: number;
  user_id: string;
  name: string;
  avatar: string;
  total_xp: number;
  level: number;
  title: string;
  badge: string;
  streak_days: number;
  is_current_user: boolean;
  weekly_xp?: number;
  all_time_xp?: number;
  league_tier?: string;
}

export interface LeaderboardResponse {
  timeframe: string;
  scope?: "league" | "classroom" | string;
  league_tier?: "Bronz" | "Gümüş" | "Altın" | "Elmas" | string;
  cohort_number?: number;
  cohort_capacity?: number;
  current_user_opt_in?: boolean;
  is_current_user_ranked?: boolean;
  current_user_rank: number;
  current_user_weekly_xp?: number;
  current_user_all_time_xp?: number;
  total_participants: number;
  class_id?: string | null;
  class_name?: string | null;
  class_code?: string | null;
  is_current_user_teacher?: boolean;
  entries: LeaderboardEntry[];
}

export interface LeaderboardOptInResult {
  user_id: string;
  leaderboard_opt_in: boolean;
  total_xp: number;
  weekly_xp: number;
  message: string;
}

const cleanBase = () => API_BASE.replace(/\/+$/, "");

const SIMULATED_ID_PREFIXES = ["sim-", "bot-", "mock-", "fake-", "demo-"];
const PLACEHOLDER_USER_ID = "00000000-0000-0000-0000-000000000001";

/**
 * Herhangi bir eski/simülasyon bot kaydının (sim-user-*, bot-*, demo-* vb.)
 * podyuma sızmasını önleyen savunma filtresi. Yalnızca gerçek kullanıcıları bırakır.
 */
export function filterRealLeaderboardEntries(entries: LeaderboardEntry[] = []): LeaderboardEntry[] {
  const realOnly = entries.filter((entry) => {
    const uid = String(entry?.user_id || "").trim().toLowerCase();
    if (!uid || uid === PLACEHOLDER_USER_ID) return false;
    if (SIMULATED_ID_PREFIXES.some((prefix) => uid.startsWith(prefix))) return false;
    return true;
  });

  return realOnly.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}

function sanitizeLeaderboardResponse(raw: LeaderboardResponse): LeaderboardResponse {
  const realEntries = filterRealLeaderboardEntries(Array.isArray(raw.entries) ? raw.entries : []);
  const me = realEntries.find((e) => e.is_current_user);
  return {
    ...raw,
    entries: realEntries,
    total_participants: realEntries.length,
    is_current_user_ranked: Boolean(me),
    current_user_rank: me ? me.rank : 0,
  };
}

/**
 * Platform geneli 30 kişilik Arena Ligi veya Kalıcı Şeref Kürsüsü verisini getirir.
 * Yalnızca gerçek kayıtlı ve leaderboard_opt_in === true olan kullanıcıları döner.
 */
export async function getLeaderboard(
  timeframe: "weekly" | "all_time" = "weekly",
  userId?: string,
  activity: "all" | "reading" | "games" = "all"
): Promise<LeaderboardResponse> {
  const query = new URLSearchParams({
    timeframe,
    scope: "league",
    activity,
  });
  if (userId) query.append("user_id", userId);

  try {
    const res = await fetch(`${cleanBase()}/api/v1/gamification/leaderboard?${query.toString()}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    if (res.ok) {
      return sanitizeLeaderboardResponse(await res.json());
    }
  } catch (err) {
    console.warn("getLeaderboard failed:", err);
  }

  return {
    timeframe,
    scope: "league",
    league_tier: "Bronz",
    cohort_number: 1,
    cohort_capacity: 30,
    current_user_opt_in: false,
    is_current_user_ranked: false,
    current_user_rank: 0,
    current_user_weekly_xp: 0,
    current_user_all_time_xp: 0,
    total_participants: 0,
    entries: [],
  };
}

/**
 * İzole Sınıf İçi Podyum (class_id bazlı) sıralamasını getirir.
 * Yalnızca o sınıfa kayıtlı ve leaderboard_opt_in === true olan öğrencileri döner;
 * sınıf eğitmeni asla podyuma rakip olarak eklenmez.
 */
export async function getClassLeaderboard(
  classId: string,
  userId?: string,
  timeframe: "weekly" | "all_time" = "weekly",
  activity: "all" | "reading" | "games" = "all"
): Promise<LeaderboardResponse> {
  const query = new URLSearchParams({
    timeframe,
    scope: "classroom",
    class_id: classId,
    activity,
  });
  if (userId) query.append("user_id", userId);

  try {
    const res = await fetch(`${cleanBase()}/api/v1/gamification/leaderboard?${query.toString()}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    if (res.ok) {
      return sanitizeLeaderboardResponse(await res.json());
    }
  } catch (err) {
    console.warn("getClassLeaderboard failed:", err);
  }

  return {
    timeframe,
    scope: "classroom",
    league_tier: "Bronz",
    cohort_number: 1,
    cohort_capacity: 30,
    current_user_opt_in: false,
    is_current_user_ranked: false,
    current_user_rank: 0,
    current_user_weekly_xp: 0,
    current_user_all_time_xp: 0,
    total_participants: 0,
    class_id: classId,
    is_current_user_teacher: false,
    entries: [],
  };
}

/**
 * Kullanıcının liderlik tablosunda görünme (opt-in) gizlilik tercihini günceller.
 */
export async function updateLeaderboardOptIn(
  userId: string,
  optIn: boolean
): Promise<LeaderboardOptInResult | null> {
  if (!userId) return null;
  try {
    const res = await fetch(`${cleanBase()}/api/v1/gamification/leaderboard/opt-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        leaderboard_opt_in: Boolean(optIn),
      }),
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    console.warn("updateLeaderboardOptIn failed:", err);
  }
  return null;
}
