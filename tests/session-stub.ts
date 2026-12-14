type SessionStub = { steamId: string; storeCc?: string | null } | null;

let currentSession: SessionStub = { steamId: "76561198000000001" };

export function getSteamSession(): Promise<SessionStub> {
  return Promise.resolve(currentSession);
}

export async function requireSteamSession(): Promise<SessionStub> {
  return getSteamSession();
}

export function __setSession(session: SessionStub): void {
  currentSession = session;
}