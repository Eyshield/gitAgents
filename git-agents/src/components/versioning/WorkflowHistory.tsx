import { listWorkflowSnapshots } from "@/core/versioning/messaging"
import {
  formatSnapshotDate,
  getInitialWorkflowKey,
  getWorkflowChoices,
  getWorkflowSnapshots,
  hasWorkflowChoice,
  type WorkflowChoice
} from "@/core/versioning/snapshot-selectors"
import type { WorkflowSnapshot } from "@/core/versioning/types"
import { History, RefreshCw, RotateCcw } from "lucide-react"
import { useEffect, useState, type ChangeEvent } from "react"

type WorkflowHistoryProps = {
  snapshots?: WorkflowSnapshot[]
  onRestoreSnapshot?: (snapshot: WorkflowSnapshot) => void
}

function formatRelativeTime(timestamp: number): string {
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (diffSeconds < 60) return "just now"
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) return `${diffMinutes}m ago`
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return "Yesterday"
  if (diffDays < 7) return `${diffDays}d ago`
  return formatSnapshotDate(timestamp)
}

/** Lists locally saved workflow snapshots in the popup. */
export function WorkflowHistory({
  snapshots: controlledSnapshots,
  onRestoreSnapshot
}: WorkflowHistoryProps) {
  const [internalSnapshots, setInternalSnapshots] = useState<WorkflowSnapshot[]>(
    []
  )
  const [workflowKey, setWorkflowKey] = useState("")
  const [loading, setLoading] = useState(controlledSnapshots === undefined)
  const [error, setError] = useState<string | null>(null)
  const [restoredId, setRestoredId] = useState<string | null>(null)

  const snapshots = controlledSnapshots ?? internalSnapshots

  async function loadSnapshots() {
    setLoading(true)
    setError(null)
    try {
      const response = await listWorkflowSnapshots()
      if (!response.ok || !response.snapshots) {
        setError(response.error ?? "Unable to load local history.")
        setLoading(false)
        return
      }

      const availableSnapshots = response.snapshots
      const choices = getWorkflowChoices(availableSnapshots)
      const currentWorkflowExists = hasWorkflowChoice(choices, workflowKey)
      const nextWorkflowKey = currentWorkflowExists
        ? workflowKey
        : getInitialWorkflowKey(choices)

      setInternalSnapshots(availableSnapshots)
      setWorkflowKey(nextWorkflowKey)
    } catch {
      setError(
        "The local snapshot service is unavailable. Reload the extension."
      )
    }
    setLoading(false)
  }

  useEffect(() => {
    if (controlledSnapshots !== undefined) {
      const choices = getWorkflowChoices(controlledSnapshots)
      if (!hasWorkflowChoice(choices, workflowKey)) {
        setWorkflowKey(getInitialWorkflowKey(choices))
      }
      return
    }
    void loadSnapshots()
  }, [controlledSnapshots])

  const workflowChoices = getWorkflowChoices(snapshots)
  const activeKey = workflowKey || getInitialWorkflowKey(workflowChoices)
  const workflowSnapshots = getWorkflowSnapshots(snapshots, activeKey)

  function handleWorkflowChange(event: ChangeEvent<HTMLSelectElement>) {
    setWorkflowKey(event.currentTarget.value)
  }

  function handleRestore(snapshot: WorkflowSnapshot) {
    if (onRestoreSnapshot) {
      onRestoreSnapshot(snapshot)
    } else if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(JSON.stringify(snapshot.model, null, 2))
    }
    setRestoredId(snapshot.id)
    window.setTimeout(() => {
      setRestoredId((current) => (current === snapshot.id ? null : current))
    }, 1500)
  }

  return (
    <section aria-labelledby="local-history-heading" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2
          id="local-history-heading"
          className="text-[14px] font-medium leading-5 text-popup-text">
          Local history
        </h2>
        <button
          type="button"
          aria-label="Refresh local history"
          title="Refresh local history"
          disabled={loading}
          onClick={() => void loadSnapshots()}
          className="inline-flex size-7 items-center justify-center rounded-lg border-0 bg-transparent text-popup-secondary transition-colors duration-120 motion-reduce:transition-none hover:bg-popup-hover hover:text-popup-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg disabled:pointer-events-none disabled:opacity-50">
          <RefreshCw
            aria-hidden="true"
            className={`size-4 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`}
            strokeWidth={1.5}
          />
        </button>
      </div>

      {loading && snapshots.length === 0 && (
        <p className="text-[12px] text-popup-muted">Loading snapshots…</p>
      )}

      {!loading && error && (
        <p className="text-[12px] text-error">{error}</p>
      )}

      {!loading && !error && snapshots.length === 0 && (
        <div className="flex items-center gap-2.5 rounded-lg bg-popup-surface px-3 py-2.5">
          <History
            aria-hidden="true"
            className="size-4 shrink-0 text-popup-muted"
            strokeWidth={1.5}
          />
          <p className="text-[12px] leading-4 text-popup-secondary">
            No snapshots yet. Open a workflow to save a version.
          </p>
        </div>
      )}

      {!error && snapshots.length > 0 && (
        <div className="space-y-2">
          {workflowChoices.length > 1 && (
            <select
              aria-label="Select workflow history"
              value={activeKey}
              onChange={handleWorkflowChange}
              className="h-8 w-full rounded-lg border-0 bg-popup-surface px-2.5 text-[12px] text-popup-text transition-colors duration-120 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg">
              {workflowChoices.map((choice: WorkflowChoice) => (
                <option key={choice.key} value={choice.key}>
                  {choice.name} ({choice.count})
                </option>
              ))}
            </select>
          )}

          <ul className="divide-y divide-popup-divider">
            {workflowSnapshots.slice(0, 4).map((snapshot) => (
              <li
                key={snapshot.id}
                className="group flex items-center justify-between gap-2 rounded-lg px-2 py-2 transition-colors duration-120 motion-reduce:transition-none hover:bg-popup-hover">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium leading-4 text-popup-text">
                    {snapshot.name}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-4 text-popup-muted">
                    <span>{formatRelativeTime(snapshot.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-popup-secondary">
                      {snapshot.contentHash.slice(0, 7)}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleRestore(snapshot)}
                  aria-label={`Restore ${snapshot.name} (${snapshot.contentHash.slice(0, 7)})`}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border-0 bg-transparent px-2 text-[12px] font-medium text-popup-accent opacity-0 transition-all duration-120 motion-reduce:transition-none hover:bg-popup-surface focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg group-hover:opacity-100 group-focus-within:opacity-100">
                  <RotateCcw aria-hidden="true" className="size-3.5" strokeWidth={1.5} />
                  <span>{restoredId === snapshot.id ? "Copied" : "Restore"}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
