let calls = 0;

export async function collectUpcoming(): Promise<never> {
  calls += 1;
  throw new Error("steam-down-stub");
}

export function __stubCalls(): number {
  return calls;
}

export function __resetStub(): void {
  calls = 0;
}