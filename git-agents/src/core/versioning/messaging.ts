import { sendBackgroundRequest } from "@/services/runtimeMessaging"

import type { WorkflowSnapshot } from "./types"

export type SnapshotMessage =
  | { type: "saveWorkflowSnapshot"; snapshot: WorkflowSnapshot }
  | { type: "listWorkflowSnapshots"; workflowKey?: string }
  | { type: "deleteWorkflowSnapshot"; snapshotId: string }

export type SnapshotResponse = {
  ok: boolean
  snapshot?: WorkflowSnapshot
  snapshots?: WorkflowSnapshot[]
  code?: string
  error?: string
}

function sendMessage(message: SnapshotMessage): Promise<SnapshotResponse> {
  return sendBackgroundRequest<SnapshotMessage, SnapshotResponse>(message, {
    unavailableMessage: "The local versioning service is unavailable.",
    unavailableCode: "STORAGE_ERROR"
  })
}

export function saveWorkflowSnapshot(
  snapshot: WorkflowSnapshot
): Promise<SnapshotResponse> {
  return sendMessage({ type: "saveWorkflowSnapshot", snapshot })
}

export function listWorkflowSnapshots(
  workflowKey?: string
): Promise<SnapshotResponse> {
  return sendMessage({ type: "listWorkflowSnapshots", workflowKey })
}

export function deleteWorkflowSnapshot(
  snapshotId: string
): Promise<SnapshotResponse> {
  return sendMessage({ type: "deleteWorkflowSnapshot", snapshotId })
}
