// Every API call goes through request(): it adds the session token and turns { errors: [...] } into an ApiError.
export class ApiError extends Error {
  constructor(public status: number, public fields: Record<string, string>[]) {
    super(fields.map((f) => Object.values(f).join(", ")).join("; "));
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${process.env.REACT_APP_API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}`, ...init.headers },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.errors ?? [{ base: "something went wrong" }]);
  return body as T;
}
