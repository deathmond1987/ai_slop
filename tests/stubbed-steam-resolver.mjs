import { resolve as baseResolve } from "./ts-extension-resolver.mjs";

export async function resolve(specifier, context, nextResolve) {
  if (
    specifier === "./upcoming" &&
    context.parentURL?.endsWith("lib/wishlist-total-cache.ts")
  ) {
    return {
      url: new URL("./upcoming-stub.ts", import.meta.url).href,
      shortCircuit: true,
    };
  }

  if (
    specifier === "./wishlist" &&
    context.parentURL?.endsWith("lib/wishlist-total-cache.ts")
  ) {
    return {
      url: new URL("./wishlist-stub.ts", import.meta.url).href,
      shortCircuit: true,
    };
  }

  return baseResolve(specifier, context, nextResolve);
}