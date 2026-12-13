export function safeBackUrl(
  referer: string | null,
  expectedOrigin: string,
  excludePathname?: string
): string | null {
  if (!referer) return null;

  try {
    const target = new URL(referer);
    const expected = new URL(expectedOrigin);
    if (target.origin !== expected.origin) return null;
    if (excludePathname !== undefined && target.pathname === excludePathname) return null;

    target.hash = "";
    return `${expected.origin}${target.pathname}${target.search}`;
  } catch {
    return null;
  }
}