import { describe, expect, it } from "vitest"

import {
  LocalGitError,
  type BlobRecord,
  type Commit,
  type IndexEntry,
  type RefRecord
} from "@/models/localGit"
import {
  DefaultLocalGitService,
  ProvidedWorkflowSource,
  hasObviousSecret
} from "@/services/localGitService"
import type { LocalGitRepository, LocalGitState } from "@/storage/localGitRepository"

function createInMemoryRepository() {
  const blobs = new Map<string, BlobRecord>()
  const commits: Commit[] = []
  let index: IndexEntry[] = []
  let head: RefRecord = { name: "HEAD", commitId: null }

  const repo = {
    async getState(): Promise<LocalGitState> {
      const headCommit = head.commitId
        ? commits.find((c) => c.id === head.commitId)
        : undefined
      return { head: { ...head }, headCommit, index: [...index] }
    },
    async addBlobAndIndex(blob: BlobRecord, entry: IndexEntry): Promise<void> {
      if (!blobs.has(blob.hash)) blobs.set(blob.hash, blob)
      index = [...index.filter((i) => i.workflowId !== entry.workflowId), entry]
    },
    async commitAtomically(
      commit: Commit,
      expectedParentId: string | null
    ): Promise<void> {
      if (head.commitId !== expectedParentId) {
        throw new Error("HEAD changed during commit.")
      }
      commits.push(commit)
      head = { name: "HEAD", commitId: commit.id }
      index = []
    },
    async listCommits(limit = 10): Promise<Commit[]> {
      return [...commits].reverse().slice(0, limit)
    }
  } as unknown as LocalGitRepository

  return { repo }
}

describe("DefaultLocalGitService", () => {
  it("tracks untracked -> staged -> clean lifecycle", async () => {
    const workflow = { id: "wf-1", name: "Order Sync", nodes: [], connections: {} }
    const { repo } = createInMemoryRepository()
    const service = new DefaultLocalGitService(
      new ProvidedWorkflowSource(workflow),
      repo
    )

    const initial = await service.refreshStatus("wf-1")
    expect(initial.status).toBe("untracked")

    const added = await service.add("wf-1")
    expect(added.status).toBe("staged")
    expect(added.filePath).toBe("workflows/order-sync.json")

    const stagedStatus = await service.refreshStatus("wf-1")
    expect(stagedStatus.status).toBe("staged")

    const commit = await service.commit("Initial commit", "Alice")
    expect(commit.message).toBe("Initial commit")
    expect(commit.entries).toHaveLength(1)

    const cleanStatus = await service.refreshStatus("wf-1")
    expect(cleanStatus.status).toBe("clean")

    await expect(service.add("wf-1")).rejects.toThrowError(LocalGitError)
  })

  it("blocks staging when an obvious secret is present", async () => {
    const workflow = {
      id: "wf-2",
      name: "Secret Flow",
      nodes: [{ parameters: { apiKey: "sk-1234567890" } }],
      connections: {}
    }
    const { repo } = createInMemoryRepository()
    const service = new DefaultLocalGitService(
      new ProvidedWorkflowSource(workflow),
      repo
    )

    expect(hasObviousSecret(workflow)).toBe(true)
    await expect(service.add("wf-2")).rejects.toMatchObject({
      code: "SECRET_DETECTED"
    })
  })

  it("rejects unsaved workflows and empty commit messages", async () => {
    const { repo } = createInMemoryRepository()
    const service = new DefaultLocalGitService(
      new ProvidedWorkflowSource({}),
      repo
    )

    await expect(service.refreshStatus("new")).rejects.toMatchObject({
      code: "WORKFLOW_UNSAVED"
    })
    await expect(service.commit("   ")).rejects.toMatchObject({
      code: "EMPTY_MESSAGE"
    })
  })
})
