import { exec, one } from "./db";
import type { PublicRoomsStatus } from "../lib/shared/types";

/**
 * Herkese açık oda oluşturmayı yönetici açıp kapatabilir.
 * Kapalıyken yeni açık oda kurulamaz; zaten açık olanlar süreleri bitene kadar listede kalır.
 * Ayar veritabanında tutulur: sunucu yeniden başlasa da sürer.
 */

const KEY = "public_rooms";
/** Uyarının başlığı sabit ("Şu anda herkese açık oda oluşturamazsın"); bu, altındaki açıklama */
export const PUBLIC_CLOSED_DEFAULT = "Özel oda kurup linkini arkadaşlarınla paylaşabilirsin.";

let state: { open: boolean; message: string; changedAt: number } = { open: true, message: "", changedAt: 0 };

export async function loadPublicSwitch() {
  const row = await one<{ v: string }>("SELECT v FROM site_settings WHERE k = ?", [KEY]);
  try {
    const v = row ? (JSON.parse(row.v) as Partial<typeof state>) : null;
    if (v) state = { open: v.open !== false, message: String(v.message ?? ""), changedAt: Number(v.changedAt ?? 0) };
  } catch {
    // bozuk kayıt: varsayılan (açık)
  }
}

export const publicRoomsOpen = () => state.open;

/** Ziyaretçiye gösterilecek durum */
export function publicRoomsStatus(): PublicRoomsStatus {
  return { open: state.open, message: state.open ? "" : state.message || PUBLIC_CLOSED_DEFAULT };
}

/** Yönetim paneli için */
export const publicSwitchAdmin = () => ({ ...state });

export async function setPublicRooms(open: boolean, message: string) {
  state = { open, message: open ? "" : message.trim().slice(0, 200), changedAt: Date.now() };
  await exec("REPLACE INTO site_settings (k, v, updated_at) VALUES (?, ?, ?)", [KEY, JSON.stringify(state), state.changedAt]);
  return { ...state };
}
