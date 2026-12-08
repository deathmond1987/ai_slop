export function calendarFeedPath(token: string): string {
  return `/calendar/ics?token=${encodeURIComponent(token)}`;
}

export function calendarFeedUrl(origin: string, token: string): string {
  return `${origin}${calendarFeedPath(token)}`;
}

export function webcalFeedUrl(feedUrl: string): string {
  return feedUrl.replace(/^https?:\/\//, "webcal://");
}

export function googleCalendarImportUrl(feedUrl: string): string {
  return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalFeedUrl(feedUrl))}`;
}
