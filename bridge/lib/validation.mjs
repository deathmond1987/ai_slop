export const FEED_TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

export function isValidFeedToken(token) {
  return typeof token === "string" && FEED_TOKEN_RE.test(token);
}

export function isValidIcs(body) {
  if (typeof body !== "string") return false;
  if (!body.trimStart().startsWith("BEGIN:VCALENDAR")) return false;
  return body.includes("END:VCALENDAR");
}

export function parseGeneratedAt(value) {
  if (value == null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const asNumber = Number(trimmed);
    if (Number.isFinite(asNumber)) return Math.trunc(asNumber);
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}