export function extractErrorMessage(
  err: unknown,
  fallback = "Bir hata oluştu."
): string {
  if (typeof err === "string") {
    const trimmed = err.trim();
    if (trimmed && trimmed !== "[object Object]") return trimmed;
    return fallback;
  }

  if (err && typeof err === "object") {
    const e = err as Record<string, any>;
    if (
      typeof e.message === "string" &&
      e.message.trim() &&
      e.message.trim() !== "[object Object]"
    ) {
      return e.message.trim();
    }
    if (
      typeof e.detail === "string" &&
      e.detail.trim() &&
      e.detail.trim() !== "[object Object]"
    ) {
      return e.detail.trim();
    }
    if (Array.isArray(e.detail) && e.detail.length > 0) {
      const joined = e.detail
        .map((item: any) =>
          typeof item === "string"
            ? item
            : typeof item?.msg === "string"
            ? item.msg
            : typeof item?.message === "string"
            ? item.message
            : ""
        )
        .filter(Boolean)
        .join(" • ");
      if (joined) return joined;
    }
    if (e.detail && typeof e.detail === "object") {
      if (typeof e.detail.message === "string" && e.detail.message.trim()) {
        return e.detail.message.trim();
      }
      if (typeof e.detail.error === "string" && e.detail.error.trim()) {
        return e.detail.error.trim();
      }
      if (typeof e.detail.detail === "string" && e.detail.detail.trim()) {
        return e.detail.detail.trim();
      }
    }
    if (
      typeof e.error === "string" &&
      e.error.trim() &&
      e.error.trim() !== "[object Object]"
    ) {
      return e.error.trim();
    }
  }

  return fallback;
}
