import { useEffect, useState } from "react";

export const apiUrl = process.env.NEXT_PUBLIC_PATHSTORY_API_URL ?? "";
export type Connection = { access_token: string; role: "viewer" | "analyst" | "admin"; expires_in: number; endpoint: string };
let connection: Connection | null = null;
let expiration = 0;

export function getConnection() {
  if (connection && Date.now() >= expiration) connection = null;
  return connection;
}

export function setConnection(next: Connection | null) {
  connection = next;
  expiration = next ? Date.now() + next.expires_in * 1000 : 0;
}

export async function api<T>(path: string, auth?: Connection | null, body?: unknown, signal?: AbortSignal, endpoint = auth?.endpoint ?? apiUrl): Promise<T> {
  const token = auth?.access_token;
  const response = await fetch(`${endpoint}/v1${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "omit", cache: "no-store", redirect: "error", signal,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && auth === connection) {
      setConnection(null);
    }
    throw new Error(typeof data.detail === "string" ? data.detail : `Request failed (${response.status})`);
  }
  return data as T;
}

export function useReport<T>(connection: Connection | null, path: string, local: T, body?: unknown, refresh = 0) {
  const token = connection?.access_token;
  const serialized = body === undefined ? "" : JSON.stringify(body);
  const requestKey = `${connection?.endpoint ?? ""}|${token ?? ""}|${path}|${serialized}|${refresh}`;
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    api<T>(path, connection, serialized ? JSON.parse(serialized) : undefined, controller.signal)
      .then((data) => setResult({ key: requestKey, data }))
      .catch((error: Error) => { if (!controller.signal.aborted) setResult({ key: requestKey, error: error.message }); });
    return () => controller.abort();
  }, [connection, token, path, serialized, requestKey]);

  if (!token) return { data: local, loading: false, error: undefined };
  return { data: result?.key === requestKey ? result.data : undefined, loading: result?.key !== requestKey,
    error: result?.key === requestKey ? result.error : undefined };
}
