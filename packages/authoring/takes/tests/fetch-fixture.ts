/** A request seen by a scripted network function. */
export type SeenRequest = { url: string; init: RequestInit; headers: Headers }

/**
 * Builds a network function that answers each request with the next scripted response and records
 * what it was asked, so a test checks the provider through its real request path.
 */
export function scriptedFetch(...responses: Array<Response | Error>): { fetch: typeof fetch; seen: SeenRequest[] } {
  const seen: SeenRequest[] = []
  const queue = [...responses]
  const scripted: typeof fetch = async (input, init = {}) => {
    seen.push({ url: String(input), init, headers: new Headers(init.headers) })
    const next = queue.shift()
    if (next === undefined) throw new Error('scriptedFetch: no response left')
    if (next instanceof Error) throw next
    return next
  }
  return { fetch: scripted, seen }
}

/** A JSON response. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}
