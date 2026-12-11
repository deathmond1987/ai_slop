export type Lang = "ru" | "en";

export type GameSource = "library" | "wishlist";

export type DateSource = "steam" | "steamYear" | "unknown" | "manual";

export interface SteamFullGameRef {
  appid: number;
  name?: string;
}

export interface SteamPriceOverview {
  currency: string;
  initial?: number;
  final?: number;
  discount_percent?: number;
  initial_formatted?: string;
  final_formatted?: string;
}

export interface UpcomingGame {
  appid: number;
  name: string;
  headerImage?: string;
  sources: GameSource[];
  releaseDate: string | null;
  releaseYear?: number;
  dateSource: DateSource;
  releaseTs?: number;
  /** User-set wall-clock release time ("HH:MM"), interpreted in the release time zone. */
  releaseTime?: string;
  steamUrl: string;
  steamType?: string;
  isFree?: boolean;
  fullgame?: SteamFullGameRef;
  genres?: string[];
  playtimeForever?: number;
  developer?: string;
  publisher?: string;
  price?: SteamPriceOverview;
  priceCc?: string;
  /** Date set by hand from the Early Access panel ("from early access"). */
  fromEarlyAccess?: boolean;
  /** The game is in Early Access right now, so playtime is meaningful. */
  isEarlyAccess?: boolean;
}

export interface SteamSession {
  steamId?: string;
  displayName?: string;
  avatar?: string;
  apiKey?: string;
  storeCc?: string;
  proxyUrl?: string;
}

export type IdentifiedSession = SteamSession & { steamId: string };
