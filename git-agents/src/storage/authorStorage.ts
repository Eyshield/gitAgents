/** Sauvegarde l'auteur GitHub dans `chrome.storage.local`. */
export async function saveAuthor(author: {
  name: string
  email: string
}): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    chrome.storage.local.set({ github_author: author }, () => {
      const error = chrome.runtime.lastError
      if (error) reject(new Error(error.message))
      else resolve()
    })
  })
}
