"use client";

import { useFormStatus } from "react-dom";
import { Spinner } from "./Spinner";

export function PendingSubmitButton({
  label,
  pendingLabel,
  className,
}: {
  label: string;
  pendingLabel?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={className}
    >
      {pending ? <Spinner /> : null}
      {pending && pendingLabel ? pendingLabel : label}
    </button>
  );
}