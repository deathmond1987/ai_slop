export interface BridgeDeployDraft {
  domain: string;
  sshHost: string;
  sshUser: string;
  sshPort: string;
  remoteDir: string;
  /** "1" when the local source build toggle is on; not persisted as a secret. */
  localBuild: string;
}

export const EMPTY_BRIDGE_DEPLOY_DRAFT: BridgeDeployDraft = {
  domain: "",
  sshHost: "",
  sshUser: "",
  sshPort: "22",
  remoteDir: "",
  localBuild: "",
};

const DRAFT_KEY = "bridge-deploy-draft-v2";
const LEGACY_DRAFT_KEY = "bridge-deploy-draft-v1";

const DRAFT_FIELDS: Array<keyof BridgeDeployDraft> = [
  "domain",
  "sshHost",
  "sshUser",
  "sshPort",
  "remoteDir",
  "localBuild",
];

const listeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cachedDraft: BridgeDeployDraft | null = null;
let legacyPurged = false;
let initialized = false;

function parseDraft(raw: string | null): BridgeDeployDraft | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const source = parsed as Record<string, unknown>;
    const draft: BridgeDeployDraft = { ...EMPTY_BRIDGE_DEPLOY_DRAFT };
    let hasContent = false;
    for (const field of DRAFT_FIELDS) {
      const value = source[field];
      if (typeof value !== "string") continue;
      draft[field] = value;
      if (value) hasContent = true;
    }
    return hasContent ? draft : null;
  } catch {
    return null;
  }
}

function notifyDraftListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeBridgeDeployDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBridgeDeployDraftSnapshot(): BridgeDeployDraft | null {
  if (typeof window === "undefined") return null;
  try {
    if (!initialized) {
      initialized = true;
      if (!legacyPurged) {
        legacyPurged = true;
        window.sessionStorage.removeItem(LEGACY_DRAFT_KEY);
      }
      cachedRaw = window.sessionStorage.getItem(DRAFT_KEY);
      cachedDraft = parseDraft(cachedRaw);
    }
    return cachedDraft;
  } catch {
    return null;
  }
}

export function getServerBridgeDeployDraftSnapshot(): BridgeDeployDraft | null {
  return null;
}

export function writeBridgeDeployDraft(draft: BridgeDeployDraft): void {
  try {
    const raw = JSON.stringify(draft);
    window.sessionStorage.setItem(DRAFT_KEY, raw);
    initialized = true;
    cachedRaw = raw;
    cachedDraft = parseDraft(raw);
    notifyDraftListeners();
  } catch {
    return;
  }
}

export function clearBridgeDeployDraft(): void {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
    initialized = true;
    cachedRaw = null;
    cachedDraft = null;
    notifyDraftListeners();
  } catch {
    return;
  }
}