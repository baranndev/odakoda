/**
 * Oluşturduğum paylaşım linkleri: silme anahtarı yalnızca bu tarayıcıda durur.
 * (Oda kapandıktan sonra da linki silebilmek için; sunucuda yalnızca özeti var.)
 */
const KEY = "odakoda:shares";

export interface MyShare {
  id: string;
  key: string;
  roomId: string;
  roomName: string;
  expiresAt: number;
  createdAt: number;
}

export function readMyShares(): MyShare[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as MyShare[];
    const now = Date.now();
    return Array.isArray(list) ? list.filter((s) => s && s.expiresAt > now) : [];
  } catch {
    return [];
  }
}

function write(list: MyShare[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-50)));
  } catch {
    // gizli sekme ya da kapalı depolama: link yine çalışır, yalnızca buradan silinemez
  }
}

export function rememberShare(s: MyShare) {
  write([...readMyShares().filter((x) => x.id !== s.id), s]);
}

export function forgetShare(id: string) {
  write(readMyShares().filter((x) => x.id !== id));
}

export const myShareKey = (id: string) => readMyShares().find((s) => s.id === id)?.key ?? null;
