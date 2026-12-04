"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioPresets,
  DisconnectReason,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
  type Participant,
  type RemoteTrack,
  type VideoTrack,
} from "livekit-client";
import type { Ack, VoiceJoinInfo } from "@/lib/shared/types";

type AckRes<T> = Parameters<Ack<T>>[0];
type Call = <T = unknown>(event: string, payload?: unknown) => Promise<AckRes<T>>;

/** Ekran paylaşımı modu: netlik (yazı, kod, slayt) ya da akıcılık (video, animasyon). */
export type ShareMode = "detail" | "motion";
export type VoiceStatus = "idle" | "connecting" | "connected" | "reconnecting";
export type DeviceKind = "audioinput" | "videoinput" | "audiooutput";

export interface VoicePeer {
  id: string;
  name: string;
  isLocal: boolean;
  speaking: boolean;
  micOn: boolean;
  camera?: VideoTrack;
  screen?: VideoTrack;
  /** Ekran paylaşımıyla birlikte ses de gönderiyor mu */
  screenAudio: boolean;
}

const DEVICE_KEY = "odakoda:devices";
const VOLUME_KEY = "odakoda:volumes";

function readJson<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* gizli sekme vb. */
  }
}

const isPermissionError = (e: unknown) => e instanceof Error && (e.name === "NotAllowedError" || e.name === "SecurityError");

/**
 * Sesli kanal bağlantısı. Bağlantı oda seviyesinde yaşar: metin kanallarına geçince ses kopmaz.
 */
