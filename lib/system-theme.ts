export type ThemeClassTarget = {
  classList: {
    add(name: string): void;
    remove(name: string): void;
    contains(name: string): boolean;
  };
};

export type MediaQueryLike = {
  matches: boolean;
  addEventListener?(type: string, listener: (event: { matches: boolean }) => void): void;
  removeEventListener?(type: string, listener: (event: { matches: boolean }) => void): void;
  addListener?(listener: (event: { matches: boolean }) => void): void;
  removeListener?(listener: (event: { matches: boolean }) => void): void;
};

export function applySystemThemeClasses(
  target: ThemeClassTarget,
  preference: string,
  prefersDark: boolean,
): void {
  if (preference !== "system") return;
  target.classList.add("theme-system");
  if (prefersDark) {
    target.classList.add("dark");
  } else {
    target.classList.remove("dark");
  }
}

export function watchSystemTheme(
  query: MediaQueryLike,
  onChange: (prefersDark: boolean) => void,
): () => void {
  const listener = (event: { matches: boolean }) => {
    onChange(event.matches);
  };

  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", listener);
    return () => {
      query.removeEventListener?.("change", listener);
    };
  }

  query.addListener?.(listener);
  return () => {
    query.removeListener?.(listener);
  };
}