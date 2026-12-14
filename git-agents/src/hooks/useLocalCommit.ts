import type { Commit, StatusEntry } from "@/models/localGit"
import { createChangeDetector } from "@/services/changeDetector"
import {
  addLocalGit,
  commitLocalGit,
  listLocalGitCommits,
  readN8nWorkflow,
  refreshLocalGitStatus
} from "@/services/localGitMessaging"
import { useCallback, useEffect, useState } from "react"

function commitsForWorkflow(commits: Commit[], workflowId: string): Commit[] {
  const chronological = [...commits].reverse()
  let previousHash: string | undefined
  const relevant: Commit[] = []

  for (const commit of chronological) {
    const entry = commit.entries.find((item) => item.workflowId === workflowId)
    if (entry && entry.blobHash !== previousHash) relevant.push(commit)
    previousHash = entry?.blobHash
  }

  return relevant.reverse()
}

export function useLocalCommit(workflowId: string) {
  const [status, setStatus] = useState<StatusEntry | null>(null)
  const [commits, setCommits] = useState<Commit[]>([])
  const [message, setMessage] = useState("")
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const readCurrentWorkflow = useCallback(async (): Promise<unknown> => {
    const response = await readN8nWorkflow(workflowId)
    if (!response.ok || response.workflow === undefined) {
      throw new Error(response.error ?? "Unable to read the workflow from n8n.")
    }
    return response.workflow
  }, [workflowId])

  const loadCommits = useCallback(async () => {
    const response = await listLocalGitCommits(100)
    if (response.ok) {
      setCommits(commitsForWorkflow(response.commits ?? [], workflowId))
    }
  }, [workflowId])

  const refresh = useCallback(async () => {
    setError(null)
    try {
      const workflow = await readCurrentWorkflow()
      const response = await refreshLocalGitStatus(workflowId, workflow)
      if (response.ok && response.status) {
        setStatus(response.status)
      } else {
        setError(response.error ?? "Unable to complete the local operation.")
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Unable to read from n8n."
      )
    } finally {
      setLoading(false)
    }
  }, [readCurrentWorkflow, workflowId])

  useEffect(() => {
    setLoading(true)
    void refresh()
    void loadCommits()

    const detector = createChangeDetector({
      refreshStatus: async () => {
        const workflow = await readCurrentWorkflow()
        const response = await refreshLocalGitStatus(workflowId, workflow)
        if (!response.ok || !response.status) {
          throw new Error(
            response.error ?? "Unable to complete the local operation."
          )
        }
        return response.status
      },
      onStatus: setStatus,
      onError: (detectorError) => {
        setError(
          detectorError instanceof Error
            ? detectorError.message
            : "Unable to check the n8n workflow."
        )
      }
    })
    detector.start()
    return () => detector.stop()
  }, [loadCommits, readCurrentWorkflow, refresh, workflowId])

  const handleAdd = useCallback(async () => {
    setWorking(true)
    setError(null)
    setNotice(null)
    try {
      const workflow = await readCurrentWorkflow()
      const response = await addLocalGit(workflowId, workflow)
      if (!response.ok) {
        setError(response.error ?? "Unable to complete the local operation.")
        return
      }
      setNotice("Change added to the local index.")
      await refresh()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to add change.")
    } finally {
      setWorking(false)
    }
  }, [readCurrentWorkflow, refresh, workflowId])

  const handleCommit = useCallback(async (): Promise<boolean> => {
    setWorking(true)
    setError(null)
    setNotice(null)
    try {
      const response = await commitLocalGit(message)
      if (!response.ok) {
        setError(response.error ?? "Unable to complete the local operation.")
        return false
      }
      setMessage("")
      const shortId = (response.commit?.id ?? "").slice(0, 7)
      setNotice(`Commit ${shortId} created.`)
      await Promise.all([refresh(), loadCommits()])
      return true
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to create commit.")
      return false
    } finally {
      setWorking(false)
    }
  }, [loadCommits, message, refresh])

  return {
    status,
    commits,
    message,
    setMessage,
    loading,
    working,
    error,
    notice,
    refresh,
    loadCommits,
    handleAdd,
    handleCommit
  }
}
