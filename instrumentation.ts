export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startBridgeAutoSync } = await import("./lib/bridge-auto-sync");
    startBridgeAutoSync();
  }
}