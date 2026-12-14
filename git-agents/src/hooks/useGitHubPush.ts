import type {
  PullErrorCode,
  PushConfirmation,
  PushErrorCode
} from "@/models/localGit"
import {
  getGitHubPushStatus,
  pullFromGitHub,
  pushToGitHub
} from "@/services/githubMessaging"
import { readN8nWorkflow } from "@/services/localGitMessaging"
import { useCallback, useEffect, useState } from "react"

type PushStatus = Awaited<
  ReturnType<typeof getGitHubPushStatus>
>["pushStatus"]

export function useGitHubPush(
  refreshKey: number,
  workflowId?: string,
  onPulled?: () => void
) {
  const [status, setStatus] = useState<PushStatus>(undefined)
  const [confirmation, setConfirmation] = useState<PushConfirmation | null>(
    null
  )
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState<
    PushErrorCode | PullErrorCode | null
  >(null)
  const [conflicts, setConflicts] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const response = await getGitHubPushStatus()
    if (response.ok) {
      setStatus(response.pushStatus)
      setErrorCode(null)
    } else {
      setError(response.error ?? "Unable to read push status.")
      setErrorCode(response.code ?? null)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh, refreshKey])

  const push = useCallback(
    async (options?: {
      confirmedDefaultBranch?: boolean
      confirmedOverwrite?: boolean
    }) => {
      setWorking(true)
      setError(null)
      setErrorCode(null)
      setConflicts([])
      setNotice(null)
      try {
        const response = await pushToGitHub(options)
        if (!response.ok) {
          if (
            response.code === "CONFIRMATION_REQUIRED" &&
            response.confirmation
          ) {
            setConfirmation(response.confirmation)
          } else {
            setError(response.error ?? "Push failed.")
            setErrorCode(response.code ?? null)
          }
          return
        }
        const result = response.pushResult
        setConfirmation(null)
        setNotice(
          result
            ? `${result.pushedCommits} commit(s) pushed.`
            : "Push complete."
        )
        await refresh()
      } finally {
        setWorking(false)
      }
    },
    [refresh]
  )

  const confirm = useCallback(() => {
    if (confirmation === "defaultBranch") {
      void push({ confirmedDefaultBranch: true })
    } else if (confirmation === "overwrite") {
      void push({ confirmedDefaultBranch: true, confirmedOverwrite: true })
    }
  }, [confirmation, push])

  const pull = useCallback(async () => {
    setWorking(true)
    setError(null)
    setErrorCode(null)
    setConflicts([])
    setNotice(null)
    try {
      let response
      if (workflowId) {
        const workflowResponse = await readN8nWorkflow(workflowId)
        if (!workflowResponse.ok) {
          throw new Error(
            workflowResponse.error ?? "Unable to read the current workflow."
          )
        }
        response = await pullFromGitHub({
          workflowId,
          workflow: workflowResponse.workflow
        })
      } else {
        response = await pullFromGitHub()
      }

      if (!response.ok) {
        setErrorCode(response.code ?? null)
        if (response.code === "MERGE_CONFLICT") {
          setConflicts(response.conflicts ?? [])
          setError(
            "Pull stopped because of merge conflicts. Resolve them, then commit the merge."
          )
        } else if (response.code === "LOCAL_CHANGES") {
          setError(
            response.error ??
              "Pull could not be completed. Commit or stash your local changes before pulling."
          )
        } else {
          setError(response.error ?? "Pull failed.")
        }
        return
      }

      const result = response.pullResult
      if (result?.status === "up-to-date") {
        setNotice("Already up to date.")
      } else if (result?.status === "merged") {
        setNotice(
          `Pull completed successfully. Remote changes were merged into the current branch${result.updatedFiles ? ` (${result.updatedFiles} file(s) updated)` : ""}.`
        )
      } else {
        setNotice(
          `Pull completed successfully.${result?.updatedFiles ? ` ${result.updatedFiles} file(s) updated.` : ""}`
        )
      }
      await refresh()
      onPulled?.()
    } catch (pullError: unknown) {
      setError(pullError instanceof Error ? pullError.message : "Pull failed.")
    } finally {
      setWorking(false)
    }
  }, [onPulled, refresh, workflowId])

  return {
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
  }
}
