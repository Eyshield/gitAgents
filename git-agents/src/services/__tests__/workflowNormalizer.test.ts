import { describe, expect, it } from "vitest"

import { LocalGitError } from "@/models/localGit"
import {
  hashWorkflow,
  normalizeWorkflow,
  stableStringify
} from "@/services/workflowNormalizer"

describe("workflowNormalizer", () => {
  it("strips n8n response metadata keys at root and sorts keys deterministically", async () => {
    const workflowA = {
      id: "wf-1",
      name: "My Workflow",
      updatedAt: "2026-01-01T00:00:00Z",
      versionId: "v1",
      nodes: [{ type: "n8n-nodes-base.start", name: "Start", id: "1" }],
      connections: {}
    }
    const workflowB = {
      connections: {},
      nodes: [{ id: "1", name: "Start", type: "n8n-nodes-base.start" }],
      name: "My Workflow",
      id: "wf-1",
      updatedAt: "2026-05-05T12:00:00Z",
      checksum: "abc123"
    }

    const hashA = await hashWorkflow(workflowA)
    const hashB = await hashWorkflow(workflowB)

    expect(hashA.content).toBe(hashB.content)
    expect(hashA.hash).toBe(hashB.hash)
    expect(hashA.content.endsWith("\n")).toBe(true)
    expect(hashA.content).not.toContain("updatedAt")
    expect(hashA.content).not.toContain("versionId")
    expect(hashA.content).not.toContain("checksum")
  })

  it("throws LocalGitError INVALID_JSON on non-object workflow or NaN", () => {
    expect(() => normalizeWorkflow(null)).toThrowError(LocalGitError)
    expect(() => normalizeWorkflow(["not-an-object"])).toThrowError(
      LocalGitError
    )
    expect(() => stableStringify({ value: Number.NaN })).toThrowError(
      LocalGitError
    )
  })
})
