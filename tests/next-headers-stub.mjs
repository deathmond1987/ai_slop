export async function cookies() {
  return {
    get: () => undefined,
    getAll: () => [],
    has: () => false,
  };
}

export async function headers() {
  return new Headers();
}