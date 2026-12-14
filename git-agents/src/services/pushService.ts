import { githubAuth, type GitHubAuth } from "@/integrations/github/githubAuth"
import { githubClient, type GitHubClient } from "@/integrations/github/githubClient"
import {
  githubGitData,
  type GitHubGitData
} from "@/integrations/github/githubGitData"
import {
  githubRepos,
  type GitHubBranch,
  type GitHubRepos,
  type RepoRef
} from "@/integrations/github/githubRepos"
import {
  PushError,
  type Commit,
  type LinkConfig,
  type PullResult,
  type PushResult,
  type Remote
} from "@/models/localGit"
import {
  mapGitHubError,
  mapPullError
} from "@/services/github/githubErrorMapper"
import { executePull, type PullInput } from "@/services/github/pullOperation"
import { executePush, type PushOptions } from "@/services/github/pushOperation"
import { normalizeBasePath } from "@/services/github/remotePath"
import { saveAuthor } from "@/storage/authorStorage"
import { LocalGitRepository } from "@/storage/localGitRepository"
import { remoteRepository, RemoteRepository } from "@/storage/remoteRepository"

export { mapGitHubError, mapPullError }
export type { PullInput }

export type PushStatus = {
  linked: boolean
  ahead: number
  branch?: string
  owner?: string
  repo?: string
}

export interface PushService {
  getAuthor(): Promise<{ name: string; email: string }>
  listRepositories(): Promise<RepoRef[]>
  listBranches(owner: string, repo: string): Promise<string[]>
  linkRemote(config: LinkConfig): Promise<Remote>
  getPushStatus(): Promise<PushStatus>
  push(options?: PushOptions): Promise<PushResult>
  pull(input?: PullInput): Promise<PullResult>
}

/** Service de synchronisation GitHub : liaison du dépôt, push des commits locaux et pull avec détection de conflits. */
export class DefaultPushService implements PushService {
  constructor(
    private readonly auth: GitHubAuth = githubAuth,
    private readonly client: GitHubClient = githubClient,
    private readonly repositories: GitHubRepos = githubRepos,
    private readonly gitData: GitHubGitData = githubGitData,
    private readonly localRepository = new LocalGitRepository(),
    private readonly remotes: RemoteRepository = remoteRepository
  ) {}

  /** Liste les dépôts GitHub accessibles à l'utilisateur. */
  listRepositories(): Promise<RepoRef[]> {
    return this.repositories.listRepositories().catch((error: unknown) => {
      throw mapGitHubError(error, "repo")
    })
  }

  /** Liste les branches d'un dépôt GitHub. */
  listBranches(owner: string, repo: string): Promise<string[]> {
    return this.repositories
      .listBranches(owner, repo)
      .catch((error: unknown) => {
        throw mapGitHubError(error, "branch")
      })
  }

  /** Lie le workflow local à un dépôt/branche GitHub (vérifie l'accès en écriture) et enregistre le remote « origin ». */
  async linkRemote(config: LinkConfig): Promise<Remote> {
    const owner = config.owner.trim()
    const repo = config.repo.trim()
    const branch = config.branch.trim()
    if (!owner || !repo || !branch) {
      throw new PushError(
        "REPO_NOT_FOUND",
        "Repository and branch are required."
      )
    }
    const basePath = normalizeBasePath(config.basePath)
    try {
      const repository = await this.repositories.getRepository(owner, repo)
      if (repository.permissions?.push !== true) {
        throw new PushError(
          "NO_REPO_ACCESS",
          "You do not have write access to this repository."
        )
      }
      let branchData: GitHubBranch
      try {
        branchData = await this.repositories.getBranch(owner, repo, branch)
      } catch (error: unknown) {
        throw mapGitHubError(error, "branch")
      }
      const user = await this.repositories.getUser()
      const author = {
        name: config.authorName?.trim() || user.name?.trim() || user.login,
        email:
          config.authorEmail?.trim() ||
          user.email?.trim() ||
          `${user.id}+${user.login}@users.noreply.github.com`
      }
      await saveAuthor(author)
      const remote: Remote = {
        name: "origin",
        provider: "github",
        owner,
        repo,
        branch,
        basePath,
        remoteHeadSha: branchData.commit.sha,
        lastPushedCommitId: null,
        linkedAt: Date.now()
      }
      await this.remotes.save(remote)
      return remote
    } catch (error: unknown) {
      if (error instanceof PushError) throw error
      throw mapGitHubError(error, "repo")
    }
  }

  /** Récupère l'auteur (nom, email) depuis le compte GitHub et le sauvegarde localement. */
  async getAuthor(): Promise<{ name: string; email: string }> {
    try {
      const user = await this.repositories.getUser()
      const author = {
        name: user.name?.trim() || user.login,
        email:
          user.email?.trim() ||
          `${user.id}+${user.login}@users.noreply.github.com`
      }
      await saveAuthor(author)
      return author
    } catch (error: unknown) {
      throw mapGitHubError(error)
    }
  }

  /** Retourne l'état du remote : lié ou non, et nombre de commits locaux en avance. */
  async getPushStatus(): Promise<PushStatus> {
    const remote = await this.remotes.get()
    if (!remote) return { linked: false, ahead: 0 }
    const history = await this.localRepository.getCommitHistory()
    return {
      linked: true,
      ahead: this.commitsAfter(history.commits, remote.lastPushedCommitId)
        .length,
      branch: remote.branch,
      owner: remote.owner,
      repo: remote.repo
    }
  }

  /** Pousse les commits locaux vers GitHub (contrôles de secrets, de format et de confirmation avant toute écriture). */
  push(options: PushOptions = {}): Promise<PushResult> {
    return executePush(
      {
        repositories: this.repositories,
        gitData: this.gitData,
        localRepository: this.localRepository,
        remotes: this.remotes,
        getAuthor: () => this.getAuthor(),
        commitsAfter: (commits, lastPushedCommitId) =>
          this.commitsAfter(commits, lastPushedCommitId)
      },
      options
    )
  }

  /** Récupère les changements distants, les fusionne (base/local/distant) et crée un commit local, ou échoue en cas de conflit. */
  pull(input: PullInput = {}): Promise<PullResult> {
    return executePull(
      {
        repositories: this.repositories,
        localRepository: this.localRepository,
        remotes: this.remotes
      },
      input
    )
  }

  /** Retourne les commits situés après le dernier commit poussé (tous si rien n'a encore été poussé). */
  private commitsAfter(
    commits: Commit[],
    lastPushedCommitId: string | null
  ): Commit[] {
    if (!lastPushedCommitId) return commits
    const index = commits.findIndex(
      (commit) => commit.id === lastPushedCommitId
    )
    if (index < 0) {
      throw new PushError(
        "STORAGE_ERROR",
        "Local remote history is inconsistent."
      )
    }
    return commits.slice(index + 1)
  }
}

export const pushService = new DefaultPushService()
