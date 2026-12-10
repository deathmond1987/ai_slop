export interface BridgeDeployDraft {
  domain: string;
  sshHost: string;
  sshUser: string;
  sshPort: string;
  remoteDir: string;
}

export const EMPTY_BRIDGE_DEPLOY_DRAFT: BridgeDeployDraft = {
  domain: "",
  sshHost: "",
  sshUser: "",
  sshPort: "22",
  remoteDir: "",
};

const DRAFT_KEY = "bridge-deploy-draft-v2";
const LEGACY_DRAFT_KEY = "bridge-deploy-draft-v1";

const DRAFT_FIELDS: Array<keyof BridgeDeployDraft> = [
  "domain",
  "sshHost",
  "sshUser",
  "sshPort",
  "remoteDir",
];

const listeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cachedDraft: BridgeDeployDraft | null = null;
let legacyPurged = false;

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
    if (!legacyPurged) {
      legacyPurged = true;
      window.sessionStorage.removeItem(LEGACY_DRAFT_KEY);
    }
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      cachedDraft = parseDraft(raw);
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
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    notifyDraftListeners();
  } catch {
    return;
  }
}

export function clearBridgeDeployDraft(): void {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
    notifyDraftListeners();
  } catch {
    return;
  }
}