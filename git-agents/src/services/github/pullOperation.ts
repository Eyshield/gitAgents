import type {
  GitHubBranch,
  GitHubRepos
} from "@/integrations/github/githubRepos"
import {
  PullError,
  type BlobRecord,
  type Commit,
  type PullResult
} from "@/models/localGit"
import { mapPullError } from "@/services/github/githubErrorMapper"
import {
  entriesByPath,
  getRemoteWorkflowId,
  hasLocalChanges,
  readRemoteFile,
  remotePath,
  type RemoteFile
} from "@/services/github/remotePath"
import {
  hashWorkflow,
  sha256,
  stableStringify
} from "@/services/workflowNormalizer"
import type { LocalGitRepository } from "@/storage/localGitRepository"
import type { RemoteRepository } from "@/storage/remoteRepository"

export type PullInput = {
  workflowId?: string
  workflow?: unknown
}

export type PullDependencies = {
  repositories: GitHubRepos
  localRepository: LocalGitRepository
  remotes: RemoteRepository
}

export async function executePull(
  deps: PullDependencies,
  input: PullInput = {}
): Promise<PullResult> {
  const remote = await deps.remotes.get()
  if (!remote) {
    throw new PullError(
      "NO_REMOTE_LINKED",
      'No Git remote named "origin" is configured.'
    )
  }

  try {
    let branchData: GitHubBranch
    try {
      branchData = await deps.repositories.getBranch(
        remote.owner,
        remote.repo,
        remote.branch
      )
    } catch (error: unknown) {
      throw mapPullError(error, "branch")
    }

    const remoteHeadSha = branchData.commit.sha
    if (remoteHeadSha === remote.remoteHeadSha) {
      return {
        status: "up-to-date",
        updatedFiles: 0,
        remoteHeadSha,
        conflicts: []
      }
    }

    const state = await deps.localRepository.getState()
    const headEntries = state.headCommit?.entries ?? []
    const baseCommit = remote.lastPushedCommitId
      ? await deps.localRepository.getCommit(remote.lastPushedCommitId)
      : undefined
    const baseEntries = entriesByPath(baseCommit)
    const headEntriesByFile = entriesByPath(state.headCommit)
    const trackedPaths = new Set<string>([
      ...headEntries.map((entry) => entry.filePath),
      ...state.index.map((entry) => entry.filePath),
      ...Array.from(baseEntries.keys())
    ])

    let currentWorkflowHash: string | undefined
    let currentWorkflowPath: string | undefined
    let currentWorkflowChanged = false
    if (input.workflow !== undefined) {
      const current = await hashWorkflow(input.workflow)
      currentWorkflowHash = current.hash
      const currentEntry = input.workflowId
        ? headEntries.find((entry) => entry.workflowId === input.workflowId)
        : undefined
      currentWorkflowPath = currentEntry?.filePath
      currentWorkflowChanged = currentEntry?.blobHash !== current.hash
      if (currentWorkflowPath) trackedPaths.add(currentWorkflowPath)
    }

    if (trackedPaths.size === 0) {
      await deps.remotes.updateAfterPull(
        remote.remoteHeadSha,
        remoteHeadSha,
        remote.lastPushedCommitId
      )
      return {
        status: "updated",
        updatedFiles: 0,
        remoteHeadSha,
        conflicts: []
      }
    }

    const remoteFiles = new Map<string, RemoteFile | undefined>()
    const baseFiles = new Map<string, RemoteFile | undefined>()
    for (const path of trackedPaths) {
      remoteFiles.set(
        path,
        await readRemoteFile(
          deps.repositories,
          remote,
          remotePath(remote.basePath, path),
          remote.branch
        )
      )
      baseFiles.set(
        path,
        await readRemoteFile(
          deps.repositories,
          remote,
          remotePath(remote.basePath, path),
          remote.remoteHeadSha
        )
      )
    }

    const pendingPaths = hasLocalChanges(
      state.index,
      currentWorkflowPath,
      currentWorkflowChanged
    )
    const conflicts = new Set<string>()
    const mergedEntries = new Map<string, Commit["entries"][number]>()
    const blobs = new Map<string, BlobRecord>()
    let updatedFiles = 0

    for (const path of trackedPaths) {
      const localEntry = headEntriesByFile.get(path)
      const baseEntry = baseEntries.get(path)
      const remoteFile = remoteFiles.get(path)
      const baseFile = baseFiles.get(path)
      const localHash = localEntry?.blobHash
      // The remote file at the last known remote head is the source of truth
      // for the pushed baseline.
      const baseHash = baseFile?.hash ?? baseEntry?.blobHash
      const remoteHash = remoteFile?.hash
      const localChanged = localHash !== baseHash
      const remoteChanged = remoteHash !== baseHash

      if (localChanged && remoteChanged && localHash !== remoteHash) {
        conflicts.add(path)
      }
      if (remoteChanged && localHash !== remoteHash) updatedFiles += 1

      if (remoteFile) {
        if (remoteChanged) {
          const workflowId =
            localEntry?.workflowId ??
            getRemoteWorkflowId(remoteFile.content, path)
          mergedEntries.set(path, {
            workflowId,
            filePath: path,
            blobHash: remoteFile.hash
          })
          blobs.set(remoteFile.hash, {
            hash: remoteFile.hash,
            content: remoteFile.content,
            size: new TextEncoder().encode(remoteFile.content).byteLength,
            createdAt: Date.now()
          })
        } else if (localEntry) {
          mergedEntries.set(path, localEntry)
        }
      } else if (!remoteChanged && localEntry) {
        mergedEntries.set(path, localEntry)
      }
    }

    for (const path of pendingPaths) {
      const remoteFile = remoteFiles.get(path)
      const localEntry = headEntriesByFile.get(path)
      const currentHash =
        path === currentWorkflowPath ? currentWorkflowHash : localEntry?.blobHash
      if (remoteFile?.hash !== currentHash) conflicts.add(path)
    }

    if (conflicts.size > 0) {
      const conflictList = Array.from(conflicts).sort()
      throw new PullError(
        "MERGE_CONFLICT",
        `Pull stopped because of merge conflicts. Conflicted files: ${conflictList.join(", ")}`,
        conflictList
      )
    }
    if (pendingPaths.length > 0) {
      throw new PullError(
        "LOCAL_CHANGES",
        "Pull could not be completed. Commit or stash your local changes before pulling."
      )
    }

    const merged = Array.from(mergedEntries.values()).sort((left, right) =>
      left.filePath.localeCompare(right.filePath)
    )
    const current = [...headEntries].sort((left, right) =>
      left.filePath.localeCompare(right.filePath)
    )
    const entriesChanged = stableStringify(merged) !== stableStringify(current)
    const localAhead = state.head.commitId !== remote.lastPushedCommitId

    if (!entriesChanged) {
      await deps.remotes.updateAfterPull(
        remote.remoteHeadSha,
        remoteHeadSha,
        remote.lastPushedCommitId
      )
      return {
        status: localAhead ? "merged" : "updated",
        updatedFiles,
        remoteHeadSha,
        conflicts: []
      }
    }

    const timestamp = Date.now()
    const commitData = {
      parentId: state.head.commitId,
      message: `Pull origin/${remote.branch}`,
      author: "GitHub",
      timestamp,
      entries: merged
    }
    const commit: Commit = {
      id: await sha256(stableStringify(commitData)),
      ...commitData
    }
    await deps.localRepository.applyPulledCommit(
      commit,
      Array.from(blobs.values()),
      state.head.commitId,
      remote.remoteHeadSha,
      remoteHeadSha,
      localAhead ? remote.lastPushedCommitId : commit.id
    )
    return {
      status: localAhead ? "merged" : "updated",
      updatedFiles,
      remoteHeadSha,
      conflicts: []
    }
  } catch (error: unknown) {
    if (error instanceof PullError) throw error
    throw mapPullError(error, "network")
  }
}
