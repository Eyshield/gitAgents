import { GitHubApiError } from "@/integrations/github/githubClient"
import type { GitHubContent, GitHubRepos } from "@/integrations/github/githubRepos"
import { PullError, PushError, type Commit, type Remote } from "@/models/localGit"
import { hashWorkflow } from "@/services/workflowNormalizer"

export type RemoteFile = {
  path: string
  content: string
  hash: string
}

/** Nettoie le dossier cible (slashs de début/fin) et rejette les segments vides, `.` ou `..`. */
export function normalizeBasePath(value: string): string {
  const path = value.trim().replace(/^\/+|\/+$/g, "")
  if (
    path
      .split("/")
      .some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new PushError("STORAGE_ERROR", "The target folder is invalid.")
  }
  return path
}

/** Construit le chemin distant d'un fichier `.json` à partir du dossier cible, avec validation du chemin. */
export function remotePath(basePath: string, filePath: string): string {
  const cleanFilePath = filePath.replace(/^\/+/, "")
  if (
    !cleanFilePath.endsWith(".json") ||
    cleanFilePath
      .split("/")
      .some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new PushError("STORAGE_ERROR", "The workflow path is invalid.")
  }
  return basePath ? `${basePath}/${cleanFilePath}` : cleanFilePath
}

/** Indexe les entrées d'un commit par `workflowId`. */
export function entriesByWorkflow(
  commit: Commit | undefined
): Map<string, Commit["entries"][number]> {
  return new Map(
    (commit?.entries ?? []).map((entry) => [entry.workflowId, entry])
  )
}

/** Indexe les entrées d'un commit par chemin de fichier. */
export function entriesByPath(
  commit: Commit | undefined
): Map<string, Commit["entries"][number]> {
  return new Map(
    (commit?.entries ?? []).map((entry) => [entry.filePath, entry])
  )
}

/** Retourne les entrées du commit nouvelles ou modifiées (hash ou chemin) par rapport au commit précédent. */
export function changedEntries(
  commit: Commit,
  previous: Commit | undefined
): Commit["entries"] {
  const previousEntries = entriesByWorkflow(previous)
  return commit.entries.filter((entry) => {
    const previousEntry = previousEntries.get(entry.workflowId)
    return (
      !previousEntry ||
      previousEntry.blobHash !== entry.blobHash ||
      previousEntry.filePath !== entry.filePath
    )
  })
}

/** Liste triée des chemins avec des changements locaux en attente (index + workflow courant modifié). */
export function hasLocalChanges(
  index: Array<{ filePath: string }>,
  workflowPath: string | undefined,
  workflowChanged: boolean
): string[] {
  const paths = new Set(index.map((entry) => entry.filePath))
  if (workflowChanged && workflowPath) paths.add(workflowPath)
  return Array.from(paths).sort()
}

/** Décode le contenu base64 d'un fichier GitHub en texte UTF-8. */
export function decodeGitHubContent(content: GitHubContent): string | undefined {
  if (content.type !== "file" || !content.content) return undefined
  const normalized = content.content.replace(/\s/g, "")
  const bytes = Uint8Array.from(atob(normalized), (character) =>
    character.charCodeAt(0)
  )
  return new TextDecoder().decode(bytes)
}

/** Lit un fichier distant à une référence donnée ; retourne `undefined` s'il n'existe pas (404). */
export async function getExistingContent(
  repositories: GitHubRepos,
  remote: Remote,
  path: string,
  ref = remote.branch
): Promise<string | undefined> {
  try {
    const content = await repositories.getContent(
      remote.owner,
      remote.repo,
      path,
      ref
    )
    return decodeGitHubContent(content)
  } catch (error: unknown) {
    if (error instanceof GitHubApiError && error.status === 404) {
      return undefined
    }
    throw error
  }
}

/** Lit un workflow distant, valide son JSON et retourne son contenu normalisé avec son hash. */
export async function readRemoteFile(
  repositories: GitHubRepos,
  remote: Remote,
  path: string,
  ref: string
): Promise<RemoteFile | undefined> {
  const content = await getExistingContent(repositories, remote, path, ref)
  if (content === undefined) return undefined
  let workflow: unknown
  try {
    workflow = JSON.parse(content) as unknown
  } catch {
    throw new PullError(
      "STORAGE_ERROR",
      `The remote file ${path} does not contain valid workflow JSON.`
    )
  }
  const normalized = await hashWorkflow(workflow)
  return { path, content: normalized.content, hash: normalized.hash }
}

/** Extrait l'id du workflow depuis son JSON, ou utilise le chemin du fichier à défaut. */
export function getRemoteWorkflowId(content: string, path: string): string {
  try {
    const parsed = JSON.parse(content) as { id?: unknown }
    if (typeof parsed.id === "string" && parsed.id.trim()) return parsed.id
  } catch {
    // readRemoteFile already validates the JSON before this helper is called.
  }
  return path
}
