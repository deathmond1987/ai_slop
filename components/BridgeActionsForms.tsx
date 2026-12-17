import {
  disconnectBridgeAction,
  redeployBridgeAction,
  syncBridgeNowAction,
} from "@/app/actions/bridge";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { borderedButtonClass } from "@/components/ui-classes";

export function BridgeActionsForms({
  t,
  monthValue,
  view,
  side,
}: {
  t: (key: string) => string;
  monthValue: string;
  view: string;
  side: string;
}) {
  const smallFormButton = borderedButtonClass;
  return (
    <div className="flex flex-col gap-1.5">
      <form action={syncBridgeNowAction} className="w-full">
        <input type="hidden" name="month" value={monthValue} />
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="side" value={side} />
        <PendingSubmitButton
          label={t("calendar.bridge.status.syncNow")}
          className={`${smallFormButton} w-full inline-flex items-center justify-center gap-1 disabled:opacity-60`}
        />
      </form>
      <form action={redeployBridgeAction} className="w-full">
        <input type="hidden" name="month" value={monthValue} />
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="side" value={side} />
        <label className="mb-1 flex items-start gap-1.5 text-[11px]">
          <input
            type="checkbox"
            name="localBuild"
            value="1"
            defaultChecked={false}
            className="mt-0.5"
          />
          <span className="flex flex-col gap-0.5">
            <span>{t("calendar.bridge.deploy.localBuild")}</span>
            <span className="opacity-70">{t("calendar.bridge.deploy.localBuildHelp")}</span>
          </span>
        </label>
        <PendingSubmitButton
          label={t("calendar.bridge.status.redeploy")}
          className={`${smallFormButton} w-full inline-flex items-center justify-center gap-1 disabled:opacity-60`}
        />
      </form>
      <form action={disconnectBridgeAction} className="w-full">
        <input type="hidden" name="month" value={monthValue} />
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="side" value={side} />
        <button
          type="submit"
          className={`${smallFormButton} w-full inline-flex items-center justify-center text-red-600`}
        >
          {t("calendar.bridge.status.disconnect")}
        </button>
      </form>
    </div>
  );
}