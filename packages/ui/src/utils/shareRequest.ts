/**
 * Wraps an async function so multiple concurrent callers share a single in-flight promise.
 * The promise reference auto-clears when the request completes (resolve or reject),
 * so the next call always makes a fresh request.
 *
 * @example
 * const sharedFetch = createSharedRequest(() => apiClient.post('/foo'))
 * const [a, b] = await Promise.all([sharedFetch(), sharedFetch()]) // only 1 request
 */
export function createSharedRequest<T>(fn: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | null = null

  return () => {
    if (!promise) {
      promise = fn().finally(() => {
        promise = null
      })
    }
    return promise
  }
}
