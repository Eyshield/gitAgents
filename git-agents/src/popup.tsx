import { OpenLocalGitButton } from "@/components/versioning/OpenLocalGitButton"
import { WorkflowHistory } from "@/components/versioning/WorkflowHistory"
import { WorkflowViewModeSettings } from "@/components/WorkflowViewModeSettings"
import {
  cancelGitHubDeviceFlow,
  disconnectGitHub,
  isGitHubConnected,
  startGitHubDeviceFlow,
  waitForGitHubAuthorization
} from "@/services/githubMessaging"
import { useCallback, useEffect, useState } from "react"
import iconUrl from "url:~assets/icon.png"

import "@/styles/globals.css"

function GitHubStatusRow() {
  const [connected, setConnected] = useState<boolean | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [flowCode, setFlowCode] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    void isGitHubConnected().then((response) => {
      if (!mounted) return
      setConnected(response.ok && response.connected === true)
    })
    return () => {
      mounted = false
      void cancelGitHubDeviceFlow()
    }
  }, [])

  const handleConnect = useCallback(async () => {
    setConnecting(true)
    setError(null)
    const response = await startGitHubDeviceFlow()
    if (!response.ok || !response.userCode) {
      setError(response.error ?? "Unable to connect to GitHub.")
      setConnecting(false)
      return
    }
    setFlowCode(response.userCode)
    const authorization = await waitForGitHubAuthorization()
    setFlowCode(null)
    if (authorization.ok) {
      setConnected(true)
    } else {
      setError(authorization.error ?? "Authorization failed.")
    }
    setConnecting(false)
  }, [])

  const handleCancel = useCallback(() => {
    void cancelGitHubDeviceFlow()
    setFlowCode(null)
    setConnecting(false)
  }, [])

  const handleDisconnect = useCallback(async () => {
    setConnecting(true)
    await disconnectGitHub()
    setConnected(false)
    setConnecting(false)
  }, [])

  const statusLabel =
    connected === null ? "Checking…" : connected ? "Connected" : "Not connected"

  return (
    <div className="border-b border-popup-divider px-4 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ${
              connected ? "bg-popup-connected" : "bg-popup-muted"
            }`}
          />
          <span className="text-[13px] font-medium text-popup-text">
            GitHub
          </span>
          <span className="truncate text-[12px] text-popup-secondary">
            {statusLabel}
          </span>
        </div>

        {connected === false && !flowCode && (
          <button
            type="button"
            disabled={connecting}
            onClick={() => void handleConnect()}
            className="h-7 shrink-0 rounded-lg border-0 bg-popup-accent px-2.5 text-[12px] font-medium text-white transition-colors duration-120 motion-reduce:transition-none hover:bg-popup-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg disabled:pointer-events-none disabled:opacity-50">
            {connecting ? "Connecting…" : "Connect"}
          </button>
        )}

        {connected === true && (
          <button
            type="button"
            disabled={connecting}
            onClick={() => void handleDisconnect()}
            className="h-7 shrink-0 rounded-lg border-0 bg-transparent px-2 text-[11px] font-medium text-popup-muted transition-colors duration-120 motion-reduce:transition-none hover:bg-popup-hover hover:text-popup-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg disabled:pointer-events-none disabled:opacity-50">
            Disconnect
          </button>
        )}
      </div>

      {flowCode && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-popup-surface px-2.5 py-2">
          <p className="text-[12px] text-popup-secondary">
            Code:{" "}
            <span className="font-mono font-semibold tracking-wider text-popup-text">
              {flowCode}
            </span>
          </p>
          <button
            type="button"
            onClick={handleCancel}
            className="border-0 bg-transparent text-[11px] font-medium text-popup-muted transition-colors duration-120 motion-reduce:transition-none hover:text-popup-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg">
            Cancel
          </button>
        </div>
      )}

      {error && (
        <p className="mt-1.5 text-[11px] leading-4 text-error">{error}</p>
      )}
    </div>
  )
}

export default function Popup() {
  return (
    <div
      id="gitflow-studio-root"
      className="flex max-h-[600px] w-[390px] max-w-[100vw] flex-col overflow-hidden rounded-xl bg-popup-bg font-sans text-[13px] text-popup-text antialiased">
      <header className="relative shrink-0 border-b border-popup-divider bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.08),transparent_70%)] px-4 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={iconUrl}
              alt=""
              aria-hidden="true"
              className="size-7 shrink-0 rounded-lg bg-popup-surface object-cover"
            />
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-semibold leading-5 text-popup-text">
                GitAgent Studio
              </h1>
              <p className="truncate text-[12px] leading-4 text-popup-muted">
                Workflow tooling
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-popup-surface px-2 py-0.5 font-mono text-[11px] leading-4 text-popup-muted">
            v0.0.1
          </span>
        </div>
      </header>

      <GitHubStatusRow />

      <main className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="space-y-5">
          <WorkflowViewModeSettings />
          <div className="border-t border-popup-divider pt-5">
            <OpenLocalGitButton />
          </div>
          <div className="border-t border-popup-divider pt-5">
            <WorkflowHistory />
          </div>
        </div>
      </main>

      <footer className="flex shrink-0 items-center justify-between border-t border-popup-divider px-4 py-2.5 text-[11px] text-popup-muted">
        <span>Local-first versioning</span>
        <nav aria-label="Footer links" className="flex items-center gap-3">
          <a
            href="https://github.com/Eyshield/git-agents#readme"
            target="_blank"
            rel="noreferrer"
            className="rounded transition-colors duration-120 motion-reduce:transition-none hover:text-popup-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg">
            Docs
          </a>
          <a
            href="https://github.com/Eyshield/git-agents/issues"
            target="_blank"
            rel="noreferrer"
            className="rounded transition-colors duration-120 motion-reduce:transition-none hover:text-popup-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg">
            Feedback
          </a>
        </nav>
      </footer>
    </div>
  )
}
