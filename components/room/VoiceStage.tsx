"use client";

import { useEffect, useRef, useState } from "react";
import {
  Expand,
  Headphones,
  HeadphoneOff,
  Loader2,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Settings2,
  Type,
  UserMinus,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import type { VideoTrack } from "livekit-client";
import { Button, Modal, cn } from "../ui";
import { Avatar, colorFor } from "./bits";
import type { DeviceKind, ShareMode, VoiceController, VoicePeer } from "@/lib/client/useVoice";
import type { Channel, Member, VoiceState } from "@/lib/shared/types";

interface Props {
  channel: Channel;
  members: Member[];
  me: Member;
  voiceStates: VoiceState[];
  voice: VoiceController;
  onModMute: (m: Member) => void;
  onModRemove: (m: Member) => void;
}

/** Bu kişiye sesli kanalda moderatör olarak müdahale edebilir miyim (atma kurallarıyla aynı). */
export function canActOn(me: Member, target?: Member) {
  if (!target || target.id === me.id || target.role === "owner") return false;
  return me.role === "owner" || (me.role === "mod" && target.role === "member");
}

export function VoiceStage(props: Props) {
  const { channel, voice } = props;
  if (voice.channelId !== channel.id) return <VoiceLobby {...props} />;
  return <ConnectedStage {...props} />;
}

// ---------- Kanala katılmadan önce ----------

function VoiceLobby({ channel, members, voiceStates, voice }: Props) {
  const inside = voiceStates.filter((v) => v.channelId === channel.id);
  const byId = new Map(members.map((m) => [m.id, m]));
  const elsewhere = voice.channelId !== null;

  return (
    <div className="scroll-thin flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-md animate-fade-up text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-2xl border border-info/25 bg-info/10">
          <Volume2 className="size-7 text-info" />
        </span>
        <h3 className="mt-5 text-2xl font-bold tracking-tight">{channel.name}</h3>
        <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-fg-2">
          {inside.length === 0
            ? "Kanal şu an boş. İlk sen katıl, diğerleri seni burada görsün."
            : `${inside.length} kişi şu an bu kanalda.`}
        </p>

        {inside.length > 0 && (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {inside.map((v) => {
              const m = byId.get(v.memberId);
              if (!m) return null;
              return (
                <span key={v.memberId} className="inline-flex items-center gap-2 rounded-full border border-line bg-panel-2 py-1 pl-1 pr-3 text-[13px]">
                  <Avatar id={m.id} name={m.nickname} size={24} />
                  {m.nickname}
                  {v.screen && <MonitorUp className="size-3.5 text-break" />}
                  {v.muted && <MicOff className="size-3.5 text-muted" />}
                </span>
              );
            })}
          </div>
        )}

        <Button
          variant="primary"
          size="lg"
          className="mt-7 min-w-52"
          loading={voice.status === "connecting" && voice.channelId === channel.id}
          onClick={() => voice.join(channel.id)}
        >
          <Headphones className="size-[18px]" /> {elsewhere ? "Bu kanala geç" : "Kanala katıl"}
        </Button>
        <p className="mt-3 text-[12.5px] text-muted">
          Mikrofonun açık olarak katılırsın. Kameranı ve ekranını, ekran sesiyle birlikte paylaşabilirsin.
        </p>
      </div>
    </div>
  );
}

// ---------- Kanaldayken ----------

function ConnectedStage({ members, me, voiceStates, voice, onModMute, onModRemove }: Props) {
  const byId = new Map(members.map((m) => [m.id, m]));
  const stateOf = new Map(voiceStates.map((v) => [v.memberId, v]));
  const screens = voice.peers.filter((p) => p.screen);
  const [pinned, setPinned] = useState<string | null>(null);
  // Başkalarının ekranı, kendi ekranından önce gelir
  const spotlight =
    screens.find((p) => p.id === pinned) ?? screens.find((p) => !p.isLocal) ?? screens[0];

  const connecting = voice.status === "connecting";

  const tile = (p: VoicePeer, small?: boolean) => (
    <PeerTile
      key={p.id}
      peer={p}
      small={small}
      deafened={p.isLocal ? voice.deafened : (stateOf.get(p.id)?.deafened ?? false)}
      volume={voice.volumes[`${p.id}:mic`] ?? 1}
      onVolume={(v) => voice.setVolume(p.id, "mic", v)}
      canMod={canActOn(me, byId.get(p.id))}
      onModMute={() => byId.get(p.id) && onModMute(byId.get(p.id)!)}
      onModRemove={() => byId.get(p.id) && onModRemove(byId.get(p.id)!)}
    />
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {voice.status === "reconnecting" && (
        <div className="flex items-center justify-center gap-2 bg-warn/10 px-4 py-2 text-[13px] text-warn">
          <Loader2 className="size-4 animate-spin" /> Ses bağlantısı yeniden kuruluyor…
        </div>
      )}
      {!voice.canPlayAudio && (
        <button onClick={voice.startAudio} className="flex items-center justify-center gap-2 bg-info/15 px-4 py-2 text-[13px] text-info hover:bg-info/20">
          <Volume2 className="size-4" /> Tarayıcı sesi engelledi. Diğerlerini duymak için tıkla.
        </button>
      )}

      {connecting ? (
        <div className="grid flex-1 place-items-center">
          <div className="flex flex-col items-center gap-3 text-muted">
            <Loader2 className="size-7 animate-spin text-info" />
            <p className="text-sm">Sesli kanala bağlanılıyor…</p>
          </div>
        </div>
      ) : spotlight ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 sm:p-4">
          {screens.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {screens.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPinned(p.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] transition",
                    p.id === spotlight.id ? "border-break/40 bg-break/10 text-break" : "border-line bg-panel-2 text-fg-2 hover:text-fg",
                  )}
                >
                  <MonitorUp className="size-3.5" /> {p.isLocal ? "Senin ekranın" : `${p.name} ekranı`}
                </button>
              ))}
            </div>
          )}
          <ScreenView
            peer={spotlight}
            volume={voice.volumes[`${spotlight.id}:screen`] ?? 1}
            onVolume={(v) => voice.setVolume(spotlight.id, "screen", v)}
            deafened={voice.deafened}
            onStop={voice.stopScreen}
          />
          <div className="scroll-thin flex shrink-0 gap-2.5 overflow-x-auto pb-1">{voice.peers.map((p) => tile(p, true))}</div>
        </div>
      ) : (
        <div className="scroll-thin flex min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <div
            className={cn(
              "m-auto grid w-full gap-3",
              voice.peers.length === 1 && "max-w-xl",
              voice.peers.length === 2 && "max-w-4xl sm:grid-cols-2",
              voice.peers.length >= 3 && voice.peers.length <= 4 && "max-w-4xl grid-cols-2",
              voice.peers.length >= 5 && "max-w-6xl grid-cols-2 md:grid-cols-3",
            )}
          >
            {voice.peers.map((p) => tile(p))}
          </div>
        </div>
      )}

      <ControlBar voice={voice} />
    </div>
  );
}

