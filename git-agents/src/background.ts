import {
  deleteSnapshot,
  findSnapshotByHash,
  listSnapshots,
  saveSnapshot
} from "@/core/versioning/snapshot-db"
import type {
  SnapshotMessage,
  SnapshotResponse
} from "@/core/versioning/messaging"
import { readN8nWorkflowFromTab } from "@/integrations/n8n/n8nPageReader"
import {
  isN8nWorkflowRequest,
  isLocalGitRequest,
  type LocalGitRequest,
  type LocalGitResponse,
  type N8nWorkflowResponse
} from "@/services/localGitMessaging"
import {
  isGitHubRequest,
  type GitHubRequest,
  type GitHubResponse
} from "@/services/githubMessaging"
import { githubAuth } from "@/integrations/github/githubAuth"
import { pushService } from "@/services/pushService"
import {
  DefaultLocalGitService,
  localGitService,
  ProvidedWorkflowSource
} from "@/services/localGitService"
import type { WorkflowSnapshot } from "@/core/versioning/types"

const LOG_PREFIX = "[GitAgent][background]"

type RawWorkflowRequest = {
  type: "fetchRawWorkflow"
  url: string
}

type RawWorkflowResponse = {
  ok: boolean
  text?: string
  error?: string
}

type BackgroundResponse =
  | RawWorkflowResponse
  | SnapshotResponse
  | LocalGitResponse
  | N8nWorkflowResponse
  | GitHubResponse

function isRawWorkflowRequest(value: unknown): value is RawWorkflowRequest {
  if (typeof value !== "object" || value === null) return false
  const request = value as Partial<RawWorkflowRequest>
  return request.type === "fetchRawWorkflow" && typeof request.url === "string"
}

function isAllowedRawUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      url.protocol === "https:" &&
      (url.hostname === "raw.githubusercontent.com" ||
        url.hostname === "github.com")
    )
  } catch {
    return false
  }
}

function isSnapshotRequest(value: unknown): value is SnapshotMessage {
  if (typeof value !== "object" || value === null) return false
  const request = value as Partial<SnapshotMessage>
  if (request.type === "listWorkflowSnapshots") return true
  if (request.type === "deleteWorkflowSnapshot") {
    return typeof request.snapshotId === "string"
  }
  if (request.type === "saveWorkflowSnapshot") {
    return isWorkflowSnapshot(request.snapshot)
  }
  return false
}

function isWorkflowSnapshot(value: unknown): value is WorkflowSnapshot {
  if (typeof value !== "object" || value === null) return false
  const snapshot = value as Partial<WorkflowSnapshot>
  return (
    typeof snapshot.id === "string" &&
    typeof snapshot.workflowKey === "string" &&
    typeof snapshot.contentHash === "string" &&
    typeof snapshot.createdAt === "number" &&
    typeof snapshot.name === "string" &&
    typeof snapshot.model === "object" &&
    snapshot.model !== null
  )
}

async function handleSnapshotRequest(
  request: SnapshotMessage
): Promise<SnapshotResponse> {
  try {
    if (request.type === "saveWorkflowSnapshot") {
      const existing = await findSnapshotByHash(
        request.snapshot.workflowKey,
        request.snapshot.contentHash
      )
      if (existing) return { ok: true, snapshot: existing }
      return { ok: true, snapshot: await saveSnapshot(request.snapshot) }
    }
    if (request.type === "listWorkflowSnapshots") {
      return { ok: true, snapshots: await listSnapshots(request.workflowKey) }
    }
    await deleteSnapshot(request.snapshotId)
    return { ok: true }
  } catch (error: unknown) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Local versioning failed."
    }
  }
}

function localGitErrorResponse(error: unknown): LocalGitResponse {
  if (error instanceof Error && "code" in error) {
    const code = (error as { code?: LocalGitResponse["code"] }).code
    return { ok: false, code, error: error.message }
  }
  return { ok: false, code: "STORAGE_ERROR", error: "The local service is unavailable." }
}

function githubErrorResponse(error: unknown): GitHubResponse {
  if (error instanceof Error && "code" in error) {
    const typed = error as { code?: GitHubResponse["code"]; confirmation?: GitHubResponse["confirmation"] }
    return {
      ok: false,
      code: typed.code,
      confirmation: typed.confirmation,
      conflicts:
        Array.isArray((error as { conflicts?: unknown }).conflicts)
          ? ((error as unknown as { conflicts: string[] }).conflicts)
          : undefined,
      error: error.message
    }
  }
  return { ok: false, code: "NETWORK_ERROR", error: "The GitHub service is unavailable." }
}

