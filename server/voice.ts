import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import { config } from "./config";
import type { VoiceState } from "../lib/shared/types";

/**
 * Sesli kanallar LiveKit (SFU) üzerinden çalışır. Her Odakoda sesli kanalı,
 * LiveKit'te "<odaId>_<kanalId>" adlı ayrı bir medya odasıdır.
 * Kimin hangi kanalda olduğu (arayüzde göstermek için) burada bellekte tutulur.
 */

export const lkRoomName = (roomId: string, channelId: string) => `${roomId}_${channelId}`;

const httpUrl = config.livekit.url.replace(/^ws(s?):\/\//, "http$1://");
const svc = new RoomServiceClient(httpUrl, config.livekit.apiKey, config.livekit.apiSecret);

/** Kısa ömürlü katılım anahtarı. Bağlantı kurulduktan sonra LiveKit kendisi yeniler. */
export async function createVoiceToken(roomId: string, channelId: string, memberId: string, nickname: string) {
  const at = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
    identity: memberId,
    name: nickname,
    ttl: "2m",
  });
  at.addGrant({
    room: lkRoomName(roomId, channelId),
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    // Metin içeriği yalnızca kayıt altındaki metin kanallarından akar
    canPublishData: false,
    canUpdateOwnMetadata: false,
  });
  return at.toJwt();
}

// ---------- Kim hangi kanalda ----------

type Entry = VoiceState & { socketId: string };
const states = new Map<string, Map<string, Entry>>();

export const voice = {
  list(roomId: string): VoiceState[] {
    return [...(states.get(roomId)?.values() ?? [])].map(({ socketId: _s, ...v }) => v);
  },

  get(roomId: string, memberId: string) {
    return states.get(roomId)?.get(memberId);
  },

  set(roomId: string, socketId: string, v: VoiceState) {
    let m = states.get(roomId);
    if (!m) states.set(roomId, (m = new Map()));
    const prev = m.get(v.memberId);
    m.set(v.memberId, { ...v, socketId });
    return prev;
  },

  /** socketId verilirse yalnızca o soketin kaydı silinir (başka sekmeden açılmış sesi bozmaz). */
  clear(roomId: string, memberId: string, socketId?: string) {
    const m = states.get(roomId);
    const cur = m?.get(memberId);
    if (!m || !cur || (socketId && cur.socketId !== socketId)) return undefined;
    m.delete(memberId);
    if (m.size === 0) states.delete(roomId);
    return cur;
  },

  clearChannel(roomId: string, channelId: string) {
    const m = states.get(roomId);
    if (!m) return;
    for (const [id, v] of m) if (v.channelId === channelId) m.delete(id);
  },

  dropRoom(roomId: string) {
    states.delete(roomId);
  },
};

// ---------- LiveKit yönetim çağrıları (sunucu çalışmıyorsa sessizce geçer) ----------

const quiet = async <T>(p: Promise<T>) => {
  try {
    return await p;
  } catch {
    return undefined;
  }
};

export async function removeFromVoice(roomId: string, channelId: string, memberId: string) {
  await quiet(svc.removeParticipant(lkRoomName(roomId, channelId), memberId));
}

/** Moderatör: üyenin mikrofonunu kapatır (üye isterse tekrar açabilir). */
export async function muteMicrophone(roomId: string, channelId: string, memberId: string) {
  const p = await quiet(svc.getParticipant(lkRoomName(roomId, channelId), memberId));
  const mic = p?.tracks.find((t) => t.source === TrackSource.MICROPHONE);
  if (!mic) return false;
  await quiet(svc.mutePublishedTrack(lkRoomName(roomId, channelId), memberId, mic.sid, true));
  return true;
}

/** Sınır aşıldığında: üyenin ekran paylaşımını (görüntü ve ekran sesi) sunucu tarafında durdurur. */
export async function stopScreenShare(roomId: string, channelId: string, memberId: string) {
  const name = lkRoomName(roomId, channelId);
  const p = await quiet(svc.getParticipant(name, memberId));
  const tracks = p?.tracks.filter((t) => t.source === TrackSource.SCREEN_SHARE || t.source === TrackSource.SCREEN_SHARE_AUDIO) ?? [];
  await Promise.all(tracks.map((t) => quiet(svc.mutePublishedTrack(name, memberId, t.sid, true))));
}

/** Odada (tüm sesli kanallarda) şu an ekran paylaşan kişiler */
export function screenSharers(roomId: string) {
  return new Set(voice.list(roomId).filter((v) => v.screen).map((v) => v.memberId));
}

export async function deleteVoiceChannel(roomId: string, channelId: string) {
  await quiet(svc.deleteRoom(lkRoomName(roomId, channelId)));
}

/** Oda silinirken ona ait tüm medya odalarını kapatır. */
export async function deleteAllVoice(roomId: string) {
  const list = await quiet(svc.listRooms());
  await Promise.all((list ?? []).filter((r) => r.name.startsWith(`${roomId}_`)).map((r) => quiet(svc.deleteRoom(r.name))));
  voice.dropRoom(roomId);
}
