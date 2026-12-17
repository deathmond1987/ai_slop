const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
}

export function parseVersion(raw: string | undefined | null): ParsedVersion | undefined {
  const match = VERSION_RE.exec(String(raw ?? "").trim());
  if (!match) return undefined;
  const parsed: ParsedVersion = {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
  if (match[4]) parsed.prerelease = match[4];
  return parsed;
}

function comparePrerelease(a: string, b: string): number {
  const aParts = a.split(".");
  const bParts = b.split(".");
  const shared = Math.min(aParts.length, bParts.length);
  for (let i = 0; i < shared; i += 1) {
    const aPart = aParts[i];
    const bPart = bParts[i];
    const aNumeric = /^\d+$/.test(aPart);
    const bNumeric = /^\d+$/.test(bPart);
    if (aNumeric && bNumeric) {
      const diff = Number(aPart) - Number(bPart);
      if (diff !== 0) return diff < 0 ? -1 : 1;
    } else if (aNumeric !== bNumeric) {
      return aNumeric ? -1 : 1;
    } else if (aPart !== bPart) {
      return aPart < bPart ? -1 : 1;
    }
  }
  if (aParts.length === bParts.length) return 0;
  return aParts.length < bParts.length ? -1 : 1;
}

/** Semver comparison; `undefined` when either side is not a valid version. */
export function compareVersions(a: string, b: string): number | undefined {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return undefined;
  if (left.major !== right.major) return left.major < right.major ? -1 : 1;
  if (left.minor !== right.minor) return left.minor < right.minor ? -1 : 1;
  if (left.patch !== right.patch) return left.patch < right.patch ? -1 : 1;
  if (!left.prerelease && !right.prerelease) return 0;
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  return comparePrerelease(left.prerelease, right.prerelease);
}

/** True when `candidate` is a valid version older than `reference`. */
export function isVersionOlder(candidate: string | undefined, reference: string): boolean {
  if (!candidate) return false;
  const comparison = compareVersions(candidate, reference);
  return comparison !== undefined && comparison < 0;
}