import { detectWorkflowFormat } from "@/core/workflows/detector"
import { GitHubApiError } from "@/integrations/github/githubClient"
import type {
  GitHubGitData,
  GitTreeEntry
} from "@/integrations/github/githubGitData"
import type { GitHubRepos } from "@/integrations/github/githubRepos"
import { PushError, type Commit, type PushResult, type Remote } from "@/models/localGit"
import { mapGitHubError } from "@/services/github/githubErrorMapper"
import {
  changedEntries,
  getExistingContent,
  remotePath
} from "@/services/github/remotePath"
import { hasObviousSecret } from "@/services/localGitService"
import { hashWorkflow } from "@/services/workflowNormalizer"
import type { LocalGitRepository } from "@/storage/localGitRepository"
import type { RemoteRepository } from "@/storage/remoteRepository"

export type PushDependencies = {
  repositories: GitHubRepos
  gitData: GitHubGitData
  localRepository: LocalGitRepository
  remotes: RemoteRepository
  getAuthor: () => Promise<{ name: string; email: string }>
  commitsAfter: (
    commits: Commit[],
    lastPushedCommitId: string | null
  ) => Commit[]
}

export type PushOptions = {
  confirmedDefaultBranch?: boolean
  confirmedOverwrite?: boolean
}

export async function executePush(
  deps: PushDependencies,
  options: PushOptions = {}
): Promise<PushResult> {
  const remote = await deps.remotes.get()
  if (!remote) {
    throw new PushError("NO_REMOTE_LINKED", "Link a GitHub repository first.")
  }

  const history = await deps.localRepository.getCommitHistory()
  const commits = deps.commitsAfter(history.commits, remote.lastPushedCommitId)
  if (commits.length === 0) {
    throw new PushError(
      "NOTHING_TO_PUSH",
      "There are no new commits to push."
    )
  }

  try {
    const branchData = await deps.repositories.getBranch(
      remote.owner,
      remote.repo,
      remote.branch
    )
    if (branchData.commit.sha !== remote.remoteHeadSha) {
      throw new PushError(
        "REMOTE_CHANGED",
        "The remote repository changed. Pull the remote changes before pushing again."
      )
    }

    const repository = await deps.repositories.getRepository(
      remote.owner,
      remote.repo
    )
    if (
      remote.branch === repository.default_branch &&
      !options.confirmedDefaultBranch
    ) {
      throw new PushError(
        "CONFIRMATION_REQUIRED",
        `Commits will be pushed directly to ${remote.branch}.`,
        "defaultBranch"
      )
    }

    const previousCommit = remote.lastPushedCommitId
      ? history.commits.find(
          (commit) => commit.id === remote.lastPushedCommitId
        )
      : undefined
    const plans: Array<{ commit: Commit; entries: Commit["entries"] }> = []
    let previousLocalCommit = previousCommit
    for (const commit of commits) {
      plans.push({
        commit,
        entries: changedEntries(commit, previousLocalCommit)
      })
      previousLocalCommit = commit
    }

    const normalizedContents = await validateAndNormalizePlans(deps, plans)
    const author = await deps.getAuthor()

    if (!remote.lastPushedCommitId && !options.confirmedOverwrite) {
      await checkFirstPushOverwrites(
        deps,
        remote,
        commits[0],
        normalizedContents
      )
    }

    let parentSha = remote.remoteHeadSha
    // Git Trees API expects a tree SHA here, not the parent commit SHA.
    let baseTreeSha = await deps.gitData.getCommitTree(
      remote.owner,
      remote.repo,
      parentSha
    )
    let latestSha = parentSha

    for (const plan of plans) {
      const { commit, entries } = plan
      const tree: GitTreeEntry[] = []
      for (const entry of entries) {
        const blob = await deps.localRepository.getBlob(entry.blobHash)
        if (!blob) {
          throw new PushError("STORAGE_ERROR", "Local blob not found.")
        }
        const content = normalizedContents.get(entry.blobHash) ?? blob.content
        const blobSha = await deps.gitData.createBlob(
          remote.owner,
          remote.repo,
          content
        )
        tree.push({
          path: remotePath(remote.basePath, entry.filePath),
          mode: "100644",
          type: "blob",
          sha: blobSha
        })
      }

      const treeSha = await deps.gitData.createTree(
        remote.owner,
        remote.repo,
        baseTreeSha,
        tree
      )
      const created = await deps.gitData.createCommit(
        remote.owner,
        remote.repo,
        {
          message: commit.message,
          tree: treeSha,
          parentSha,
          author: {
            name: author.name,
            email: author.email,
            date: new Date(commit.timestamp).toISOString()
          }
        }
      )
      latestSha = created.sha
      parentSha = created.sha
      baseTreeSha = treeSha
    }

    await deps.gitData.updateBranch(
      remote.owner,
      remote.repo,
      remote.branch,
      latestSha
    )
    await deps.remotes.updateAfterPush(
      remote.remoteHeadSha,
      latestSha,
      history.head.commitId!
    )
    return {
      pushedCommits: commits.length,
      headSha: latestSha,
      commitUrl: `https://github.com/${remote.owner}/${remote.repo}/commit/${latestSha}`
    }
  } catch (error: unknown) {
    if (error instanceof PushError) throw error
    if (error instanceof GitHubApiError && error.status === 422) {
      throw new PushError(
        "REMOTE_CHANGED",
        "The remote repository changed. Pull the remote changes before pushing again."
      )
    }
    throw mapGitHubError(error)
  }
}

