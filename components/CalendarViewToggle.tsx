import { setCalendarView } from "@/app/actions/calendar-view";
import type { ReactNode } from "react";
import { tFor } from "@/lib/i18n";
import { calendarSideQueryValue, type CalendarSide, type CalendarView } from "@/lib/display-mode";
import type { Lang } from "@/lib/types";
import { borderedButtonActiveClass, borderedButtonClass } from "./ui-classes";

export function CalendarViewToggle({
  lang,
  view,
  side,
  year,
  month1,
  countSlot,
}: {
  lang: Lang;
  view: CalendarView;
  side: CalendarSide;
  year: number;
  month1: number;
  countSlot?: ReactNode;
}) {
  const t = tFor(lang);
  const monthValue = `${year}-${String(month1).padStart(2, "0")}`;

  return (
    <form action={setCalendarView} className="flex flex-wrap gap-1">
      <input type="hidden" name="month" value={monthValue} />
      <input type="hidden" name="side" value={calendarSideQueryValue(side)} />
      <button type="submit" name="view" value="grid" className={view === "grid" ? borderedButtonActiveClass : borderedButtonClass}>
        {t("calendar.view.grid")}
      </button>
      <button type="submit" name="view" value="list" className={view === "list" ? borderedButtonActiveClass : borderedButtonClass}>
        {t("calendar.view.list")}
        {countSlot}
      </button>
      <button type="submit" name="view" value="history" className={view === "history" ? borderedButtonActiveClass : borderedButtonClass}>
        {t("calendar.view.history")}
      </button>
    </form>
  );
}
