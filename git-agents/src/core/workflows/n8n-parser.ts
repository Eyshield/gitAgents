import type {
  InternalWorkflowModel,
  WorkflowConnection,
  WorkflowNode
} from "@/core/workflows/types"

type JsonRecord = Record<string, unknown>

/** Checks that parser input is a plain object with named workflow properties. */
function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Uses a readable fallback when n8n leaves a text field empty or missing. */
function getString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback
}

/** Converts one raw n8n node and keeps its remaining settings for comparison. */
function parseNode(value: unknown, index: number): WorkflowNode {
  if (!isRecord(value)) throw new Error(`Node ${index + 1} is invalid.`)
  const name = getString(value.name, `Nœud ${index + 1}`)
  const position = Array.isArray(value.position) ? value.position : undefined
  const x = position?.[0]
  const y = position?.[1]
  const metadata: Record<string, unknown> = { ...value }
  delete metadata.id
  delete metadata.name
  delete metadata.type
  delete metadata.position
  metadata.parameters = isRecord(value.parameters) ? value.parameters : {}
  metadata.disabled = value.disabled === true

  return {
    // Older exports may omit IDs, so use the node's source order as fallback.
    id: getString(value.id, `node-${index + 1}`),
    name,
    type: getString(value.type, "n8n-nodes-base.unknown"),
    platformType: getString(value.type, "unknown"),
    position:
      typeof x === "number" && typeof y === "number" ? { x, y } : undefined,
    // Keep node-specific fields so future n8n properties remain comparable.
    metadata
  }
}

/** Flattens n8n output groups into stable, individually comparable edges. */
function parseConnections(
  value: unknown,
  nodeIdByName: Map<string, string>
): WorkflowConnection[] {
  if (!isRecord(value)) return []
  const connections: WorkflowConnection[] = []
  for (const [sourceName, outputGroups] of Object.entries(value)) {
    const source = nodeIdByName.get(sourceName)
    if (!source || !isRecord(outputGroups)) continue
    for (const [outputName, branches] of Object.entries(outputGroups)) {
      if (!Array.isArray(branches)) continue
      for (const [branchIndex, branch] of branches.entries()) {
        if (!Array.isArray(branch)) continue
        for (const [connectionIndex, connection] of branch.entries()) {
          if (!isRecord(connection) || typeof connection.node !== "string")
            continue
          const target = nodeIdByName.get(connection.node)
          if (!target) continue
          const inputIndex =
            typeof connection.index === "number" ? connection.index : undefined
          connections.push({
            id: `connection:${encodeURIComponent(
              JSON.stringify([
                source,
                outputName,
                branchIndex,
                target,
                inputIndex ?? null,
                connectionIndex
              ])
            )}`,
            source,
            target,
            label: outputName === "main" ? undefined : outputName,
            outputType: outputName,
            outputIndex: branchIndex,
            inputIndex,
            destinationOrder: connectionIndex
          })
        }
      }
    }
  }
  return connections
}

/** Validates and converts an n8n export into the shared workflow model. */
export function parseN8nWorkflow(value: unknown): InternalWorkflowModel {
  if (
    !isRecord(value) ||
    !Array.isArray(value.nodes) ||
    (value.connections !== undefined && !isRecord(value.connections))
  ) {
    throw new Error("The file does not match the structure of an n8n workflow.")
  }
  const nodes: WorkflowNode[] = []
  for (const [index, nodeValue] of value.nodes.entries()) {
    nodes.push(parseNode(nodeValue, index))
  }
  const nodeIdByName = new Map<string, string>()
  for (const node of nodes) {
    nodeIdByName.set(node.name, node.id)
    nodeIdByName.set(node.id, node.id)
  }
  return {
    source: "n8n",
    nodes,
    connections: parseConnections(value.connections ?? {}, nodeIdByName),
    meta: { name: getString(value.name, "Workflow n8n"), originalRaw: value }
  }
}
