export interface ApiErrorBody {
  error?: {
    code?: string
    message?: string
  }
}

async function toError(response: Response): Promise<Error> {
  let message = `HTTP ${response.status}`
  try {
    const body = (await response.json()) as ApiErrorBody
    message = body.error?.message || message
  } catch {
    // Non-JSON error body: keep the status message.
  }
  return new Error(message)
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`/api${path}`, { ...init, headers })
  if (!response.ok) {
    throw await toError(response)
  }

  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}

async function upload<T>(path: string, form: FormData): Promise<T> {
  const response = await fetch(`/api${path}`, { method: 'POST', body: form })
  if (!response.ok) {
    throw await toError(response)
  }
  return (await response.json()) as T
}

export const api = {
  get: <T>(path: string, init?: RequestInit): Promise<T> => request<T>(path, init),
  put: <T>(path: string, body: unknown): Promise<T> =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown): Promise<T> =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  post: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, {
      method: 'POST',
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  del: <T>(path: string): Promise<T> => request<T>(path, { method: 'DELETE' }),
  upload,
}
