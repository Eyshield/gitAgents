import type { N8nWorkflowResponse } from "@/services/localGitMessaging"

const LOG_PREFIX = "[GitAgent][n8n-page]"

type PageWorkflowResult = {
  ok: boolean
  status: number
  payload?: unknown
  source?: "n8n-store" | "rest"
}

/**
 * Exécutée dans le monde MAIN de l'onglet n8n : lit d'abord le store Pinia
 * de Vue (modifications non sauvegardées incluses), puis retombe sur `/rest/workflows/:id`.
 */
async function fetchWorkflowInPage(
  workflowId: string
): Promise<PageWorkflowResult> {
  const readLoadedWorkflow = (): unknown => {
    const roots = [
      document.querySelector("#app"),
      document.querySelector("#n8n-app"),
      document.querySelector("[data-v-app]")
    ].filter(Boolean) as Array<HTMLElement & { __vue_app__?: unknown }>
    const root = roots.find((candidate) => candidate.__vue_app__)
    const app = root?.__vue_app__ as
      | {
          config?: { globalProperties?: { $pinia?: unknown } }
        }
      | undefined
    const pinia = app?.config?.globalProperties?.$pinia as
      | {
          _s?: Map<
            string,
            {
              getSnapshot?: () => unknown
            }
          >
        }
      | undefined
    if (!pinia?._s) return undefined

    for (const [storeId, store] of pinia._s) {
      if (
        !storeId.includes(workflowId) ||
        typeof store.getSnapshot !== "function"
      ) {
        continue
      }
      try {
        const snapshot = store.getSnapshot()
        if (
          typeof snapshot === "object" &&
          snapshot !== null &&
          !Array.isArray(snapshot) &&
          (snapshot as { id?: unknown }).id === workflowId &&
          Array.isArray((snapshot as { nodes?: unknown }).nodes)
        ) {
          return JSON.parse(JSON.stringify(snapshot)) as unknown
        }
      } catch {
        // The n8n store can be in transition while the SPA changes routes.
      }
    }
    return undefined
  }

  const loadedWorkflow = readLoadedWorkflow()
  if (loadedWorkflow !== undefined) {
    return {
      ok: true,
      status: 200,
      payload: loadedWorkflow,
      source: "n8n-store"
    }
  }

  const response = await fetch(
    `/rest/workflows/${encodeURIComponent(workflowId)}`,
    {
      credentials: "include",
      headers: { Accept: "application/json" }
    }
  )
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    payload = undefined
  }
  return { ok: response.ok, status: response.status, payload, source: "rest" }
}

function unwrapWorkflowPayload(value: unknown): unknown {
  if (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "data" in value
  ) {
    const data = (value as { data?: unknown }).data
    if (typeof data === "object" && data !== null && !Array.isArray(data)) {
      return data
    }
  }
  return value
}

/** Lit un workflow n8n depuis l'onglet actif via `chrome.scripting.executeScript`. */
export async function readN8nWorkflowFromTab(
  tabId: number | undefined,
  workflowId: string
): Promise<N8nWorkflowResponse> {
  if (tabId === undefined) {
    return {
      ok: false,
      code: "N8N_UNREACHABLE",
      error: "n8n reads must be requested from an n8n tab."
    }
  }

  try {
    const execution = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: fetchWorkflowInPage,
      args: [workflowId]
    })
    const result = execution[0]?.result
    if (!result) {
      return {
        ok: false,
        code: "N8N_UNREACHABLE",
        error: "n8n did not return a result."
      }
    }
    if (!result.ok) {
      if (result.status === 401 || result.status === 403) {
        return {
          ok: false,
          code: "N8N_UNAUTHORIZED",
          error: "The n8n session is invalid. Reload n8n and reconnect."
        }
      }
      if (result.status === 404) {
        return {
          ok: false,
          code: "WORKFLOW_NOT_FOUND",
          error: "Workflow not found in n8n."
        }
      }
      return {
        ok: false,
        code: "N8N_UNREACHABLE",
        error: `Unable to read the n8n workflow (HTTP ${result.status}).`
      }
    }
    const workflow = unwrapWorkflowPayload(result.payload)
    if (
      typeof workflow !== "object" ||
      workflow === null ||
      Array.isArray(workflow)
    ) {
      return {
        ok: false,
        code: "INVALID_JSON",
        error: "n8n returned an invalid workflow."
      }
    }
    return { ok: true, workflow }
  } catch (error: unknown) {
    console.error(`${LOG_PREFIX} page read failed`, {
      tabId,
      error: error instanceof Error ? error.message : "unknown"
    })
    return {
      ok: false,
      code: "N8N_UNREACHABLE",
      error: "Unable to read n8n from the page."
    }
  }
}
