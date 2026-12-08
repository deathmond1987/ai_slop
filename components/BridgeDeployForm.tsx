import { deployBridgeAction } from "@/app/actions/bridge";
import { getT } from "@/lib/i18n";

export async function BridgeDeployForm({
  steamId,
  monthValue,
  view,
}: {
  steamId: string;
  monthValue: string;
  view: string;
}) {
  const t = await getT(steamId);
  const inputClass =
    "w-full rounded border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900";
  const labelClass = "flex flex-col gap-1 text-xs";

  return (
    <details className="rounded border border-zinc-200 dark:border-zinc-800 px-2 py-2">
      <summary className="text-xs cursor-pointer">{t("calendar.bridge.deploy.title")}</summary>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-xs opacity-70">{t("calendar.bridge.deploy.help")}</p>
        <form action={deployBridgeAction} className="flex flex-col gap-2">
          <input type="hidden" name="month" value={monthValue} />
          <input type="hidden" name="view" value={view} />
          <label className={labelClass}>
            <span className="opacity-70">{t("calendar.bridge.deploy.domain")}</span>
            <input
              id="bridgeDomain"
              name="domain"
              required
              autoComplete="off"
              placeholder={t("calendar.bridge.deploy.domainPlaceholder")}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            <span className="opacity-70">{t("calendar.bridge.deploy.sshHost")}</span>
            <input
              id="bridgeSshHost"
              name="sshHost"
              required
              autoComplete="off"
              placeholder="203.0.113.10"
              className={inputClass}
            />
          </label>
          <div className="flex gap-2">
            <label className={`${labelClass} flex-1`}>
              <span className="opacity-70">{t("calendar.bridge.deploy.sshUser")}</span>
              <input
                id="bridgeSshUser"
                name="sshUser"
                required
                autoComplete="off"
                placeholder="root"
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className="opacity-70">{t("calendar.bridge.deploy.sshPort")}</span>
              <input
                id="bridgeSshPort"
                name="sshPort"
                type="number"
                min={1}
                max={65535}
                defaultValue={22}
                className={`${inputClass} w-20`}
              />
            </label>
          </div>
          <label className={labelClass}>
            <span className="opacity-70">{t("calendar.bridge.deploy.sshKey")}</span>
            <textarea
              id="bridgeSshKey"
              name="sshKey"
              required
              rows={4}
              spellCheck={false}
              autoComplete="off"
              placeholder={t("calendar.bridge.deploy.sshKeyPlaceholder")}
              className={`${inputClass} font-mono`}
            />
          </label>
          <label className={labelClass}>
            <span className="opacity-70">{t("calendar.bridge.deploy.remoteDir")}</span>
            <input
              id="bridgeRemoteDir"
              name="remoteDir"
              autoComplete="off"
              placeholder="/opt/steam-calendar-bridge"
              className={inputClass}
            />
          </label>
          <button
            type="submit"
            className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
          >
            {t("calendar.bridge.deploy.submit")}
          </button>
        </form>
      </div>
    </details>
  );
}