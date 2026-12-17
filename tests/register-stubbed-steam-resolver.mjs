import { register, registerHooks } from "node:module";
import { resolve } from "./stubbed-steam-resolver.mjs";

if (typeof registerHooks === "function") {
  registerHooks({ resolve });
} else {
  register(new URL("./stubbed-steam-resolver.mjs", import.meta.url).href, import.meta.url);
}