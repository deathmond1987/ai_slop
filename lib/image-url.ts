const IMAGE_HOSTNAME = "steamstatic.com";

export function isAllowedImageUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const hostname = url.hostname.toLowerCase();
  return hostname === IMAGE_HOSTNAME || hostname.endsWith(`.${IMAGE_HOSTNAME}`);
}

export function proxyImageUrl(src: string): string {
  if (!isAllowedImageUrl(src)) return src;
  return `/api/proxy-image?url=${encodeURIComponent(src)}`;
}