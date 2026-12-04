"use client";

const KEY = (roomId: string) => `odakoda:room:${roomId}`;

export function getToken(roomId: string): string | null {
  try {
    return localStorage.getItem(KEY(roomId));
  } catch {
    return null;
  }
}

export function setToken(roomId: string, token: string) {
  try {
    localStorage.setItem(KEY(roomId), token);
  } catch {}
}

export function clearToken(roomId: string) {
  try {
    localStorage.removeItem(KEY(roomId));
  } catch {}
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: "rate_limited" | "maintenance" | "banned" | (string & {}); retryAfterMs?: number };

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}), ...init?.headers },
      body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    });
    const body = await res.json().catch(() => null);
    if (body && typeof body.ok === "boolean") return body;
    return { ok: false, error: `Beklenmeyen yanıt (${res.status}).` };
  } catch {
    return { ok: false, error: "Sunucuya ulaşılamadı. İnternet bağlantını kontrol et." };
  }
}

/** Link, oda kodu ya da tam URL'den oda kimliğini çıkarır. */
export function parseRoomInput(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  const m = v.match(/\/oda\/([a-z0-9]{6,16})/i) ?? v.match(/^([a-z0-9]{6,16})$/i);
  return m ? m[1].toLowerCase() : null;
}

export function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const clock = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return h > 0 ? `${h}:${clock}` : clock;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
