"use client";

import type { ApiResult } from "@/lib/client/session";

/** Yönetici API çağrısı: çerezle oturum + CSRF başlığı */
export async function adminApi<T = unknown>(url: string, json?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: json === undefined ? "GET" : "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "x-odakoda-admin": "1", ...(json !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    const body = await res.json().catch(() => null);
    if (body && typeof body.ok === "boolean") return body;
    return { ok: false, error: `Beklenmeyen yanıt (${res.status}).` };
  } catch {
    return { ok: false, error: "Sunucuya ulaşılamadı." };
  }
}

export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

export function fmtAgo(ms: number, now = Date.now()) {
  const s = Math.round((now - ms) / 1000);
  if (s < 60) return "az önce";
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`;
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`;
  return `${Math.floor(s / 86400)} gün önce`;
}
