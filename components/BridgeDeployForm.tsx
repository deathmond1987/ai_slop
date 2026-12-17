"use client";

import { useState, useSyncExternalStore } from "react";
import { deployBridgeAction } from "@/app/actions/bridge";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import {
  EMPTY_BRIDGE_DEPLOY_DRAFT,
  getBridgeDeployDraftSnapshot,
  getServerBridgeDeployDraftSnapshot,
  subscribeBridgeDeployDraft,
  writeBridgeDeployDraft,
  type BridgeDeployDraft,
} from "@/components/bridge-deploy-draft";

interface BridgeDeployFormLabels {
  title: string;
  help: string;
  domain: string;
  domainPlaceholder: string;
  sshHost: string;
  sshUser: string;
  sshPort: string;
  sshKey: string;
  sshKeyPlaceholder: string;
  remoteDir: string;
  localBuild: string;
  localBuildHelp: string;
  submit: string;
  pending: string;
}

export function BridgeDeployForm({
  monthValue,
  view,
  side,
  labels,
  defaultOpen = false,
}: {
  monthValue: string;
  view: string;
  side: string;
  labels: BridgeDeployFormLabels;
  defaultOpen?: boolean;
}) {
  const draft =
    useSyncExternalStore(
      subscribeBridgeDeployDraft,
      getBridgeDeployDraftSnapshot,
      getServerBridgeDeployDraftSnapshot
    ) ?? EMPTY_BRIDGE_DEPLOY_DRAFT;

  const [sshKey, setSshKey] = useState("");

  const updateField = (field: keyof BridgeDeployDraft, value: string) => {
    writeBridgeDeployDraft({ ...draft, [field]: value });
  };

  const inputClass =
    "w-full rounded border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900";
  const labelClass = "flex flex-col gap-1 text-xs";

  return (
    <details
      open={defaultOpen}
      className="rounded border border-zinc-200 dark:border-zinc-800 px-2 py-2"
    >
      <summary className="text-xs cursor-pointer">{labels.title}</summary>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-xs opacity-70">{labels.help}</p>
        <form action={deployBridgeAction} className="flex flex-col gap-2">
          <input type="hidden" name="month" value={monthValue} />
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="side" value={side} />
          <label className={labelClass}>
            <span className="opacity-70">{labels.domain}</span>
            <input
              id="bridgeDomain"
              name="domain"
              required
              autoComplete="off"
              placeholder={labels.domainPlaceholder}
              value={draft.domain}
              onChange={(event) => updateField("domain", event.target.value)}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            <span className="opacity-70">{labels.sshHost}</span>
            <input
              id="bridgeSshHost"
              name="sshHost"
              required
              autoComplete="off"
              placeholder="203.0.113.10"
              value={draft.sshHost}
              onChange={(event) => updateField("sshHost", event.target.value)}
              className={inputClass}
            />
          </label>
          <div className="flex gap-2">
            <label className={`${labelClass} flex-1`}>
              <span className="opacity-70">{labels.sshUser}</span>
              <input
                id="bridgeSshUser"
                name="sshUser"
                required
                autoComplete="off"
                placeholder="root"
                value={draft.sshUser}
                onChange={(event) => updateField("sshUser", event.target.value)}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className="opacity-70">{labels.sshPort}</span>
              <input
                id="bridgeSshPort"
                name="sshPort"
                type="number"
                min={1}
                max={65535}
                value={draft.sshPort}
                onChange={(event) => updateField("sshPort", event.target.value)}
                className={`${inputClass} w-20`}
              />
            </label>
          </div>
          <label className={labelClass}>
            <span className="opacity-70">{labels.sshKey}</span>
            <textarea
              id="bridgeSshKey"
              name="sshKey"
              required
              rows={4}
              spellCheck={false}
              autoComplete="off"
              placeholder={labels.sshKeyPlaceholder}
              value={sshKey}
              onChange={(event) => setSshKey(event.target.value)}
              className={`${inputClass} font-mono`}
            />
          </label>
          <label className={labelClass}>
            <span className="opacity-70">{labels.remoteDir}</span>
            <input
              id="bridgeRemoteDir"
              name="remoteDir"
              autoComplete="off"
              placeholder="/opt/steam-calendar-bridge"
              value={draft.remoteDir}
              onChange={(event) => updateField("remoteDir", event.target.value)}
              className={inputClass}
            />
          </label>
          <label className="flex items-start gap-2 text-xs">
            <input
              id="bridgeLocalBuild"
              type="checkbox"
              name="localBuild"
              value="1"
              checked={draft.localBuild === "1"}
              onChange={(event) => updateField("localBuild", event.target.checked ? "1" : "")}
              className="mt-0.5"
            />
            <span className="flex flex-col gap-0.5">
              <span>{labels.localBuild}</span>
              <span className="opacity-70">{labels.localBuildHelp}</span>
            </span>
          </label>
          <PendingSubmitButton
            label={labels.submit}
            pendingLabel={labels.pending}
            className="inline-flex items-center gap-1 rounded border border-[var(--surface-border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--foreground)] hover:bg-[var(--surface-muted)] disabled:opacity-60"
          />
        </form>
      </div>
    </details>
  );
}