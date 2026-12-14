import { GitHubApiError } from "@/integrations/github/githubClient"
import { PullError, PushError } from "@/models/localGit"

/** Convertit une erreur quelconque en `PullError` (codes 401/403/404 GitHub, erreurs de stockage, réseau). */
export function mapPullError(
  error: unknown,
  fallback: "repo" | "branch" | "network" = "network"
): PullError {
  if (error instanceof PullError) return error
  if (error instanceof GitHubApiError) {
    if (error.status === 401) {
      return new PullError("REAUTH_REQUIRED", "GitHub reconnection required.")
    }
    if (error.status === 403) {
      return new PullError(
        "GITHUB_FORBIDDEN",
        "GitHub denied the requested access. Check repository permissions."
      )
    }
    if (error.status === 404) {
      if (fallback === "branch") {
        return new PullError("BRANCH_NOT_FOUND", "GitHub branch not found.")
      }
      if (fallback === "repo") {
        return new PullError("REPO_NOT_FOUND", "GitHub repository not found.")
      }
    }
  }
  if (
    error instanceof Error &&
    error.message === "The local remote changed during pull."
  ) {
    return new PullError("STORAGE_ERROR", error.message)
  }
  if (error instanceof Error && error.message === "HEAD changed during pull.") {
    return new PullError("STORAGE_ERROR", error.message)
  }
  return new PullError("NETWORK_ERROR", "Unable to complete the GitHub pull.")
}

/** Convertit une erreur quelconque en `PushError` (401, 403 avec rate limit, 404, erreurs de stockage, réseau). */
export function mapGitHubError(
  error: unknown,
  fallback: "repo" | "branch" | "network" = "network"
): PushError {
  if (error instanceof PushError) return error
  if (error instanceof GitHubApiError) {
    if (error.status === 401) {
      return new PushError("REAUTH_REQUIRED", "GitHub reconnection required.")
    }
    if (error.status === 403) {
      return new PushError(
        error.rateLimitRemaining === "0" ? "RATE_LIMITED" : "GITHUB_FORBIDDEN",
        error.rateLimitRemaining === "0"
          ? "The GitHub rate limit has been reached. Try again later."
          : "GitHub denied the requested access. Check repository permissions."
      )
    }
    if (error.status === 404) {
      if (fallback === "branch") {
        return new PushError("BRANCH_NOT_FOUND", "GitHub branch not found.")
      }
      if (fallback === "repo") {
        return new PushError("REPO_NOT_FOUND", "GitHub repository not found.")
      }
    }
  }
  if (
    error instanceof Error &&
    error.message === "The local remote changed during push."
  ) {
    return new PushError(
      "STORAGE_ERROR",
      "The local remote changed during push."
    )
  }
  return new PushError(
    "NETWORK_ERROR",
    "Unable to complete the GitHub operation."
  )
}
