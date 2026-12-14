import { describe, expect, it } from "vitest"

import type { GitHubRepos } from "@/integrations/github/githubRepos"
import type {
  BlobRecord,
  Commit,
  PullError,
  Remote
} from "@/models/localGit"
import { executePull } from "@/services/github/pullOperation"
import { hashWorkflow } from "@/services/workflowNormalizer"
import type { LocalGitRepository, LocalGitState } from "@/storage/localGitRepository"
import type { RemoteRepository } from "@/storage/remoteRepository"

function encodeBase64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64")
}

describe("executePull", () => {
  it("returns up-to-date when remote SHA matches local remoteHeadSha", async () => {
    const remote: Remote = {
      name: "origin",
      provider: "github",
      owner: "octo",
      repo: "workflows",
      branch: "main",
      basePath: "workflows",
      remoteHeadSha: "sha-1",
      lastPushedCommitId: "c1",
      linkedAt: 100
    }

    const repositories = {
      async getBranch() {
        return { name: "main", commit: { sha: "sha-1" } }
      }
    } as unknown as GitHubRepos

    const remotes = {
      async get() {
        return remote
      }
    } as unknown as RemoteRepository

    const localRepository = {} as LocalGitRepository

    const result = await executePull({
      repositories,
      localRepository,
      remotes
    })

    expect(result.status).toBe("up-to-date")
    expect(result.updatedFiles).toBe(0)
  })

  it("throws MERGE_CONFLICT when both local and remote modified the same workflow", async () => {
    const baseWorkflow = { id: "wf-1", name: "Base", nodes: [], connections: {} }
    const localWorkflow = { id: "wf-1", name: "Local Edit", nodes: [], connections: {} }
    const remoteWorkflow = { id: "wf-1", name: "Remote Edit", nodes: [], connections: {} }

    const baseHash = await hashWorkflow(baseWorkflow)
    const localHash = await hashWorkflow(localWorkflow)
    const remoteHash = await hashWorkflow(remoteWorkflow)

    const remote: Remote = {
      name: "origin",
      provider: "github",
      owner: "octo",
      repo: "workflows",
      branch: "main",
      basePath: "",
      remoteHeadSha: "sha-base",
      lastPushedCommitId: "c-base",
      linkedAt: 100
    }

    const baseCommit: Commit = {
      id: "c-base",
      parentId: null,
      message: "base",
      author: "Alice",
      timestamp: 100,
      entries: [{ workflowId: "wf-1", filePath: "wf-1.json", blobHash: baseHash.hash }]
    }

    const headCommit: Commit = {
      id: "c-local",
      parentId: "c-base",
      message: "local",
      author: "Alice",
      timestamp: 200,
      entries: [{ workflowId: "wf-1", filePath: "wf-1.json", blobHash: localHash.hash }]
    }

    const repositories = {
      async getBranch() {
        return { name: "main", commit: { sha: "sha-remote-new" } }
      },
      async getContent(_owner: string, _repo: string, _path: string, ref?: string) {
        const content =
          ref === "sha-base" ? baseHash.content : remoteHash.content
        return { type: "file", content: encodeBase64(content) }
      }
    } as unknown as GitHubRepos

    const localRepository = {
      async getState(): Promise<LocalGitState> {
        return {
          head: { name: "HEAD", commitId: "c-local" },
          headCommit,
          index: []
        }
      },
      async getCommit(id: string) {
        return id === "c-base" ? baseCommit : headCommit
      }
    } as unknown as LocalGitRepository

    const remotes = {
      async get() {
        return remote
      }
    } as unknown as RemoteRepository

    try {
      await executePull({ repositories, localRepository, remotes })
      expect.unreachable("Expected executePull to throw MERGE_CONFLICT")
    } catch (error) {
      const pullError = error as PullError
      expect(pullError.code).toBe("MERGE_CONFLICT")
      expect(pullError.conflicts).toEqual(["wf-1.json"])
    }
  })

  it("pulls remote changes cleanly and records a new local commit", async () => {
    const baseWorkflow = { id: "wf-1", name: "Base", nodes: [], connections: {} }
    const remoteWorkflow = { id: "wf-1", name: "Remote Updated", nodes: [], connections: {} }

    const baseHash = await hashWorkflow(baseWorkflow)
    const remoteHash = await hashWorkflow(remoteWorkflow)

    const remote: Remote = {
      name: "origin",
      provider: "github",
      owner: "octo",
      repo: "workflows",
      branch: "main",
      basePath: "",
      remoteHeadSha: "sha-base",
      lastPushedCommitId: "c-base",
      linkedAt: 100
    }

    const baseCommit: Commit = {
      id: "c-base",
      parentId: null,
      message: "base",
      author: "Alice",
      timestamp: 100,
      entries: [{ workflowId: "wf-1", filePath: "wf-1.json", blobHash: baseHash.hash }]
    }

    let appliedCommit: Commit | undefined
    let appliedBlobs: BlobRecord[] = []

    const repositories = {
      async getBranch() {
        return { name: "main", commit: { sha: "sha-remote-new" } }
      },
      async getContent(_owner: string, _repo: string, _path: string, ref?: string) {
        const content =
          ref === "sha-base" ? baseHash.content : remoteHash.content
        return { type: "file", content: encodeBase64(content) }
      }
    } as unknown as GitHubRepos

    const localRepository = {
      async getState(): Promise<LocalGitState> {
        return {
          head: { name: "HEAD", commitId: "c-base" },
          headCommit: baseCommit,
          index: []
        }
      },
      async getCommit() {
        return baseCommit
      },
      async applyPulledCommit(commit: Commit, blobs: BlobRecord[]) {
        appliedCommit = commit
        appliedBlobs = blobs
      }
    } as unknown as LocalGitRepository

    const remotes = {
      async get() {
        return remote
      }
    } as unknown as RemoteRepository

    const result = await executePull({ repositories, localRepository, remotes })

    expect(result.status).toBe("updated")
    expect(result.updatedFiles).toBe(1)
    expect(result.remoteHeadSha).toBe("sha-remote-new")
    expect(appliedCommit?.entries[0]?.blobHash).toBe(remoteHash.hash)
    expect(appliedBlobs).toHaveLength(1)
  })
})
