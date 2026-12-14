import type { WorkflowSnapshot } from "@/core/versioning/types"

export type WorkflowChoice = {
  key: string
  name: string
  count: number
}

/** Formats a snapshot timestamp consistently in history views. */
export function formatSnapshotDate(timestamp: number): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "short",
    timeStyle: "short"
  }).format(timestamp)
}

/** Adds the repository and path so similarly named workflows stay distinct. */
export function formatWorkflowName(snapshot: WorkflowSnapshot): string {
  if (!snapshot.remote) return snapshot.name
  return `${snapshot.name} — ${snapshot.remote.owner}/${snapshot.remote.repository}/${snapshot.remote.path}`
}

/** Groups saved versions by their stable workflow key. */
export function getWorkflowChoices(
  snapshots: WorkflowSnapshot[]
): WorkflowChoice[] {
  const choices = new Map<string, WorkflowChoice>()
  for (const snapshot of snapshots) {
    const existingChoice = choices.get(snapshot.workflowKey)
    if (existingChoice) {
      existingChoice.count += 1
      continue
    }
    choices.set(snapshot.workflowKey, {
      key: snapshot.workflowKey,
      name: formatWorkflowName(snapshot),
      count: 1
    })
  }
  return Array.from(choices.values())
}

/** Returns only snapshots belonging to the selected workflow. */
export function getWorkflowSnapshots(
  snapshots: WorkflowSnapshot[],
  workflowKey: string
): WorkflowSnapshot[] {
  return snapshots.filter((snapshot) => snapshot.workflowKey === workflowKey)
}

/** Checks whether a workflow key still exists after a history refresh. */
export function hasWorkflowChoice(
  choices: WorkflowChoice[],
  workflowKey: string
): boolean {
  return choices.some((choice) => choice.key === workflowKey)
}

/** Returns the first available workflow key. */
export function getInitialWorkflowKey(choices: WorkflowChoice[]): string {
  return choices[0]?.key ?? ""
}
