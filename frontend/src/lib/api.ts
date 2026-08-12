export type Role = "participant" | "admin";

export type Session = {
  id: string;
  identity: string;
  display_name: string;
  role: Role;
  created_at: string;
};

export type Stream = {
  id: string;
  status: string;
  started_at: string;
  ended_at: string | null;
  last_seq: number;
  metrics: Record<string, unknown>;
  display_name: string;
  identity: string;
  role: string;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || res.statusText);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ ok: boolean }>("/api/health/"),
  createSession: (body: { role: Role; display_name?: string; identity?: string }) =>
    request<Session>("/api/session/", { method: "POST", body: JSON.stringify(body) }),
  createStream: (identity: string) =>
    request<{ stream: Stream; gateway_token: string; media_path: string }>("/api/streams/", {
      method: "POST",
      body: JSON.stringify({ identity }),
    }),
  stopStream: (streamId: string) =>
    request<Stream>(`/api/streams/${streamId}/stop/`, { method: "POST", body: "{}" }),
  listStreams: (status = "live") =>
    request<Stream[]>(`/api/streams/list/?status=${encodeURIComponent(status)}`),
  adminSubscribeToken: (identity: string) =>
    request<{ gateway_token: string; media_path: string }>("/api/admin/subscribe-token/", {
      method: "POST",
      body: JSON.stringify({ identity }),
    }),
};

export function mediaWsUrl(token: string): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/media?token=${encodeURIComponent(token)}`;
}
