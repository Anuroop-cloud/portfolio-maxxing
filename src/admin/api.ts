/** Same-origin JSON client. The session lives in an HttpOnly cookie, so no token ever touches JS. */
export class ApiError extends Error {
  status: number;
  details: string[];
  constructor(status: number, message: string, details: string[] = []) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function describe(body: unknown, status: number): { message: string; details: string[] } {
  const detail = (body as { detail?: unknown })?.detail;
  if (typeof detail === "string") return { message: detail, details: [] };
  if (Array.isArray(detail)) { // pydantic validation errors
    const details = detail.map((d: { loc?: (string | number)[]; msg?: string }) =>
      `${(d.loc ?? []).filter((x) => x !== "body").join(" › ")}: ${d.msg ?? "invalid"}`);
    return { message: "Some fields are invalid.", details };
  }
  if (detail && typeof detail === "object") {
    const d = detail as { message?: string; errors?: string[] };
    return { message: d.message ?? "Request failed.", details: d.errors ?? [] };
  }
  return { message: status === 0 ? "Network error." : `Request failed (${status}).`, details: [] };
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      credentials: "same-origin",
      ...rest,
      headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Is the API running?");
  }
  const text = await res.text();
  const body = text && res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text;
  if (!res.ok) {
    const { message, details } = describe(body, res.status);
    throw new ApiError(res.status, message, details);
  }
  return body as T;
}