async function validateAndNormalizePlans(
  deps: Pick<PushDependencies, "localRepository">,
  plans: Array<{ commit: Commit; entries: Commit["entries"] }>
): Promise<Map<string, string>> {
  const normalizedContents = new Map<string, string>()
  for (const plan of plans) {
    for (const entry of plan.entries) {
      const blob = await deps.localRepository.getBlob(entry.blobHash)
      if (!blob) {
        throw new PushError("STORAGE_ERROR", "Local blob not found.")
      }
      let workflow: unknown
      try {
        workflow = JSON.parse(blob.content) as unknown
      } catch {
        throw new PushError(
          "STORAGE_ERROR",
          `The workflow ${entry.filePath} contains invalid JSON and was not pushed.`
        )
      }
      if (detectWorkflowFormat(workflow) !== "n8n") {
        throw new PushError(
          "STORAGE_ERROR",
          `The file ${entry.filePath} is not a valid n8n workflow and was not pushed.`
        )
      }
      const normalized = await hashWorkflow(workflow)
      normalizedContents.set(entry.blobHash, normalized.content)
      if (hasObviousSecret(workflow) || hasObviousSecret(blob.content)) {
        throw new PushError(
          "SECRET_DETECTED",
          "A potential secret was detected. Push is blocked before any write."
        )
      }
    }
  }
  return normalizedContents
}

async function checkFirstPushOverwrites(
  deps: Pick<PushDependencies, "localRepository" | "repositories">,
  remote: Remote,
  firstCommit: Commit,
  normalizedContents: Map<string, string>
): Promise<void> {
  for (const entry of firstCommit.entries) {
    const blob = await deps.localRepository.getBlob(entry.blobHash)
    if (!blob) {
      throw new PushError("STORAGE_ERROR", "Local blob not found.")
    }
    const path = remotePath(remote.basePath, entry.filePath)
    const existing = await getExistingContent(deps.repositories, remote, path)
    const content = normalizedContents.get(entry.blobHash) ?? blob.content
    if (existing !== undefined && existing !== content) {
      throw new PushError(
        "CONFIRMATION_REQUIRED",
        `The file ${path} already exists on GitHub and will be overwritten.`,
        "overwrite"
      )
    }
  }
}