async function handleGitHubRequest(request: GitHubRequest): Promise<GitHubResponse> {
  try {
    if (request.type === "githubStartDeviceFlow") {
      const flow = await githubAuth.startDeviceFlow()
      void chrome.tabs.create({ url: flow.verificationUri })
      return { ok: true, ...flow }
    }
    if (request.type === "githubWaitForAuthorization") {
      await githubAuth.waitForAuthorization()
      return { ok: true, connected: true }
    }
    if (request.type === "githubCancelDeviceFlow") {
      githubAuth.cancelDeviceFlow()
      return { ok: true }
    }
    if (request.type === "githubConnectWithToken") {
      await githubAuth.connectWithToken(request.token)
      try {
        await pushService.getAuthor()
      } catch (error: unknown) {
        await githubAuth.disconnect()
        throw error
      }
      return { ok: true, connected: true }
    }
    if (request.type === "githubDisconnect") {
      await githubAuth.disconnect()
      return { ok: true }
    }
    if (request.type === "githubIsConnected") {
      return { ok: true, connected: await githubAuth.isConnected() }
    }
    if (request.type === "githubListRepositories") {
      return { ok: true, repositories: await pushService.listRepositories() }
    }
    if (request.type === "githubGetAuthor") {
      return { ok: true, author: await pushService.getAuthor() }
    }
    if (request.type === "githubListBranches") {
      return {
        ok: true,
        branches: await pushService.listBranches(request.owner, request.repo)
      }
    }
    if (request.type === "githubLinkRemote") {
      return { ok: true, remote: await pushService.linkRemote(request.config) }
    }
    if (request.type === "githubGetPushStatus") {
      return { ok: true, pushStatus: await pushService.getPushStatus() }
    }
    if (request.type === "githubPull") {
      return {
        ok: true,
        pullResult: await pushService.pull({
          workflowId: request.workflowId,
          workflow: request.workflow
        })
      }
    }
    return { ok: true, pushResult: await pushService.push(request.options) }
  } catch (error: unknown) {
    return githubErrorResponse(error)
  }
}

async function handleLocalGitRequest(
  request: LocalGitRequest
): Promise<LocalGitResponse> {
  try {
    if (request.type === "refreshLocalGitStatus") {
      const service = new DefaultLocalGitService(
        new ProvidedWorkflowSource(request.workflow)
      )
      return {
        ok: true,
        status: await service.refreshStatus(request.workflowId)
      }
    }
    if (request.type === "addLocalGit") {
      const service = new DefaultLocalGitService(
        new ProvidedWorkflowSource(request.workflow)
      )
      return {
        ok: true,
        addResult: await service.add(
          request.workflowId,
          request.filePath
        )
      }
    }
    if (request.type === "commitLocalGit") {
      return {
        ok: true,
        commit: await localGitService.commit(request.message, request.author)
      }
    }
    return {
      ok: true,
      commits: await localGitService.listCommits(request.limit)
    }
  } catch (error: unknown) {
    console.error(`${LOG_PREFIX} local request failed`, {
      type: request.type,
      error: error instanceof Error ? error.message : "unknown"
    })
    return localGitErrorResponse(error)
  }
}

chrome.runtime.onMessage.addListener(
  (
    message: unknown,
    _sender,
    sendResponse: (response: BackgroundResponse) => void
  ) => {
    if (isSnapshotRequest(message)) {
      void handleSnapshotRequest(message).then(sendResponse)
      return true
    }

    if (isN8nWorkflowRequest(message)) {
      void readN8nWorkflowFromTab(_sender.tab?.id, message.workflowId).then(
        sendResponse
      )
      return true
    }

    if (isLocalGitRequest(message)) {
      void handleLocalGitRequest(message).then(sendResponse)
      return true
    }

    if (isGitHubRequest(message)) {
      void handleGitHubRequest(message).then(sendResponse)
      return true
    }

    if (!isRawWorkflowRequest(message) || !isAllowedRawUrl(message.url)) {
      return false
    }

    void fetch(message.url, { redirect: "follow" })
      .then(async (response) => {
        if (!response.ok) {
          sendResponse({ ok: false, error: `HTTP ${response.status}` })
          return
        }
        sendResponse({ ok: true, text: await response.text() })
      })
      .catch((error: unknown) => {
        sendResponse({
          ok: false,
          error:
            error instanceof Error ? error.message : "Download failed"
        })
      })

    return true
  }
)
