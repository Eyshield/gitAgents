import {
  hasExtensionRuntimeError,
  isExtensionContextValid
} from "@/core/extension-context"

const LOG_PREFIX = "[GitAgent][messaging]"

export type RuntimeResponseBase = {
  ok: boolean
  code?: string
  error?: string
}

export type RuntimeRequestOptions<TRes extends RuntimeResponseBase> = {
  unavailableMessage: string
  unavailableCode?: TRes["code"]
  logScope?: string
}

/**
 * Envoie un message au background script via `chrome.runtime.sendMessage`.
 * Ne rejette jamais : en cas de contexte invalide, d'erreur runtime ou d'exception,
 * journalise systématiquement `type` et `code` puis retourne `{ ok: false, code, error }`.
 */
export function sendBackgroundRequest<
  TReq extends { type: string },
  TRes extends RuntimeResponseBase
>(message: TReq, options: RuntimeRequestOptions<TRes>): Promise<TRes> {
  const scope = options.logScope ?? LOG_PREFIX
  const fail = (reason: string, runtimeError?: string): TRes => {
    const code = options.unavailableCode
    console.error(`${scope} ${reason}`, {
      type: message.type,
      code: code ?? "UNAVAILABLE",
      ...(runtimeError ? { runtimeError } : {})
    })
    return {
      ok: false,
      ...(code ? { code } : {}),
      error: options.unavailableMessage
    } as TRes
  }

  return new Promise((resolve) => {
    if (!isExtensionContextValid()) {
      resolve(fail("invalid extension context"))
      return
    }

    try {
      chrome.runtime.sendMessage(message, (response?: TRes) => {
        try {
          const runtimeError = chrome.runtime?.lastError
          if (hasExtensionRuntimeError() || !response) {
            resolve(fail("response unavailable", runtimeError?.message))
            return
          }
          if (!response.ok) {
            console.error(`${scope} request failed`, {
              type: message.type,
              code: response.code ?? "UNKNOWN",
              error: response.error
            })
          }
          resolve(response)
        } catch (error: unknown) {
          resolve(
            fail(
              "callback exception",
              error instanceof Error ? error.message : "unknown"
            )
          )
        }
      })
    } catch (error: unknown) {
      resolve(
        fail(
          "sendMessage exception",
          error instanceof Error ? error.message : "unknown"
        )
      )
    }
  })
}
