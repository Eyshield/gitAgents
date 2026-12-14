import { Button } from "@/components/ui/button"
import { useGitHubConnection } from "@/hooks/useGitHubConnection"

import "@/styles/globals.css"

type GitHubConnectionProps = {
  reconnectSignal?: number
  onLinked?: () => void
}

const APP_SLUG = process.env.PLASMO_PUBLIC_GITHUB_APP_SLUG ?? ""

export function GitHubConnection({
  reconnectSignal = 0,
  onLinked
}: GitHubConnectionProps) {
  const {
    state,
    setField,
    startDeviceFlow,
    connectWithToken,
    chooseRepository,
    link,
    refreshRepositories,
    cancelFlow,
    disconnect
  } = useGitHubConnection(reconnectSignal, onLinked)

  if (state.loading) {
    return (
      <p className="text-xs text-muted-foreground">
        Checking GitHub connection…
      </p>
    )
  }

  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-foreground">
            GitHub connection
          </h2>
          <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
            Step 1: connect GitHub to authorize writing local commits.
          </p>
        </div>
        {state.connected && (
          <Button
            disabled={state.working}
            onClick={() => void disconnect()}
            size="sm"
            type="button"
            variant="outline">
            Disconnect
          </Button>
        )}
      </div>

      {!state.connected && !state.flowCode && (
        <Button
          className="w-full"
          disabled={state.working}
          onClick={() => void startDeviceFlow()}
          type="button">
          {state.working ? "Connecting…" : "Connect with GitHub"}
        </Button>
      )}

      {state.flowCode && (
        <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3 text-xs">
          <p className="font-medium text-foreground">
            GitHub authorization pending
          </p>
          <p className="text-muted-foreground">
            Enter this code in the open GitHub tab:
          </p>
          <p className="font-mono text-lg font-semibold tracking-widest text-primary">
            {state.flowCode}
          </p>
          <p className="text-muted-foreground">
            {state.flowExpiresAt
              ? `The code expires at ${new Date(state.flowExpiresAt).toLocaleTimeString()}.`
              : "Waiting…"}
          </p>
          <Button
            onClick={cancelFlow}
            size="sm"
            type="button"
            variant="outline">
            Cancel
          </Button>
        </div>
      )}

      {!state.connected && !state.flowCode && (
        <details className="rounded-md border border-border p-2">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Another method: use a GitHub PAT
          </summary>
          <div className="mt-2 space-y-2">
            <p className="text-xs leading-4 text-muted-foreground">
              Use a fine-grained PAT with{" "}
              <span className="font-mono text-foreground">
                Contents: Read and write
              </span>{" "}
              on the target repository.
            </p>
            <input
              aria-label="Token GitHub"
              className="h-8 w-full rounded-md border border-input bg-base px-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-ring"
              onChange={(event) => setField("token", event.target.value)}
              placeholder="github_pat_…"
              type="password"
              value={state.token}
            />
            <Button
              disabled={state.working || !state.token.trim()}
              onClick={() => void connectWithToken()}
              size="sm"
              type="button">
              Test PAT
            </Button>
          </div>
        </details>
      )}

      {state.connected && (
        <div className="space-y-3 border-t border-border pt-3">
          <div className="border-b border-border pb-3 text-xs">
            <p className="flex items-center gap-2 font-medium text-foreground">
              <span className="size-1.5 rounded-full bg-success" />
              GitHub connection active
            </p>
            <p className="mt-1 text-muted-foreground">
              {state.connectionMethod === "pat"
                ? "PAT verified. Enter the repository manually below."
                : "Step 2: choose a repository provided by the application."}
            </p>
          </div>

          {state.repositories.length > 0 && (
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-xs text-muted-foreground">
                  Repository provided by the GitHub App
                </span>
                <select
                  className="h-8 w-full rounded-md border border-input bg-base px-2 text-xs text-foreground"
                  onChange={(event) =>
                    void chooseRepository(event.target.value)
                  }
                  value={state.selectedRepo}>
                  <option value="">Choose a repository</option>
                  {state.repositories.map((repository) => (
                    <option
                      key={repository.fullName}
                      value={repository.fullName}>
                      {repository.fullName}
                    </option>
                  ))}
                </select>
              </label>
              {state.selectedRepo && (
                <>
                  <label className="block space-y-1">
                    <span className="text-xs text-muted-foreground">
                      Target branch
                    </span>
                    <select
                      className="h-8 w-full rounded-md border border-input bg-base px-2 text-xs text-foreground"
                      onChange={(event) =>
                        setField("branch", event.target.value)
                      }
                      value={state.branch}>
                      {state.branches.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </label>
                  <LinkFields
                    authorEmail={state.authorEmail}
                    authorName={state.authorName}
                    basePath={state.basePath}
                    onAuthorEmailChange={(value) =>
                      setField("authorEmail", value)
                    }
                    onAuthorNameChange={(value) =>
                      setField("authorName", value)
                    }
                    onBasePathChange={(value) => setField("basePath", value)}
                  />
                  <Button
                    className="w-full"
                    disabled={state.working || !state.branch}
                    onClick={() => void link()}
                    type="button">
                    Link this repository
                  </Button>
                </>
              )}
            </div>
          )}

          {state.repositories.length === 0 && (
            <div className="space-y-3 rounded-md border border-border p-3">
              <div>
                <p className="text-xs font-medium text-foreground">
                  No repositories provided automatically
                </p>
                <p className="mt-1 text-xs leading-4 text-muted-foreground">
                  This is not an error: with a PAT, enter the owner, repository,
                  and branch directly. With Device Flow, install the application
                  on the repository first.
                </p>
              </div>
              {APP_SLUG ? (
                <Button asChild size="sm" type="button" variant="outline">
                  <a
                    href={`https://github.com/apps/${APP_SLUG}/installations/new`}
                    rel="noreferrer"
                    target="_blank">
                    Install the GitHub application
                  </a>
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  The GitHub App slug is not configured.
                </p>
              )}
              <Button
                onClick={refreshRepositories}
                size="sm"
                type="button"
                variant="outline">
                Refresh repositories
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <input
                  aria-label="GitHub owner"
                  className="h-8 min-w-0 rounded-md border border-input bg-base px-2 text-xs text-foreground"
                  onChange={(event) =>
                    setField("manualOwner", event.target.value)
                  }
                  placeholder="Owner"
                  value={state.manualOwner}
                />
                <input
                  aria-label="GitHub repository name"
                  className="h-8 min-w-0 rounded-md border border-input bg-base px-2 text-xs text-foreground"
                  onChange={(event) =>
                    setField("manualRepo", event.target.value)
                  }
                  placeholder="Repository"
                  value={state.manualRepo}
                />
              </div>
              <input
                aria-label="GitHub branch"
                className="h-8 w-full rounded-md border border-input bg-base px-2 text-xs text-foreground"
                onChange={(event) => setField("branch", event.target.value)}
                placeholder="main"
                value={state.branch}
              />
              <LinkFields
                authorEmail={state.authorEmail}
                authorName={state.authorName}
                basePath={state.basePath}
                onAuthorEmailChange={(value) =>
                  setField("authorEmail", value)
                }
                onAuthorNameChange={(value) => setField("authorName", value)}
                onBasePathChange={(value) => setField("basePath", value)}
              />
              <Button
                className="w-full"
                disabled={
                  state.working ||
                  !state.manualOwner.trim() ||
                  !state.manualRepo.trim() ||
                  !state.branch.trim()
                }
                onClick={() => void link()}
                type="button">
                Verify and link repository
              </Button>
            </div>
          )}
        </div>
      )}

      {state.notice && (
        <p className="text-xs text-success">{state.notice}</p>
      )}
      {state.error && (
        <p className="break-words text-xs text-error">{state.error}</p>
      )}
    </section>
  )
}

