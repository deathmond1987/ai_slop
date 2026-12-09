"use client";

import { useEffect } from "react";
import { clearBridgeDeployDraft } from "@/components/bridge-deploy-draft";

const SUCCESS_STATUSES = new Set(["deployed", "redeployed"]);

export function BridgeDeployDraftCleanup() {
  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get("bridge");
    if (status && SUCCESS_STATUSES.has(status)) {
      clearBridgeDeployDraft();
    }
  }, []);
  return null;
}