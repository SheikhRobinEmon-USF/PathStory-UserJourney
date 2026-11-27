import { afterEach, expect, it, vi } from "vitest";
import { api, getConnection, setConnection, subscribeConnection, type Connection } from "../../apps/web/src/api";

const session: Connection = { access_token: "test-session", endpoint: "https://collector.example", expires_in: 60, role: "admin" };

afterEach(() => {
  setConnection(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("notifies the dashboard immediately when its collector rejects a session", async () => {
  const listener = vi.fn();
  const unsubscribe = subscribeConnection(listener);
  try {
    setConnection(session);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ detail: "Expired" }, { status: 401 })));
    await expect(api("/projects", session)).rejects.toThrow("Expired");
    expect(getConnection()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  } finally {
    unsubscribe();
  }
});

it("expires the connection and cancels timers from previous sessions", () => {
  vi.useFakeTimers();
  setConnection({ ...session, expires_in: 2 });
  vi.advanceTimersByTime(1000);
  setConnection(session);
  const listener = vi.fn();
  const unsubscribe = subscribeConnection(listener);
  try {
    vi.advanceTimersByTime(2000);
    expect(getConnection()).toBe(session);
    expect(listener).not.toHaveBeenCalled();
    vi.advanceTimersByTime(58000);
    expect(getConnection()).toBeNull();
    expect(listener).toHaveBeenCalledOnce();
  } finally {
    unsubscribe();
  }
});

it("keeps a replacement session when an old request fails and reports non-JSON errors", async () => {
  const replacement = { ...session, access_token: "replacement" };
  setConnection(replacement);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("Unauthorized", { status: 401 })));
  await expect(api("/projects", session)).rejects.toThrow("Request failed (401)");
  expect(getConnection()).toBe(replacement);
});
