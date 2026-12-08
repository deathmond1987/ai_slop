export function steamAppUrl(appid: number): string {
  return `https://store.steampowered.com/app/${appid}/`;
}

export function isValidAppid(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function parseAppid(value: unknown): number | undefined {
  const appid = Number(value);
  return isValidAppid(appid) ? appid : undefined;
}