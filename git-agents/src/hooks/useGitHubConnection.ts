import type { RepoRef } from "@/integrations/github/githubRepos"
import {
  cancelGitHubDeviceFlow,
  connectGitHubWithToken,
  disconnectGitHub,
  getGitHubAuthor,
  isGitHubConnected,
  linkGitHubRemote,
  listGitHubBranches,
  listGitHubRepositories,
  startGitHubDeviceFlow,
  waitForGitHubAuthorization
} from "@/services/githubMessaging"
import { useCallback, useEffect, useReducer } from "react"

export type GitHubConnectionState = {
  connected: boolean
  connectionMethod: "device" | "pat" | null
  loading: boolean
  working: boolean
  flowCode: string | null
  flowExpiresAt: number | null
  token: string
  repositories: RepoRef[]
  selectedRepo: string
  manualOwner: string
  manualRepo: string
  branches: string[]
  branch: string
  basePath: string
  authorName: string
  authorEmail: string
  error: string | null
  notice: string | null
}

type Action =
  | {
      type: "SET_FIELD"
      field: keyof GitHubConnectionState
      value: GitHubConnectionState[keyof GitHubConnectionState]
    }
  | { type: "PATCH"; patch: Partial<GitHubConnectionState> }
  | { type: "DISCONNECTED" }

const INITIAL_STATE: GitHubConnectionState = {
  connected: false,
  connectionMethod: null,
  loading: true,
  working: false,
  flowCode: null,
  flowExpiresAt: null,
  token: "",
  repositories: [],
  selectedRepo: "",
  manualOwner: "",
  manualRepo: "",
  branches: [],
  branch: "",
  basePath: "workflows",
  authorName: "",
  authorEmail: "",
  error: null,
  notice: null
}

function reducer(
  state: GitHubConnectionState,
  action: Action
): GitHubConnectionState {
  switch (action.type) {
    case "SET_FIELD":
      return { ...state, [action.field]: action.value }
    case "PATCH":
      return { ...state, ...action.patch }
    case "DISCONNECTED":
      return {
        ...state,
        connected: false,
        connectionMethod: null,
        repositories: [],
        selectedRepo: "",
        manualOwner: "",
        manualRepo: "",
        working: false
      }
  }
}

