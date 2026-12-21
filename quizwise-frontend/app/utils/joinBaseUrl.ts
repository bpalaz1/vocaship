export const DEFAULT_PUBLIC_APP_URL = "https://vocaship.vercel.app";

/**
 * SSR ve ilk istemci render'ında birebir aynı başlangıç değerini döndürür
 * (hydration uyumsuzluğunu önler).
 */
export function getInitialJoinBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, "");
  }
  return DEFAULT_PUBLIC_APP_URL;
}

/**
 * QR kodları ve kopyalanan davet linkleri için telefondan her zaman erişilebilir temel URL'yi döndürür.
 * - Önce NEXT_PUBLIC_APP_URL ortam değişkenini kontrol eder.
 * - Tanımlı değilse ve mevcut host localhost / 127.0.0.1 ise canlı adresi (https://vocaship.vercel.app) kullanır.
 * - Yerel ağ IP'si (192.168.x.x) veya canlı alan adı üzerinden açıldıysa window.location.origin değerini korur.
 */
export function getJoinBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, "");
  }
  if (typeof window === "undefined") {
    return DEFAULT_PUBLIC_APP_URL;
  }
  const { hostname, origin } = window.location;
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") {
    return DEFAULT_PUBLIC_APP_URL;
  }
  return origin.replace(/\/+$/, "");
}