export function useVoice({
  call,
  socketConnected,
  subscribe,
  toast,
}: {
  call: Call;
  socketConnected: boolean;
  subscribe: (event: string, fn: (...args: any[]) => void) => () => void;
  toast: (text: string, tone?: "error" | "ok") => void;
}) {
  const roomRef = useRef<Room | null>(null);
  const audioBox = useRef<HTMLDivElement | null>(null);
  const joinSeq = useRef(0);

  const [channelId, setChannelId] = useState<string | null>(null);
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [deafened, setDeafened] = useState(false);
  const [canPlayAudio, setCanPlayAudio] = useState(true);
  const [busy, setBusy] = useState<null | "mic" | "camera" | "screen">(null);
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  /** "<üyeId>:mic" / "<üyeId>:screen" → 0..2 */
  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const micBeforeDeafen = useRef(true);

  useEffect(() => setVolumes(readJson(VOLUME_KEY, {})), []);

  // Uzak ses parçaları gizli bir kapsayıcıdaki <audio> elemanlarına bağlanır
  useEffect(() => {
    const box = document.createElement("div");
    box.hidden = true;
    document.body.appendChild(box);
    audioBox.current = box;
    return () => box.remove();
  }, []);

  const teardown = useCallback(() => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      room.removeAllListeners();
      void room.disconnect();
    }
    audioBox.current?.replaceChildren();
    setChannelId(null);
    setStatus("idle");
    setCanPlayAudio(true);
    setBusy(null);
    bump();
  }, [bump]);

  const leave = useCallback(() => {
    joinSeq.current++;
    teardown();
    void call("voice:state", { channelId: null });
  }, [teardown, call]);

  const join = useCallback(
    async (target: string) => {
      const seq = ++joinSeq.current;
      if (roomRef.current) teardown();
      setChannelId(target);
      setStatus("connecting");

      const res = await call<VoiceJoinInfo>("voice:token", { channelId: target });
      if (seq !== joinSeq.current) return;
      if (!res.ok || !res.data) {
        toast(res.ok ? "Ses kanalına katılınamadı." : res.error);
        return teardown();
      }

      const devices = readJson<Partial<Record<DeviceKind, string>>>(DEVICE_KEY, {});
      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        // Kişi başı ses seviyesini %100'ün üzerine çıkarabilmek için Web Audio
        webAudioMix: true,
        stopLocalTrackOnUnpublish: true,
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          deviceId: devices.audioinput,
        },
        videoCaptureDefaults: { resolution: VideoPresets.h720.resolution, deviceId: devices.videoinput },
        audioOutput: devices.audiooutput ? { deviceId: devices.audiooutput } : undefined,
        publishDefaults: {
          videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
          screenShareSimulcastLayers: [ScreenSharePresets.h720fps15],
        },
      });
      roomRef.current = room;

      const attachAudio = (track: RemoteTrack) => {
        if (track.kind !== Track.Kind.Audio) return;
        const el = track.attach();
        audioBox.current?.appendChild(el);
      };
      room
        .on(RoomEvent.TrackSubscribed, (track) => (attachAudio(track), bump()))
        .on(RoomEvent.TrackUnsubscribed, (track) => (track.detach().forEach((el) => el.remove()), bump()))
        .on(RoomEvent.ParticipantConnected, bump)
        .on(RoomEvent.ParticipantDisconnected, bump)
        .on(RoomEvent.TrackPublished, bump)
        .on(RoomEvent.TrackUnpublished, bump)
        .on(RoomEvent.TrackMuted, bump)
        .on(RoomEvent.TrackUnmuted, bump)
        .on(RoomEvent.LocalTrackPublished, bump)
        .on(RoomEvent.LocalTrackUnpublished, bump)
        .on(RoomEvent.ActiveSpeakersChanged, bump)
        .on(RoomEvent.AudioPlaybackStatusChanged, () => setCanPlayAudio(room.canPlaybackAudio))
        .on(RoomEvent.Reconnecting, () => setStatus("reconnecting"))
        .on(RoomEvent.Reconnected, () => setStatus("connected"))
        .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
          if (roomRef.current !== room) return;
          const text: Partial<Record<DisconnectReason, string>> = {
            [DisconnectReason.DUPLICATE_IDENTITY]: "Sesli kanala başka bir sekmeden bağlandın.",
            [DisconnectReason.ROOM_DELETED]: "Sesli kanal kapatıldı.",
            [DisconnectReason.PARTICIPANT_REMOVED]: "Sesli kanaldan çıkarıldın.",
          };
          if (reason !== undefined && reason !== DisconnectReason.CLIENT_INITIATED)
            toast(text[reason] ?? "Ses bağlantısı koptu.");
          leave();
        });

      try {
        await room.connect(res.data.url, res.data.token);
      } catch {
        if (seq !== joinSeq.current) return;
        toast("Ses sunucusuna bağlanılamadı. LiveKit çalışıyor mu?");
        return teardown();
      }
      if (seq !== joinSeq.current) return;
      setStatus("connected");
      setCanPlayAudio(room.canPlaybackAudio);
      // Odada zaten olanların sesleri
      room.remoteParticipants.forEach((p) =>
        p.trackPublications.forEach((pub) => pub.track && attachAudio(pub.track as RemoteTrack)),
      );

      try {
        await room.localParticipant.setMicrophoneEnabled(true);
      } catch (e) {
        toast(isPermissionError(e) ? "Mikrofon izni verilmedi. Sessiz olarak katıldın." : "Mikrofon açılamadı. Sessiz olarak katıldın.");
      }
      setDeafened(false);
      bump();
    },
    [call, teardown, leave, toast, bump],
  );

  // Sayfadan çıkınca bağlantıyı kapat
  useEffect(() => () => {
    joinSeq.current++;
    const room = roomRef.current;
    roomRef.current = null;
    room?.removeAllListeners();
    void room?.disconnect();
  }, []);

  // ---------- Katılımcılar ----------
  const peers = useMemo<VoicePeer[]>(() => {
    const room = roomRef.current;
    if (!room || status === "idle" || status === "connecting") return [];
    const toPeer = (p: Participant, isLocal: boolean): VoicePeer => {
      const cam = p.getTrackPublication(Track.Source.Camera);
      const scr = p.getTrackPublication(Track.Source.ScreenShare);
      return {
        id: p.identity,
        name: p.name || p.identity,
        isLocal,
        speaking: p.isSpeaking,
        micOn: p.isMicrophoneEnabled,
        camera: cam?.track && !cam.isMuted ? (cam.track as VideoTrack) : undefined,
        screen: scr?.track && !scr.isMuted ? (scr.track as VideoTrack) : undefined,
        screenAudio: !!p.getTrackPublication(Track.Source.ScreenShareAudio),
      };
    };
    return [toPeer(room.localParticipant, true), ...[...room.remoteParticipants.values()].map((p) => toPeer(p, false))];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, status]);

  const local = peers.find((p) => p.isLocal);
  const micOn = local?.micOn ?? false;
  const cameraOn = !!local?.camera;
  const screenOn = !!local?.screen;

  // ---------- Ses seviyeleri (sağırlaştırma dahil) ----------
  useEffect(() => {
    const room = roomRef.current;
    if (!room) return;
    room.remoteParticipants.forEach((p) => {
      p.setVolume(deafened ? 0 : (volumes[`${p.identity}:mic`] ?? 1), Track.Source.Microphone);
      p.setVolume(deafened ? 0 : (volumes[`${p.identity}:screen`] ?? 1), Track.Source.ScreenShareAudio);
    });
  }, [volumes, deafened, version]);

  const setVolume = useCallback((memberId: string, source: "mic" | "screen", value: number) => {
    setVolumes((v) => {
      const next = { ...v, [`${memberId}:${source}`]: Math.max(0, Math.min(2, value)) };
      writeJson(VOLUME_KEY, next);
      return next;
    });
  }, []);

  // ---------- Sunucuya durum bildirimi (kim hangi kanalda) ----------
  useEffect(() => {
    if (!socketConnected || !channelId || status === "idle" || status === "connecting") return;
    void call("voice:state", { channelId, muted: !micOn, deafened, camera: cameraOn, screen: screenOn });
  }, [socketConnected, channelId, status, micOn, deafened, cameraOn, screenOn, call]);

  // Moderatör müdahaleleri
  useEffect(() => {
    const offMute = subscribe("voice:mutedBy", (by: string) => toast(`${by} mikrofonunu kapattı.`));
    const offRemove = subscribe("voice:removedBy", (by: string) => {
      toast(`${by} seni sesli kanaldan çıkardı.`);
      leave();
    });
    // Sınır doluyken paylaşım açıldıysa (aynı anda basma vb.) sunucu durdurur; burada da kapatılır
    const offScreen = subscribe("voice:screenDenied", (text: string) => {
      toast(text);
      void roomRef.current?.localParticipant.setScreenShareEnabled(false).finally(bump);
    });
    return () => (offMute(), offRemove(), offScreen());
  }, [subscribe, toast, leave, bump]);

  // ---------- Kontroller ----------
  const guard = useCallback(
    async (kind: "mic" | "camera" | "screen", fn: (room: Room) => Promise<unknown>, deniedText: string) => {
      const room = roomRef.current;
      if (!room || busy) return;
      setBusy(kind);
      try {
        await fn(room);
      } catch (e) {
        // Ekran seçme penceresinde "İptal"e basmak hata sayılmaz
        if (kind === "screen" && e instanceof Error && e.name === "NotAllowedError") return;
        toast(isPermissionError(e) ? deniedText : "İşlem tamamlanamadı. Cihazını kontrol et.");
      } finally {
        setBusy(null);
        bump();
      }
    },
    [busy, toast, bump],
  );

  const toggleMic = useCallback(() => {
    if (deafened && !micOn) setDeafened(false);
    return guard("mic", (r) => r.localParticipant.setMicrophoneEnabled(!micOn), "Mikrofon izni verilmedi. Tarayıcının adres çubuğundan izin verebilirsin.");
  }, [guard, micOn, deafened]);

  const toggleCamera = useCallback(
    () => guard("camera", (r) => r.localParticipant.setCameraEnabled(!cameraOn), "Kamera izni verilmedi. Tarayıcının adres çubuğundan izin verebilirsin."),
    [guard, cameraOn],
  );

  const startScreen = useCallback(
    async (mode: ShareMode) => {
      // Odada aynı anda en fazla 2 kişi paylaşabilir: önce sunucudan yer iste
      const slot = await call("voice:screenSlot");
      if (!slot.ok) return toast(slot.error);
      return guard(
        "screen",
        (r) =>
          r.localParticipant.setScreenShareEnabled(
            true,
            {
              // Ekran sesi: konuşma işleme filtreleri müziği/ders videosunu bozmasın
              audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
              systemAudio: "include",
              selfBrowserSurface: "exclude",
              surfaceSwitching: "include",
              suppressLocalAudioPlayback: false,
              contentHint: mode === "detail" ? "detail" : "motion",
              resolution: ScreenSharePresets.h1080fps30.resolution,
            },
            {
              screenShareEncoding: mode === "detail" ? ScreenSharePresets.h1080fps15.encoding : ScreenSharePresets.h1080fps30.encoding,
              degradationPreference: mode === "detail" ? "maintain-resolution" : "maintain-framerate",
              audioPreset: AudioPresets.musicHighQualityStereo,
              dtx: false,
              red: false,
            },
          ),
        "Ekran paylaşımına izin verilmedi.",
      );
    },
    [guard, call, toast],
  );

  const stopScreen = useCallback(() => guard("screen", (r) => r.localParticipant.setScreenShareEnabled(false), ""), [guard]);

  const toggleDeafen = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    if (!deafened) {
      micBeforeDeafen.current = micOn;
      if (micOn) void guard("mic", (r) => r.localParticipant.setMicrophoneEnabled(false), "");
      setDeafened(true);
    } else {
      setDeafened(false);
      if (micBeforeDeafen.current && !micOn) void guard("mic", (r) => r.localParticipant.setMicrophoneEnabled(true), "Mikrofon izni verilmedi.");
    }
  }, [deafened, micOn, guard]);

  const startAudio = useCallback(async () => {
    await roomRef.current?.startAudio();
    setCanPlayAudio(roomRef.current?.canPlaybackAudio ?? true);
  }, []);

  // ---------- Cihazlar ----------
  const listDevices = useCallback(async (kind: DeviceKind) => {
    try {
      return await Room.getLocalDevices(kind, true);
    } catch {
      return [];
    }
  }, []);

  const activeDevice = useCallback((kind: DeviceKind) => roomRef.current?.getActiveDevice(kind) ?? readJson<Partial<Record<DeviceKind, string>>>(DEVICE_KEY, {})[kind], []);

  const switchDevice = useCallback(
    async (kind: DeviceKind, deviceId: string) => {
      writeJson(DEVICE_KEY, { ...readJson(DEVICE_KEY, {}), [kind]: deviceId });
      try {
        await roomRef.current?.switchActiveDevice(kind, deviceId);
      } catch {
        toast("Cihaz değiştirilemedi.");
      }
      bump();
    },
    [toast, bump],
  );

  return {
    channelId,
    status,
    peers,
    micOn,
    cameraOn,
    screenOn,
    deafened,
    canPlayAudio,
    busy,
    volumes,
    join,
    leave,
    toggleMic,
    toggleCamera,
    startScreen,
    stopScreen,
    toggleDeafen,
    startAudio,
    setVolume,
    listDevices,
    activeDevice,
    switchDevice,
  };
}

export type VoiceController = ReturnType<typeof useVoice>;
