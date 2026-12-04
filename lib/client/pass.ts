"use client";

import { api } from "./session";
import type { PassInfo, PassPackage } from "@/lib/shared/types";

/** Bu tarayıcıda saklanan Pass kodları. Sunucu tam kodu tutmaz. */
export interface SavedPass {
  code: string;
  credits: number;
  creditsLeft: number;
  savedAt: number;
}

const KEY = "odakoda:passes";

export function loadPasses(): SavedPass[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((p) => typeof p?.code === "string") : [];
  } catch {
    return [];
  }
}

function store(list: SavedPass[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 20)));
  } catch {}
}

export function savePass(p: Omit<SavedPass, "savedAt"> & { savedAt?: number }) {
  const list = loadPasses().filter((x) => x.code !== p.code);
  store([{ ...p, savedAt: p.savedAt ?? Date.now() }, ...list]);
}

export function updatePassCredits(code: string, creditsLeft: number, credits?: number) {
  store(loadPasses().map((x) => (x.code === code ? { ...x, creditsLeft, credits: credits ?? x.credits } : x)));
}

export function forgetPass(code: string) {
  store(loadPasses().filter((x) => x.code !== code));
}

/** "oda7kq2m9xt..." gibi yazılanları ODA-XXXX-XXXX-XXXX biçimine getirir (geçersizse olduğu gibi döner). */
export function prettyCode(input: string) {
  let s = input.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (s.startsWith("ODA") && s.length === 15) s = s.slice(3);
  if (s.length !== 12) return input.trim();
  return `ODA-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

export interface PassConfig {
  testMode: boolean;
  packages: PassPackage[];
  extendMin: number;
  maxAheadMin: number;
}

export const passApi = {
  config: () => api<PassConfig>("/api/pass/config", { cache: "no-store" }),
  check: (code: string) => api<PassInfo>("/api/pass/check", { method: "POST", json: { code } }),
  testPurchase: (packageId: string) =>
    api<{ code: string; credits: number; packageId: string }>("/api/pass/test-purchase", { method: "POST", json: { packageId } }),
};

/** Saklanan kodların kalan haklarını sunucudan tazeler; iptal edilmiş ya da bilinmeyen kodlar 0 görünür. */
export async function refreshSavedPasses() {
  const list = loadPasses();
  await Promise.all(
    list.map(async (p) => {
      const r = await passApi.check(p.code);
      if (r.ok) updatePassCredits(p.code, r.data.status === "active" ? r.data.creditsLeft : 0, r.data.credits);
    }),
  );
  return loadPasses();
}

export const formatTry = (n: number) => `${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} TL`;

