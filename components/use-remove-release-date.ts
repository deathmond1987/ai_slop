import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

export function useRemoveReleaseDate(appid: number) {
  const router = useRouter();
  const [removing, setRemoving] = useState(false);
  const [removeFailed, setRemoveFailed] = useState(false);

  const clearReleaseDate = useCallback(async () => {
    if (removing) return;
    setRemoveFailed(false);
    setRemoving(true);
    try {
      const response = await fetch("/api/release-date", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appid }),
      });
      if (response.ok) {
        router.refresh();
      } else {
        setRemoveFailed(true);
      }
    } catch {
      setRemoveFailed(true);
    } finally {
      setRemoving(false);
    }
  }, [appid, removing, router]);

  return { removing, removeFailed, clearReleaseDate };
}