type LinkFieldsProps = {
  basePath: string
  authorName: string
  authorEmail: string
  onBasePathChange: (value: string) => void
  onAuthorNameChange: (value: string) => void
  onAuthorEmailChange: (value: string) => void
}

function LinkFields({
  basePath,
  authorName,
  authorEmail,
  onBasePathChange,
  onAuthorNameChange,
  onAuthorEmailChange
}: LinkFieldsProps) {
  return (
    <div className="space-y-2">
      <label className="block space-y-1">
        <span className="text-xs text-muted-foreground">Workflow folder</span>
        <input
          className="h-8 w-full rounded-md border border-input bg-base px-2 text-xs text-foreground"
          onChange={(event) => onBasePathChange(event.target.value)}
          value={basePath}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <input
          aria-label="Author name"
          className="h-8 min-w-0 rounded-md border border-input bg-base px-2 text-xs text-foreground"
          onChange={(event) => onAuthorNameChange(event.target.value)}
          placeholder="Author name"
          value={authorName}
        />
        <input
          aria-label="Author email"
          className="h-8 min-w-0 rounded-md border border-input bg-base px-2 text-xs text-foreground"
          onChange={(event) => onAuthorEmailChange(event.target.value)}
          placeholder="Author email"
          value={authorEmail}
        />
      </div>
    </div>
  )
}
