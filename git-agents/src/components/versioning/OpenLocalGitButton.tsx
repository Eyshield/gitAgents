import { isExtensionContextValid } from "@/core/extension-context"
import { Info } from "lucide-react"
import { useEffect, useState } from "react"

const LOG_PREFIX = "[GitAgent][popup]"

type ActiveWorkflow = {
  tabId: number
}

function getActiveWorkflow(tab?: chrome.tabs.Tab): ActiveWorkflow | null {
  if (!tab?.id || !tab.url) return null
  try {
    const url = new URL(tab.url)
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      return null
    }
    if (!/^\/workflow\/[^/]+/.test(url.pathname)) return null
    return { tabId: tab.id }
  } catch {
    return null
  }
}

function readActiveWorkflow(): Promise<ActiveWorkflow | null> {
  return new Promise((resolve) => {
    if (!isExtensionContextValid() || !chrome.tabs?.query) {
      resolve(null)
      return
    }
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const runtimeError = chrome.runtime.lastError
      if (runtimeError) {
        console.error(`${LOG_PREFIX} tabs.query failed`, runtimeError.message)
        resolve(null)
        return
      }
      resolve(getActiveWorkflow(tabs[0]))
    })
  })
}

/** Action section for opening the Add / Commit panel in an active local n8n tab. */
export function OpenLocalGitButton() {
  const [workflow, setWorkflow] = useState<ActiveWorkflow | null>(null)
  const [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    void readActiveWorkflow().then((activeWorkflow) => {
      setWorkflow(activeWorkflow)
      setLoading(false)
    })
  }, [])

  const openPanel = () => {
    if (!workflow) {
      console.warn(`${LOG_PREFIX} opening cancelled: no active workflow`)
      return
    }
    setOpening(true)
    setNotice(null)
    chrome.tabs.sendMessage(
      workflow.tabId,
      { type: "openN8nLocalPanel" },
      () => {
        const runtimeError = chrome.runtime.lastError
        if (runtimeError) {
          console.error(
            `${LOG_PREFIX} content script unreachable`,
            runtimeError.message
          )
          setNotice(`Failed: ${runtimeError.message}`)
        } else {
          setNotice("Local Git panel opened in the n8n tab.")
        }
        setOpening(false)
      }
    )
  }

  const isDisabled = loading || !workflow || opening

  return (
    <section aria-labelledby="local-n8n-git-heading" className="space-y-3">
      <div className="space-y-1">
        <h2
          id="local-n8n-git-heading"
          className="text-[14px] font-medium leading-5 text-popup-text">
          Local n8n Git
        </h2>
        <p className="text-[12px] leading-4 text-popup-secondary">
          Open the Add / Commit panel directly in the active n8n tab.
        </p>
      </div>

      <button
        type="button"
        disabled={isDisabled}
        onClick={openPanel}
        className="h-9 w-full rounded-lg border-0 bg-popup-accent px-3 text-[13px] font-medium text-white transition-colors duration-120 motion-reduce:transition-none hover:bg-popup-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg disabled:pointer-events-none disabled:opacity-50">
        {opening ? "Opening…" : "Open Add / Commit panel"}
      </button>

      {!loading && !workflow && (
        <p className="flex items-start gap-2 text-[12px] leading-4 text-popup-muted">
          <Info
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-popup-muted"
            strokeWidth={1.5}
          />
          <span>
            Open a workflow at{" "}
            <span className="font-mono text-popup-secondary">
              localhost:5678/workflow/&lt;id&gt;
            </span>
          </span>
        </p>
      )}

      {notice && (
        <p className="break-words text-[12px] leading-4 text-popup-secondary">
          {notice}
        </p>
      )}
    </section>
  )
}
