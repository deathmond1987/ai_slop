"use client";

import { useEffect, useRef } from "react";

export function OnboardingEnterGuard() {
  const anchorRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const form = anchorRef.current?.closest("form");
    if (!form) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.isComposing) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (
        target instanceof HTMLButtonElement ||
        target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const card = target.closest("[data-onboarding-card]");
      if (!card) return;
      const primary = card.querySelector<HTMLButtonElement>(
        "[data-onboarding-primary]"
      );
      if (!primary || primary.disabled) return;
      event.preventDefault();
      primary.click();
    };

    form.addEventListener("keydown", onKeyDown);
    return () => form.removeEventListener("keydown", onKeyDown);
  }, []);

  return <span ref={anchorRef} hidden />;
}