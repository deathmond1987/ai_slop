export interface DragGamePayload {
  appid: number;
  name: string;
  headerImage?: string;
  releaseDate?: string;
}

export async function postDroppedReleaseDate(
  game: DragGamePayload,
  iso: string
): Promise<boolean> {
  try {
    const response = await fetch("/api/release-date", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...game, releaseDate: iso }),
    });
    return response.ok;
  } catch {
    return false;
  }
}