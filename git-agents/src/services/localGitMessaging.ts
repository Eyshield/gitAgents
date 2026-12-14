import type {
  AddResult,
  Commit,
  LocalGitErrorCode,
  PushErrorCode,
  StatusEntry
} from "@/models/localGit"
import { sendBackgroundRequest } from "@/services/runtimeMessaging"

export type LocalGitRequest =
  | { type: "refreshLocalGitStatus"; workflowId: string; workflow: unknown }
  | {
      type: "addLocalGit"
      workflowId: string
      workflow: unknown
      filePath?: string
    }
  | { type: "commitLocalGit"; message: string; author?: string }
  | { type: "listLocalGitCommits"; limit?: number }

export type LocalGitResponse = {
  ok: boolean
  status?: StatusEntry
  addResult?: AddResult
  commit?: Commit
  commits?: Commit[]
  code?: LocalGitErrorCode | PushErrorCode | "INVALID_SETTINGS"
  error?: string
}

export type N8nWorkflowRequest = {
  type: "readN8nWorkflow"
  workflowId: string
}

export type N8nWorkflowResponse = {
  ok: boolean
  workflow?: unknown
  code?: LocalGitErrorCode
  error?: string
}

export function isN8nWorkflowRequest(
  value: unknown
): value is N8nWorkflowRequest {
  if (typeof value !== "object" || value === null) return false
  const request = value as Partial<N8nWorkflowRequest>
  return (
    request.type === "readN8nWorkflow" &&
    typeof request.workflowId === "string" &&
    request.workflowId.length > 0
  )
}

export function isLocalGitRequest(value: unknown): value is LocalGitRequest {
  if (typeof value !== "object" || value === null) return false
  const request = value as Partial<LocalGitRequest>
  if (
    request.type === "refreshLocalGitStatus" ||
    request.type === "addLocalGit"
  ) {
    return (
      typeof request.workflowId === "string" &&
      typeof request.workflow === "object" &&
      request.workflow !== null &&
      (request.type !== "addLocalGit" ||
        request.filePath === undefined ||
        typeof request.filePath === "string")
    )
  }
  if (request.type === "commitLocalGit") {
    return typeof request.message === "string"
  }
  return request.type === "listLocalGitCommits"
}

function sendLocalGitMessage(
  message: LocalGitRequest
): Promise<LocalGitResponse> {
  return sendBackgroundRequest<LocalGitRequest, LocalGitResponse>(message, {
    unavailableMessage: "The local service is unavailable. Reload the extension.",
    unavailableCode: "STORAGE_ERROR"
  })
}

export const refreshLocalGitStatus = (workflowId: string, workflow: unknown) =>
  sendLocalGitMessage({ type: "refreshLocalGitStatus", workflowId, workflow })

export const addLocalGit = (
  workflowId: string,
  workflow: unknown,
  filePath?: string
) =>
  sendLocalGitMessage({ type: "addLocalGit", workflowId, workflow, filePath })

export const commitLocalGit = (message: string, author?: string) =>
  sendLocalGitMessage({ type: "commitLocalGit", message, author })

export const listLocalGitCommits = (limit = 10) =>
  sendLocalGitMessage({ type: "listLocalGitCommits", limit })

export function readN8nWorkflow(
  workflowId: string
): Promise<N8nWorkflowResponse> {
  return sendBackgroundRequest<N8nWorkflowRequest, N8nWorkflowResponse>(
    { type: "readN8nWorkflow", workflowId },
    {
      unavailableMessage: "Unable to read the workflow from n8n.",
      unavailableCode: "N8N_UNREACHABLE"
    }
  )
}