// ---------- Video ----------

function TrackVideo({ track, mirror, className }: { track: VideoTrack; mirror?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => void track.detach(el);
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className={cn(className, mirror && "-scale-x-100")} />;
}

function ScreenView({
  peer,
  volume,
  onVolume,
  deafened,
  onStop,
}: {
  peer: VoicePeer;
  volume: number;
  onVolume: (v: number) => void;
  deafened: boolean;
  onStop: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const fullscreen = () => {
    const el = box.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen().catch(() => {});
  };

  return (
    <div ref={box} className="group relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-line-soft bg-black">
      {peer.screen && <TrackVideo track={peer.screen} className="size-full object-contain" />}

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between bg-gradient-to-b from-black/70 to-transparent p-3">
        <span className="inline-flex items-center gap-2 rounded-full bg-black/50 px-3 py-1 text-[12.5px] font-medium backdrop-blur">
          <span className="size-2 rounded-full bg-break" />
          {peer.isLocal ? "Ekranını paylaşıyorsun" : `${peer.name} ekranını paylaşıyor`}
        </span>
        <button
          onClick={fullscreen}
          className="pointer-events-auto grid size-9 place-items-center rounded-lg bg-black/50 text-fg-2 backdrop-blur transition hover:text-fg"
          aria-label="Tam ekran"
          title="Tam ekran"
        >
          <Expand className="size-4" />
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-3 bg-gradient-to-t from-black/75 to-transparent p-3 pt-8">
        {peer.isLocal ? (
          <Button size="sm" variant="danger" onClick={onStop}>
            <MonitorOff className="size-4" /> Paylaşımı durdur
          </Button>
        ) : peer.screenAudio ? (
          <VolumeSlider
            label="Ekran sesi"
            value={volume}
            onChange={onVolume}
            disabled={deafened}
            hint={deafened ? "Sağırlaştırma açık" : undefined}
            className="w-full max-w-xs rounded-xl bg-black/55 px-3 py-2 backdrop-blur"
          />
        ) : (
          <span className="rounded-full bg-black/50 px-3 py-1 text-[12px] text-fg-2 backdrop-blur">Bu paylaşımda ses yok</span>
        )}
      </div>
    </div>
  );
}

// ---------- Katılımcı kutusu ----------

function PeerTile({
  peer,
  small,
  deafened,
  volume,
  onVolume,
  canMod,
  onModMute,
  onModRemove,
}: {
  peer: VoicePeer;
  small?: boolean;
  deafened: boolean;
  volume: number;
  onVolume: (v: number) => void;
  canMod: boolean;
  onModMute: () => void;
  onModRemove: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const c = colorFor(peer.id);

  return (
    <div
      ref={ref}
      className={cn(
        "group relative aspect-video shrink-0 rounded-2xl border bg-panel-2 transition-[box-shadow,border-color] duration-150",
        small ? "w-44" : "w-full",
        peer.speaking ? "border-break shadow-[0_0_0_3px_rgba(58,216,160,0.25)]" : "border-line-soft",
      )}
    >
      <div className="absolute inset-0 overflow-hidden rounded-2xl">
        {peer.camera ? (
          <TrackVideo track={peer.camera} mirror={peer.isLocal} className="size-full object-cover" />
        ) : (
          <div
            className="grid size-full place-items-center"
            style={{ background: `radial-gradient(circle at 50% 40%, color-mix(in oklab, ${c} 14%, transparent), transparent 70%)` }}
          >
            <Avatar id={peer.id} name={peer.name} size={small ? 40 : 72} />
          </div>
        )}
      </div>

      <div className="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-lg bg-black/55 px-2 py-1 text-[12px] font-medium backdrop-blur">
        {!peer.micOn && <MicOff className="size-3.5 shrink-0 text-danger" />}
        {deafened && <HeadphoneOff className="size-3.5 shrink-0 text-danger" />}
        <span className="truncate">{peer.isLocal ? `${peer.name} (sen)` : peer.name}</span>
        {peer.screen && <MonitorUp className="size-3.5 shrink-0 text-break" />}
      </div>

      {!peer.isLocal && (
        <button
          onClick={() => setMenu((v) => !v)}
          aria-label={`${peer.name} için ses ayarları`}
          title="Ses ayarları"
          className="absolute right-2 top-2 grid size-8 place-items-center rounded-lg bg-black/55 text-fg-2 opacity-0 backdrop-blur transition hover:text-fg group-hover:opacity-100 focus:opacity-100 max-lg:opacity-100"
        >
          {volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </button>
      )}

      {menu && (
        <div className="absolute right-2 top-11 z-20 w-60 rounded-xl border border-line bg-panel-2 p-2 shadow-2xl animate-pop">
          <VolumeSlider label={`${peer.name} sesi`} value={volume} onChange={onVolume} className="px-1.5 py-1" />
          <p className="px-1.5 pb-1 text-[11px] text-faint">Yalnızca senin duyduğunu değiştirir.</p>
          {canMod && (
            <div className="mt-1 border-t border-line-soft pt-1">
              <button
                onClick={() => (setMenu(false), onModMute())}
                disabled={!peer.micOn}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-fg-2 transition hover:bg-panel-3 hover:text-fg disabled:opacity-40"
              >
                <MicOff className="size-4" /> Mikrofonunu kapat
              </button>
              <button
                onClick={() => (setMenu(false), onModRemove())}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-danger transition hover:bg-danger/10"
              >
                <UserMinus className="size-4" /> Sesli kanaldan çıkar
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function VolumeSlider({
  label,
  value,
  onChange,
  disabled,
  hint,
  className,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  hint?: string;
  className?: string;
}) {
  const pct = Math.round(value * 100);
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <button
        onClick={() => onChange(value === 0 ? 1 : 0)}
        disabled={disabled}
        className="grid size-7 shrink-0 place-items-center rounded-md text-fg-2 hover:text-fg disabled:opacity-40"
        aria-label={value === 0 ? `${label}: sesi aç` : `${label}: sesi kapat`}
      >
        {value === 0 || disabled ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="truncate text-fg-2">{label}</span>
          <span className="font-mono tabular-nums text-muted">{hint ?? `%${pct}`}</span>
        </div>
        <input
          type="range"
          min={0}
          max={200}
          step={5}
          value={pct}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value) / 100)}
          aria-label={label}
          className="range mt-1 w-full"
          style={{ ["--fill" as string]: `${pct / 2}%` }}
        />
      </div>
    </div>
  );
}

// ---------- Kontrol çubuğu ----------

function ControlBar({ voice }: { voice: VoiceController }) {
  const [shareMenu, setShareMenu] = useState(false);
  const [settings, setSettings] = useState(false);
  const shareRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shareMenu) return;
    const close = (e: MouseEvent) => !shareRef.current?.contains(e.target as Node) && setShareMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [shareMenu]);

  const disabled = voice.status === "connecting";
  const share = (mode: ShareMode) => {
    setShareMenu(false);
    void voice.startScreen(mode);
  };
  const screenSupported = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

  return (
    <div className="flex shrink-0 items-center justify-center gap-2 border-t border-line-soft bg-panel/70 px-3 py-3 backdrop-blur">
      <Ctl
        on={voice.micOn}
        busy={voice.busy === "mic"}
        disabled={disabled}
        onClick={voice.toggleMic}
        label={voice.micOn ? "Mikrofonu kapat" : "Mikrofonu aç"}
        icon={voice.micOn ? Mic : MicOff}
        offDanger
      />
      <Ctl
        on={!voice.deafened}
        disabled={disabled}
        onClick={voice.toggleDeafen}
        label={voice.deafened ? "Sağırlaştırmayı kapat" : "Sağırlaştır (kimseyi duyma)"}
        icon={voice.deafened ? HeadphoneOff : Headphones}
        offDanger
      />
      <Ctl
        on={voice.cameraOn}
        busy={voice.busy === "camera"}
        disabled={disabled}
        onClick={voice.toggleCamera}
        label={voice.cameraOn ? "Kamerayı kapat" : "Kamerayı aç"}
        icon={voice.cameraOn ? Video : VideoOff}
        accent
      />
      {screenSupported && (
        <div ref={shareRef} className="relative">
          <Ctl
            on={voice.screenOn}
            busy={voice.busy === "screen"}
            disabled={disabled}
            onClick={() => (voice.screenOn ? voice.stopScreen() : setShareMenu((v) => !v))}
            label={voice.screenOn ? "Paylaşımı durdur" : "Ekranını paylaş"}
            icon={voice.screenOn ? MonitorOff : MonitorUp}
            accent
          />
          {shareMenu && (
            <div className="absolute bottom-full left-1/2 z-30 mb-2 w-[min(320px,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-line bg-panel-2 p-2 shadow-2xl animate-pop">
              <p className="px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-faint">Ne paylaşacaksın?</p>
              <ShareOption
                icon={Type}
                title="Netlik"
                text="Yazı, kod, slayt, PDF. Keskin görüntü · 1080p · 15 fps"
                onClick={() => share("detail")}
              />
              <ShareOption
                icon={Zap}
                title="Akıcılık"
                text="Video, ders kaydı, animasyon · 1080p · 30 fps"
                onClick={() => share("motion")}
              />
              <p className="px-2.5 pb-1 pt-2 text-[11.5px] leading-relaxed text-muted">
                Ekran sesini de göndermek için açılan pencerede <span className="text-fg-2">“sesi paylaş”</span> seçeneğini işaretle. Herkes ekran sesini kendi ayarlar.
              </p>
            </div>
          )}
        </div>
      )}
      <Ctl on disabled={disabled} onClick={() => setSettings(true)} label="Cihaz ayarları" icon={Settings2} neutral />
      <span className="mx-1 h-8 w-px bg-line" />
      <button
        onClick={voice.leave}
        title="Kanaldan ayrıl"
        aria-label="Sesli kanaldan ayrıl"
        className="grid h-11 w-14 place-items-center rounded-xl bg-danger text-white transition hover:brightness-110 active:scale-95"
      >
        <PhoneOff className="size-5" />
      </button>
      <DeviceDialog open={settings} onClose={() => setSettings(false)} voice={voice} />
    </div>
  );
}

function Ctl({
  on,
  busy,
  disabled,
  onClick,
  label,
  icon: Icon,
  offDanger,
  accent,
  neutral,
}: {
  on: boolean;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
  label: string;
  icon: typeof Mic;
  offDanger?: boolean;
  accent?: boolean;
  neutral?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      title={label}
      aria-label={label}
      aria-pressed={neutral ? undefined : on}
      className={cn(
        "grid size-11 place-items-center rounded-xl border transition active:scale-95 disabled:opacity-50",
        neutral
          ? "border-line bg-panel-3 text-fg-2 hover:text-fg"
          : on
            ? accent
              ? "border-break/40 bg-break/15 text-break hover:bg-break/20"
              : "border-line bg-panel-3 text-fg hover:bg-panel-3/70"
            : offDanger
              ? "border-danger/40 bg-danger/15 text-danger hover:bg-danger/20"
              : "border-line bg-panel-3 text-fg-2 hover:text-fg",
      )}
    >
      {busy ? <Loader2 className="size-[18px] animate-spin" /> : <Icon className="size-[18px]" />}
    </button>
  );
}

function ShareOption({ icon: Icon, title, text, onClick }: { icon: typeof Mic; title: string; text: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-panel-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-break/10 text-break">
        <Icon className="size-[18px]" />
      </span>
      <span>
        <span className="block text-[13.5px] font-semibold">{title}</span>
        <span className="block text-[12px] leading-snug text-muted">{text}</span>
      </span>
    </button>
  );
}

// ---------- Cihaz seçimi ----------

const DEVICE_LABEL: Record<DeviceKind, string> = {
  audioinput: "Mikrofon",
  audiooutput: "Hoparlör / kulaklık",
  videoinput: "Kamera",
};

function DeviceDialog({ open, onClose, voice }: { open: boolean; onClose: () => void; voice: VoiceController }) {
  const [devices, setDevices] = useState<Partial<Record<DeviceKind, MediaDeviceInfo[]>>>({});
  const { listDevices } = voice;

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void (async () => {
      const kinds: DeviceKind[] = ["audioinput", "audiooutput", "videoinput"];
      const lists = await Promise.all(kinds.map((k) => listDevices(k)));
      if (alive) setDevices(Object.fromEntries(kinds.map((k, i) => [k, lists[i]])));
    })();
    return () => void (alive = false);
  }, [open, listDevices]);

  return (
    <Modal open={open} onClose={onClose} title="Cihaz ayarları" description="Seçimin bu tarayıcıda hatırlanır.">
      <div className="space-y-4">
        {(["audioinput", "audiooutput", "videoinput"] as DeviceKind[]).map((kind) => {
          const list = devices[kind] ?? [];
          if (kind === "audiooutput" && list.length === 0) return null;
          return (
            <label key={kind} className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-fg-2">{DEVICE_LABEL[kind]}</span>
              <select
                className="h-11 w-full rounded-xl border border-line bg-ink/60 px-3 text-[14px] text-fg outline-hidden focus:border-focus/60"
                value={voice.activeDevice(kind) ?? ""}
                onChange={(e) => void voice.switchDevice(kind, e.target.value)}
              >
                {list.length === 0 && <option value="">Cihaz bulunamadı</option>}
                {list.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `${DEVICE_LABEL[kind]} ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
        <Button variant="secondary" className="w-full" onClick={onClose}>
          Tamam
        </Button>
      </div>
    </Modal>
  );
}
