import { CalendarPageSkeleton } from "@/components/CalendarPageSkeleton";
import { getCalendarView } from "@/lib/display-mode";
import { getSteamSession } from "@/lib/session";

export default async function CalendarLoading() {
  const session = await getSteamSession();
  const view = await getCalendarView(session?.steamId);
  return <CalendarPageSkeleton view={view} />;
}