export function useGitHubConnection(
  reconnectSignal = 0,
  onLinked?: () => void
) {
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE)

  const setField = useCallback(
    <K extends keyof GitHubConnectionState>(
      field: K,
      value: GitHubConnectionState[K]
    ) => {
      dispatch({ type: "SET_FIELD", field, value })
    },
    []
  )

  const loadRepositories = useCallback(async () => {
    const response = await listGitHubRepositories()
    if (!response.ok) {
      dispatch({
        type: "PATCH",
        patch: { error: response.error ?? "Unable to contact GitHub." }
      })
      return
    }
    const author = await getGitHubAuthor()
    dispatch({
      type: "PATCH",
      patch: {
        repositories: response.repositories ?? [],
        ...(author.ok && author.author
          ? {
              authorName: author.author.name,
              authorEmail: author.author.email
            }
          : {})
      }
    })
  }, [])

  const startDeviceFlow = useCallback(async () => {
    dispatch({
      type: "PATCH",
      patch: { working: true, error: null, notice: null }
    })
    const response = await startGitHubDeviceFlow()
    if (!response.ok || !response.userCode || !response.expiresAt) {
      dispatch({
        type: "PATCH",
        patch: {
          error: response.error ?? "Unable to contact GitHub.",
          working: false
        }
      })
      return
    }
    dispatch({
      type: "PATCH",
      patch: {
        connectionMethod: "device",
        flowCode: response.userCode,
        flowExpiresAt: response.expiresAt
      }
    })
    const authorization = await waitForGitHubAuthorization()
    if (authorization.ok) {
      dispatch({
        type: "PATCH",
        patch: { flowCode: null, flowExpiresAt: null, connected: true }
      })
      await loadRepositories()
    } else {
      dispatch({
        type: "PATCH",
        patch: {
          error: authorization.error ?? "Unable to contact GitHub."
        }
      })
    }
    dispatch({ type: "PATCH", patch: { working: false } })
  }, [loadRepositories])

  const connectWithToken = useCallback(async () => {
    dispatch({ type: "PATCH", patch: { working: true, error: null } })
    const response = await connectGitHubWithToken(state.token.trim())
    if (!response.ok) {
      dispatch({
        type: "PATCH",
        patch: {
          error: response.error ?? "Unable to contact GitHub.",
          working: false
        }
      })
      return
    }
    dispatch({
      type: "PATCH",
      patch: { token: "", connectionMethod: "pat", connected: true }
    })
    await loadRepositories()
    dispatch({ type: "PATCH", patch: { working: false } })
  }, [loadRepositories, state.token])

  const chooseRepository = useCallback(
    async (fullName: string) => {
      const repository = state.repositories.find(
        (item) => item.fullName === fullName
      )
      if (!repository) {
        setField("selectedRepo", fullName)
        return
      }
      dispatch({
        type: "PATCH",
        patch: { selectedRepo: fullName, branch: repository.defaultBranch }
      })
      const response = await listGitHubBranches(
        repository.owner,
        repository.name
      )
      if (response.ok) {
        setField("branches", response.branches ?? [])
      } else {
        setField("error", response.error ?? "Unable to contact GitHub.")
      }
    },
    [setField, state.repositories]
  )

  const link = useCallback(async () => {
    const repository = state.repositories.find(
      (item) => item.fullName === state.selectedRepo
    )
    const owner = repository?.owner ?? state.manualOwner.trim()
    const repo = repository?.name ?? state.manualRepo.trim()
    if (!owner || !repo || !state.branch.trim()) return

    dispatch({ type: "PATCH", patch: { working: true, error: null } })
    const response = await linkGitHubRemote({
      owner,
      repo,
      branch: state.branch.trim(),
      basePath: state.basePath,
      authorName: state.authorName,
      authorEmail: state.authorEmail
    })
    if (!response.ok) {
      dispatch({
        type: "PATCH",
        patch: {
          error: response.error ?? "Unable to contact GitHub.",
          working: false
        }
      })
      return
    }
    dispatch({
      type: "PATCH",
      patch: {
        notice: `Remote origin linked to ${owner}/${repo} on ${state.branch.trim()}.`,
        working: false
      }
    })
    onLinked?.()
  }, [
    onLinked,
    state.authorEmail,
    state.authorName,
    state.basePath,
    state.branch,
    state.manualOwner,
    state.manualRepo,
    state.repositories,
    state.selectedRepo
  ])

  const refreshRepositories = useCallback(() => {
    setField("error", null)
    void loadRepositories()
  }, [loadRepositories, setField])

  const cancelFlow = useCallback(() => {
    void cancelGitHubDeviceFlow()
    dispatch({
      type: "PATCH",
      patch: { flowCode: null, flowExpiresAt: null, working: false }
    })
  }, [])

  const disconnect = useCallback(async () => {
    setField("working", true)
    await disconnectGitHub()
    dispatch({ type: "DISCONNECTED" })
  }, [setField])

  useEffect(() => {
    void (async () => {
      const response = await isGitHubConnected()
      const isConnected = response.ok && response.connected === true
      setField("connected", isConnected)
      if (isConnected) await loadRepositories()
      setField("loading", false)
    })()
  }, [loadRepositories, setField])

  useEffect(() => {
    if (reconnectSignal > 0) void startDeviceFlow()
  }, [reconnectSignal, startDeviceFlow])

  useEffect(
    () => () => {
      void cancelGitHubDeviceFlow()
    },
    []
  )

  return {
    state,
    setField,
    startDeviceFlow,
    connectWithToken,
    chooseRepository,
    link,
    refreshRepositories,
    cancelFlow,
    disconnect
  }
}
