export function normalizeBridgeUrl(bridgeUrl: string): string {
  return bridgeUrl.replace(/\/+$/, "");
}

export function bridgeEndpointUrl(bridgeUrl: string, path: string): string {
  return `${normalizeBridgeUrl(bridgeUrl)}${path}`;
}