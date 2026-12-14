import type { InternalWorkflowModel } from "@/core/workflows/types"

export type WorkflowProvider = "github" | "unknown"

export type WorkflowRemoteRef = {
  provider: WorkflowProvider
  owner: string
  repository: string
  path: string
  ref: string
  url: string
  rawUrl?: string
}

export type WorkflowSnapshot = {
  id: string
  workflowKey: string
  contentHash: string
  createdAt: number
  source: InternalWorkflowModel["source"]
  name: string
  model: InternalWorkflowModel
  remote?: WorkflowRemoteRef
}
