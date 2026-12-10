export const SPINNER_CLASS =
  "inline-block h-2.5 w-2.5 animate-spin rounded-full border-2 border-current border-t-transparent";

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={className ? `${SPINNER_CLASS} ${className}` : SPINNER_CLASS}
    />
  );
}