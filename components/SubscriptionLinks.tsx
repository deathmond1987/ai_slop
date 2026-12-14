import {
  createCalendarFeedLink,
  revokeCalendarFeedLink,
} from "@/app/actions/calendar-feed";
import { CalendarExportButton } from "@/components/CalendarExportButton";

export function SubscriptionLinks({
  t,
  stackedButton,
  googleUrl,
  showGoogleHelp,
  webcalUrl,
  subscriptionOpenPath,
  monthValue,
  view,
  side,
}: {
  t: (key: string) => string;
  stackedButton: string;
  googleUrl?: string;
  showGoogleHelp: boolean;
  webcalUrl?: string;
  subscriptionOpenPath?: string;
  monthValue: string;
  view: string;
  side: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {googleUrl && !showGoogleHelp ? (
        <a
          href={googleUrl}
          target="_blank"
          rel="noreferrer"
          data-external="true"
          className={stackedButton}
        >
          {t("calendar.subscribe.google")}
        </a>
      ) : null}
      {webcalUrl ? (
        <a href={webcalUrl} data-external="true" className={stackedButton}>
          {t("calendar.subscribe.webcal")}
        </a>
      ) : null}
      <a
        href={subscriptionOpenPath}
        target="_blank"
        rel="noreferrer"
        data-external="true"
        className={stackedButton}
      >
        {t("calendar.subscribe.ics")}
      </a>
      <CalendarExportButton
        label={t("calendar.export.ics")}
        className={stackedButton}
      />
      <form action={revokeCalendarFeedLink} className="w-full">
        <input type="hidden" name="month" value={monthValue} />
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="side" value={side} />
        <button type="submit" className={`${stackedButton} text-red-600`}>
          {t("calendar.feed.revoke")}
        </button>
      </form>
    </div>
  );
}

export function FeedCreateActions({
  t,
  stackedButton,
  monthValue,
  view,
  side,
}: {
  t: (key: string) => string;
  stackedButton: string;
  monthValue: string;
  view: string;
  side: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <form action={createCalendarFeedLink} className="w-full">
        <input type="hidden" name="month" value={monthValue} />
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="side" value={side} />
        <button type="submit" className={stackedButton}>
          {t("calendar.subscribe.create")}
        </button>
      </form>
      <CalendarExportButton
        label={t("calendar.export.ics")}
        className={stackedButton}
      />
    </div>
  );
}