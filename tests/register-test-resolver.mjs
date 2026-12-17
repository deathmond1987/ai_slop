import { register, registerHooks } from "node:module";
import { load, resolve } from "./ts-extension-resolver.mjs";

if (typeof registerHooks === "function") {
  registerHooks({ load, resolve });
} else {
  register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);
}