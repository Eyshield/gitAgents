import { Button } from "@/components/ui/button"
import { useGitHubPush } from "@/hooks/useGitHubPush"

import "@/styles/globals.css"

type PushPanelProps = {
  refreshKey?: number
  onReconnect?: () => void
  workflowId?: string
  onPulled?: () => void
}

export function PushPanel({
  refreshKey = 0,
  onReconnect,
  workflowId,
  onPulled
}: PushPanelProps) {
  const {
    status,
    confirmation,
    setConfirmation,
    working,
    error,
    errorCode,
    conflicts,
    notice,
    refresh,
    push,
    confirm,
    pull
  } = useGitHubPush(refreshKey, workflowId, onPulled)

  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-foreground">Push GitHub</h2>
          {status?.linked ? (
            <p className="mt-1 truncate text-xs text-muted-foreground">
              origin → {status.owner}/{status.repo} ({status.branch})
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">
              No GitHub remote linked.
            </p>
          )}
        </div>
        <Button
          onClick={() => void refresh()}
          size="sm"
          type="button"
          variant="outline">
          Refresh
        </Button>
      </div>
      {status?.linked && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="size-1.5 rounded-full bg-primary" />↑ {status.ahead}{" "}
          commit(s) to push
        </p>
      )}
      {confirmation && (
        <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-2 text-xs text-foreground">
          <p>
            {confirmation === "defaultBranch"
              ? `Commits will be pushed directly to ${status?.branch}.`
              : "The file already exists on GitHub and will be overwritten."}
          </p>
          <div className="flex gap-2">
            <Button
              disabled={working}
              onClick={confirm}
              size="sm"
              type="button">
              Continue
            </Button>
            <Button
              onClick={() => setConfirmation(null)}
              size="sm"
              type="button"
              variant="outline">
              Cancel
            </Button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button
          disabled={!status?.linked || working || Boolean(confirmation)}
          onClick={() => void pull()}
          type="button"
          variant="outline">
          {working ? "Pulling…" : "Pull"}
        </Button>
        <Button
          disabled={
            !status?.linked ||
            status.ahead === 0 ||
            working ||
            Boolean(confirmation)
          }
          onClick={() => void push()}
          type="button">
          {working ? "Working…" : "Push"}
        </Button>
      </div>
      {errorCode === "REAUTH_REQUIRED" && (
        <Button
          className="w-full"
          onClick={onReconnect}
          type="button"
          variant="outline">
          Reconnect
        </Button>
      )}
      {notice && <p className="break-words text-xs text-success">{notice}</p>}
      {conflicts.length > 0 && (
        <div
          aria-live="assertive"
          className="rounded-md border border-error/40 bg-error/5 p-2 text-xs text-error"
          role="alert">
          <p className="font-medium">Conflicted files:</p>
          <ul className="mt-1 list-inside list-disc space-y-0.5 break-all">
            {conflicts.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="break-words text-xs text-error">{error}</p>}
    </section>
  )
}
