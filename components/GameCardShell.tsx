import type { ReactNode } from "react";
import Image from "next/image";
import { proxyImageUrl } from "@/lib/image-url";
import type { UpcomingGame } from "@/lib/types";

export type GameCardDragProps = Partial<
  Pick<React.ComponentProps<"a">, "draggable" | "onDragStart" | "onDragEnd">
>;

export function GameCardMedia({
  game,
  wrapperClassName,
  emptyClassName,
  emptyInnerClassName,
  sizes,
  loading,
}: {
  game: UpcomingGame;
  wrapperClassName: string;
  emptyClassName?: string;
  emptyInnerClassName?: string;
  sizes: string;
  loading: "lazy" | "eager";
}) {
  if (game.headerImage) {
    return (
      <div className={wrapperClassName}>
        <Image
          src={proxyImageUrl(game.headerImage)}
          alt={game.name}
          fill
          unoptimized
          loading={loading}
          sizes={sizes}
          style={{ objectFit: "cover" }}
        />
      </div>
    );
  }
  if (emptyInnerClassName) {
    return (
      <div className={wrapperClassName}>
        <div className={emptyInnerClassName} />
      </div>
    );
  }
  return <div className={emptyClassName} />;
}

export function SourceBadgeList({
  badges,
}: {
  badges: { key: string; label: string; className: string }[];
}) {
  return (
    <>
      {badges.map((badge) => (
        <span key={badge.key} className={badge.className}>
          {badge.label}
        </span>
      ))}
    </>
  );
}

export function buildSourceBadges(game: UpcomingGame, t: (key: string) => string) {
  return game.sources.map((s) => ({
    key: s,
    label: s === "library" ? t("calendar.sourceLibrary") : t("calendar.sourceWishlist"),
    className:
      s === "library"
        ? "rounded bg-emerald-200 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100 px-1 py-0 text-scale-9"
        : "rounded bg-zinc-200 dark:bg-zinc-800 px-1 py-0 text-scale-9",
  }));
}

export function GameCardShell({
  className,
  href,
  target,
  rel,
  external,
  onActivate,
  title,
  dragProps,
  removeButton,
  media,
  children,
}: {
  className: string;
  href?: string;
  target?: string;
  rel?: string;
  external?: string;
  onActivate: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  title: string;
  dragProps?: GameCardDragProps;
  removeButton?: ReactNode;
  media: ReactNode;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target={target}
      rel={rel}
      data-external={external}
      onClick={onActivate}
      title={title}
      className={className}
      {...dragProps}
    >
      {media}
      {removeButton}
      {children}
    </a>
  );
}