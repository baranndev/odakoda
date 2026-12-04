"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Braces,
  ClipboardCheck,
  NotebookPen,
  Clock,
  Hash,
  HeadphoneOff,
  Headphones,
  Lock,
  LockOpen,
  LogOut,
  Menu,
  Mic,
  MicOff,
  MonitorUp,
  PenLine,
  PhoneOff,
  Presentation,
  Sparkles,
  Plus,
  Signal,
  Trash2,
  UserPlus,
  Users,
  Video,
  Volume2,
  WifiOff,
  Wrench,
  X,
  MessageSquareText,
  ShieldCheck,
} from "lucide-react";
import { Button, cn } from "../ui";
import { LogoMark } from "../Logo";
import { Avatar, useToast } from "./bits";
import { ChatView } from "./Chat";
import { VoiceStage } from "./VoiceStage";
import { Whiteboard } from "./Whiteboard";
import { DocStage } from "./DocStage";
import { AiAssistant } from "./AiAssistant";
import { ExamStage } from "./ExamStage";
import { NotesStage } from "./NotesStage";
import dynamic from "next/dynamic";

// Kod editörü (CodeMirror, Yjs) ağır: yalnızca açılınca yüklenir
const CodeStage = dynamic(() => import("./code/CodeStage").then((m) => m.CodeStage), {
  ssr: false,
  loading: () => <div className="grid flex-1 place-items-center text-[13px] text-muted">Kod editörü yükleniyor…</div>,
});
import { PomodoroPanel, PomodoroPill, remainingOf, usePomodoroChime } from "./Pomodoro";
import { MembersPanel } from "./Members";
import { AddChannelDialog, ConfirmDialog, InviteDialog, ReportDialog } from "./dialogs";
import { ModCelebration } from "./ModCelebration";
import { PassCelebration, PassDialog } from "./PassDialog";
import { PassMark } from "../pass/PassMark";
import { useNow, useRoom, type ExitReason } from "@/lib/client/useRoom";
import { useSessionStats } from "@/lib/client/sessionStats";
import { useVoice, type VoiceController } from "@/lib/client/useVoice";
import { useBoard } from "@/lib/client/useBoard";
import { useVisualViewport } from "@/lib/client/useVisualViewport";
import { useExam } from "@/lib/client/useExam";
import { usePoll } from "@/lib/client/usePoll";
import { PollCard, PollCreateModal } from "./Poll";
import { FeedbackButton } from "@/components/Feedback";
import { formatClock } from "@/lib/client/session";
import { ROLE_LABEL, canModerate, type Channel, type ChannelType, type Attachment, type Member, type Message, type Role, type RoomBan, type VoiceState, type AdminNotice } from "@/lib/shared/types";

type Confirm = { title: string; text: string; label: string; run: () => void } | null;

export function RoomApp({
  roomId,
  token,
  onExit,
}: {
  roomId: string;
  token: string;
  onExit: (r: ExitReason, message?: string, keepToken?: boolean) => void;
}) {
  const room = useRoom(roomId, token, onExit);
  const toast = useToast();
  const now = useNow(room.offset, 500);
  usePomodoroChime(room.pomodoro);
  useSessionStats(roomId, room);

  // Pomodoro paneli gizlenebilir; tercih bu tarayıcıda hatırlanır
  const [pomoHidden, setPomoHidden] = useState(false);
  useEffect(() => {
    try {
      setPomoHidden(localStorage.getItem("odakoda:pomodoro-hidden") === "1");
    } catch {}
  }, []);
  const togglePomodoro = useCallback((hidden: boolean) => {
    setPomoHidden(hidden);
    try {
      localStorage.setItem("odakoda:pomodoro-hidden", hidden ? "1" : "0");
    } catch {}
  }, []);

  useVisualViewport();
  const exam = useExam({
    call: room.call,
    subscribe: room.subscribe,
    connected: room.connected,
    snapshotAt: room.snapshot?.serverNow,
    role: room.me?.role,
    toast,
  });
  const examInfo = exam.view?.exam ?? null;
  const examRunning = examInfo?.status === "running";

  const voice = useVoice({ call: room.call, socketConnected: room.connected, subscribe: room.subscribe, toast });
  const board = useBoard({ call: room.call, emit: room.emit, subscribe: room.subscribe, connected: room.connected, toast });
  const boardPeople = Object.values(board.cursors).filter((c) => c.doc === "").length;
  const sharedPdfs = useMemo(
    () =>
      Object.values(room.messages)
        .flat()
        .flatMap((m) => (m.attachment?.kind === "pdf" ? [m.attachment] : [])),
    [room.messages],
  );

  // Başkası sahnede belge açınca haber ver
  const prevDoc = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!room.snapshot) return;
    const id = room.doc?.attachmentId ?? null;
    const prev = prevDoc.current;
    prevDoc.current = id;
    if (prev === undefined || !id || id === prev || !room.doc) return;
    if (room.doc.presenterId === room.me?.id) return;
    const who = room.members.find((m) => m.id === room.doc!.presenterId)?.nickname ?? "Biri";
    toast(`${who} sahnede “${room.doc.filename}” belgesini açtı. Araçlar → Ortak belge`, "ok");
  }, [room.doc, room.snapshot, room.me?.id, room.members, toast]);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const [invite, setInvite] = useState(false);
  const [addType, setAddType] = useState<ChannelType | null>(null);
  const [reporting, setReporting] = useState<Message | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  /** Kod editöründen "Asistana sor": asistanın yazı kutusuna taslak olarak düşer */
  const [aiDraft, setAiDraft] = useState<{ text: string; seq: number } | null>(null);

  const { snapshot, channels, members, me, pomodoro, messages } = room;
  const textChannels = channels.filter((c) => c.type === "text");
  const voiceChannels = channels.filter((c) => c.type === "voice");
  const BOARD_ID = "tool:board";
  const DOC_ID = "tool:doc";
  const AI_ID = "tool:ai";
  const EXAM_ID = "tool:exam";
  const NOTES_ID = "tool:notes";
  const CODE_ID = "tool:code";
  const codeActive = activeId === CODE_ID;
  const examActive = activeId === EXAM_ID;
  const notesActive = activeId === NOTES_ID;
  const boardActive = activeId === BOARD_ID;
  const docActive = activeId === DOC_ID;
  const aiActive = activeId === AI_ID;
  const toolActive = boardActive || docActive || aiActive || examActive || notesActive || codeActive;
  const active = toolActive ? undefined : (channels.find((c) => c.id === activeId) ?? textChannels[0] ?? channels[0]);
  const isMod = me ? canModerate(me.role) : false;

  // Odaya yasaklananlar: yalnızca sahip ve moderatörler görür; yasak eklenip kaldırıldıkça yenilenir
  const [bans, setBans] = useState<RoomBan[]>([]);
  useEffect(() => {
    if (!isMod || !room.connected) return setBans([]);
    let alive = true;
    const load = () =>
      void room.call<RoomBan[]>("member:bans").then((r) => alive && r.ok && setBans(r.data ?? []));
    load();
    const off = room.subscribe("bans:changed", load);
    return () => {
      alive = false;
      off();
    };
  }, [isMod, room.connected, room.call, room.subscribe]);

  // Site yönetiminin odaya gönderdiği uyarılar (saklanmaz; en son 3 tanesi görünür, kapatılabilir)
  const [notices, setNotices] = useState<AdminNotice[]>([]);
  useEffect(
    () => room.subscribe("admin:notice", (n: AdminNotice) => setNotices((l) => [...l.filter((x) => x.id !== n.id), n].slice(-3))),
    [room.subscribe],
  );

  // Hızlı anket
  const poll = usePoll({ call: room.call, subscribe: room.subscribe, connected: room.connected, isMod, toast });
  const [pollCreate, setPollCreate] = useState(false);
  const openPollCreate = () => {
    if (poll.poll && !poll.poll.ended) return toast("Odada açık bir anket var. Önce onu bitir.");
    setPollCreate(true);
  };

  // Rol değişince: moderatör yapıldıysa kutlama, yetki alındıysa bilgi
  const [celebrate, setCelebrate] = useState(false);
  const [passOpen, setPassOpen] = useState(false);
  const prevRole = useRef<Role | null>(null);
  useEffect(() => {
    const role = me?.role ?? null;
    const prev = prevRole.current;
    prevRole.current = role;
    if (!prev || !role || prev === role) return;
    if (role === "mod") setCelebrate(true);
    else if (prev === "mod" && role === "member") {
      setCelebrate(false);
      toast("Moderatörlük yetkin kaldırıldı.");
    }
  }, [me?.role, toast]);

  // Aktif metin kanalının geçmişini yükle (ilk açılışta ve yeniden bağlanınca)
  const activeMessages = active ? messages[active.id] : undefined;
  useEffect(() => {
    if (active?.type === "text" && !activeMessages && room.connected) void room.loadHistory(active.id);
  }, [active?.id, active?.type, activeMessages, room.connected, room.loadHistory]);

  // Kanal silinince bildir
  useEffect(() => {
    if (activeId && !activeId.startsWith("tool:") && channels.length && !channels.some((c) => c.id === activeId)) setActiveId(null);
  }, [channels, activeId]);

  // Oda süresi
  const remaining = snapshot ? snapshot.room.expiresAt - now : 0;
  const warn = remaining < 5 * 60 * 1000;
  const critical = remaining < 60 * 1000;

  // Sekme başlığında Pomodoro sayacı
  useEffect(() => {
    if (!snapshot || !pomodoro) return;
    const t = formatClock(remainingOf(pomodoro, now));
    document.title = pomodoro.running
      ? `${t} · ${pomodoro.phase === "focus" ? "Odak" : "Mola"} — ${snapshot.room.name}`
      : `${snapshot.room.name} · Odakoda`;
  }, [now, pomodoro, snapshot]);
  useEffect(() => () => void (document.title = "Odakoda"), []);

  const fail = useCallback((res: { ok: boolean; error?: string }) => {
    if (!res.ok) toast(res.error ?? "Bir hata oluştu.");
    return res.ok;
  }, [toast]);

  const selectChannel = (c: Channel) => {
    setActiveId(c.id);
    setLeftOpen(false);
  };

  const actions = useMemo(
    () => ({
      send: async (channelId: string, content: string, attachmentId?: string) =>
        fail(await room.call("message:send", { channelId, content, attachmentId })),
      deleteMessage: (m: Message) =>
        setConfirm({
          title: "Mesaj silinsin mi?",
          text: "Bu mesaj herkes için silinir. Bu işlem geri alınamaz.",
          label: "Sil",
          run: async () => void fail(await room.call("message:delete", { messageId: m.id })),
        }),
      report: async (m: Message, reason: string) => {
        const res = await room.call("message:report", { messageId: m.id, reason });
        if (res.ok) toast("Bildirimin alındı. Teşekkürler.", "ok");
        return res.ok ? null : res.error;
      },
      createChannel: async (name: string, type: ChannelType) => {
        const res = await room.call<Channel>("channel:create", { name, type });
        if (res.ok && res.data) setActiveId(res.data.id);
        return res.ok ? null : res.error;
      },
      deleteChannel: (c: Channel) =>
        setConfirm({
          title: `“${c.name}” silinsin mi?`,
          text: c.type === "text" ? "Kanal ve içindeki tüm mesajlar herkes için silinir." : "Sesli kanal herkes için silinir.",
          label: "Kanalı sil",
          run: async () => void fail(await room.call("channel:delete", { channelId: c.id })),
        }),
      toggleLock: async (locked: boolean) => {
        if (fail(await room.call("room:lock", { locked })))
          toast(locked ? "Oda kilitlendi. Yeni kimse katılamaz." : "Kilit açıldı. Linki olan herkes katılabilir.", "ok");
      },
      setRole: async (m: Member, role: Role) => {
        if (fail(await room.call("member:setRole", { memberId: m.id, role })))
          toast(`${m.nickname} artık ${ROLE_LABEL[role].toLocaleLowerCase("tr")}.`, "ok");
      },
      kick: (m: Member) =>
        setConfirm({
          title: `${m.nickname} odadan çıkarılsın mı?`,
          text: "Bu kişi odadan atılır ama istersen linkle tekrar katılabilir.",
          label: "Odadan çıkar",
          run: async () => {
            if (fail(await room.call("member:kick", { memberId: m.id, ban: false }))) toast(`${m.nickname} odadan çıkarıldı.`, "ok");
          },
        }),
      ban: (m: Member) =>
        setConfirm({
          title: `${m.nickname} odadan yasaklansın mı?`,
          text: "Bu kişi odadan atılır ve tekrar giremez. Yasağı sonra katılımcılar listesindeki “Yasaklılar” bölümünden kaldırabilirsin. Aynı internet bağlantısını (ör. okul ya da ev ağı) kullanan başkaları da bu odaya giremeyebilir.",
          label: "Odadan yasakla",
          run: async () => {
            if (fail(await room.call("member:kick", { memberId: m.id, ban: true }))) toast(`${m.nickname} odadan yasaklandı.`, "ok");
          },
        }),
      unban: async (b: RoomBan) => {
        if (fail(await room.call("member:unban", { id: b.id })))
          toast(`${b.nickname} adlı kişinin yasağı kaldırıldı. Artık linkle tekrar katılabilir.`, "ok");
      },
      present: async (a: Attachment) => {
        const res = await room.call("doc:open", { attachmentId: a.id });
        if (!fail(res)) return;
        setActiveId("tool:doc");
        setLeftOpen(false);
      },
      voiceMute: async (m: Member) => {
        if (fail(await room.call("voice:mute", { memberId: m.id }))) toast(`${m.nickname} adlı kişinin mikrofonu kapatıldı.`, "ok");
      },
      voiceRemove: async (m: Member) => {
        if (fail(await room.call("voice:remove", { memberId: m.id }))) toast(`${m.nickname} sesli kanaldan çıkarıldı.`, "ok");
      },
      pomodoro: async (action: string) => void fail(await room.call("pomodoro", { action })),
      leave: () =>
        setConfirm({
          title: "Odadan ayrıl",
          text:
            me?.role === "owner"
              ? "Oda sahibisin. Aynı tarayıcıdan geri dönebilirsin. Odada kimse kalmazsa oda 5 dakika sonra tüm içeriğiyle silinir."
              : snapshot?.room.locked
                ? "Oda kilitli: ayrılırsan oda sahibi kilidi açmadan geri dönemezsin."
                : "Tekrar katılmak için davet linkini kullanman gerekir. Odada kimse kalmazsa oda 5 dakika sonra silinir.",
          label: "Ayrıl",
          run: async () => {
            await room.call("room:leave");
            const owner = me?.role === "owner";
            onExit("left", owner ? "Oda sahipliğin duruyor. Bu tarayıcıdan aynı adla geri dönebilirsin." : undefined, owner);
          },
        }),
    }),
    [room, fail, toast, me?.role, onExit],
  );

  if (!snapshot || !me || !pomodoro) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <div className="flex flex-col items-center gap-4">
          <LogoMark className="size-12 animate-pulse" />
          <p className="text-sm text-muted">Odaya bağlanılıyor…</p>
        </div>
      </div>
    );
  }

  const timer = (
    <button
      type="button"
      onClick={() => setPassOpen(true)}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[12px] tabular-nums transition hover:brightness-125",
        critical ? "border-danger/40 bg-danger/10 text-danger" : warn ? "border-warn/40 bg-warn/10 text-warn" : "border-line bg-panel-2 text-fg-2",
      )}
      title="Oda bu süre dolunca tüm içeriğiyle silinir. Uzatmak için tıkla."
    >
      <Clock className="size-3.5" />
      {formatClock(remaining)}
    </button>
  );

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="border-b border-line-soft p-4">
        <div className="flex items-center gap-2.5">
          <a href="/" aria-label="Ana sayfa">
            <LogoMark className="size-8" />
          </a>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-semibold">{snapshot.room.name}</h1>
            <p className="font-mono text-[11px] tracking-wider text-faint">{snapshot.room.id}</p>
          </div>
          <button onClick={() => setLeftOpen(false)} className="grid size-8 place-items-center rounded-lg text-muted lg:hidden" aria-label="Kapat">
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-3 flex items-center gap-2">
          {timer}
          {snapshot.room.locked ? (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-warn/30 bg-warn/10 px-2 py-1 text-[11px] font-medium text-warn"
              title="Oda kilitli: yeni kimse katılamaz"
            >
              <Lock className="size-3" /> Kilitli
            </span>
          ) : (
            <span className="text-[11px] text-muted">sonra silinir</span>
          )}
          <button
            onClick={() => setPassOpen(true)}
            title="Oda Pass ile odayı 2 saat uzat"
            className={cn(
              "ml-auto inline-flex items-center gap-1 rounded-full border border-pass/35 bg-pass/10 py-0.5 pl-1 pr-2 text-[11.5px] font-semibold text-pass transition hover:bg-pass/20",
              warn && "animate-[pass-nudge_3s_ease-in-out_infinite]",
            )}
          >
            <PassMark id="pm-side" className="size-5" /> Uzat
          </button>
        </div>
        <div className="mt-3 flex gap-2">
          <Button variant="primary" size="sm" className="flex-1" onClick={() => setInvite(true)}>
            <UserPlus className="size-4" /> Davet et
          </Button>
          {me.role === "owner" && (
            <button
              onClick={() => actions.toggleLock(!snapshot.room.locked)}
              title={snapshot.room.locked ? "Kilidi aç: linki olan herkes katılabilir" : "Odayı kilitle: yeni kimse katılamaz"}
              aria-label={snapshot.room.locked ? "Oda kilidini aç" : "Odayı kilitle"}
              aria-pressed={snapshot.room.locked}
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-lg border transition",
                snapshot.room.locked
                  ? "border-warn/40 bg-warn/15 text-warn hover:bg-warn/25"
                  : "border-line bg-panel-3 text-fg-2 hover:text-fg",
              )}
            >
              {snapshot.room.locked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
            </button>
          )}
        </div>
      </div>

      <nav className="scroll-thin flex-1 space-y-5 overflow-y-auto p-3">
        <ChannelSection
          title="Metin kanalları"
          list={textChannels}
          icon={Hash}
          active={active}
          isMod={isMod}
          onSelect={selectChannel}
          onAdd={() => setAddType("text")}
          onDelete={actions.deleteChannel}
        />
        <ChannelSection
          title="Sesli kanallar"
          list={voiceChannels}
          icon={Volume2}
          active={active}
          isMod={isMod}
          onSelect={selectChannel}
          onAdd={() => setAddType("voice")}
          onDelete={actions.deleteChannel}
          renderExtra={(c) => <VoiceRoster channel={c} states={room.voice} members={members} meId={me.id} />}
        />
        <div>
          <p className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">Araçlar</p>
          <button
            onClick={() => {
              setActiveId(BOARD_ID);
              setLeftOpen(false);
            }}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2 py-[7px] text-left text-[14px] transition",
              boardActive ? "bg-panel-3 text-fg" : "text-muted hover:bg-panel-3/50 hover:text-fg-2",
            )}
          >
            <PenLine className={cn("size-4 shrink-0", boardActive && "text-focus")} />
            <span className="flex-1 truncate">Beyaz tahta</span>
            {boardPeople > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-break/15 px-1.5 py-px text-[10.5px] font-semibold text-break">
                <span className="size-1.5 animate-pulse rounded-full bg-break" />
                {boardPeople}
              </span>
            )}
          </button>
          <button
            onClick={() => {
              setActiveId(DOC_ID);
              setLeftOpen(false);
            }}
            title={room.doc ? `Sahnede: ${room.doc.filename}` : "Sahnede belge yok"}
            className={cn(
              "mt-0.5 flex w-full items-center gap-2 rounded-lg px-2 py-[7px] text-left text-[14px] transition",
              docActive ? "bg-panel-3 text-fg" : "text-muted hover:bg-panel-3/50 hover:text-fg-2",
            )}
          >
            <Presentation className={cn("size-4 shrink-0", docActive && "text-focus")} />
            <span className="flex-1 truncate">Ortak belge</span>
            {room.doc && (
              <span className="rounded-full bg-focus/15 px-1.5 py-px text-[10px] font-bold uppercase tracking-wider text-focus">Canlı</span>
            )}
          </button>
          {room.doc && (
            <p className="ml-[26px] mt-0.5 truncate px-1.5 text-[12px] text-faint">{room.doc.filename}</p>
          )}
          <button
            onClick={() => {
              setActiveId(NOTES_ID);
              setLeftOpen(false);
            }}
            className={cn(
              "mt-0.5 flex w-full items-center gap-2 rounded-lg px-2 py-[7px] text-left text-[14px] transition",
              notesActive ? "bg-panel-3 text-fg" : "text-muted hover:bg-panel-3/50 hover:text-fg-2",
            )}
          >
            <NotebookPen className={cn("size-4 shrink-0", notesActive && "text-focus")} />
            <span className="flex-1 truncate">Not defteri</span>
          </button>
          <button
            onClick={() => {
              setActiveId(CODE_ID);
              setLeftOpen(false);
            }}
            className={cn(
              "mt-0.5 flex w-full items-center gap-2 rounded-lg px-2 py-[7px] text-left text-[14px] transition",
              codeActive ? "bg-panel-3 text-fg" : "text-muted hover:bg-panel-3/50 hover:text-fg-2",
            )}
          >
            <Braces className={cn("size-4 shrink-0", codeActive && "text-focus")} />
            <span className="flex-1 truncate">Kod editörü</span>
          </button>
          <button
            onClick={() => {
              setActiveId(AI_ID);
              setLeftOpen(false);
            }}
            className={cn(
              "mt-0.5 flex w-full items-center gap-2 rounded-lg px-2 py-[7px] text-left text-[14px] transition",
              aiActive ? "bg-panel-3 text-fg" : "text-muted hover:bg-panel-3/50 hover:text-fg-2",
            )}
          >
            <Sparkles className={cn("size-4 shrink-0", aiActive && "text-info")} />
            <span className="flex-1 truncate">Asistan</span>
            {examRunning && <span className="text-[10.5px] text-faint">kapalı</span>}
            {room.ai?.busy ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-info/15 px-1.5 py-px text-[10.5px] font-semibold text-info">
                <span className="size-1.5 animate-pulse rounded-full bg-info" /> yazıyor
              </span>
            ) : (
              !examRunning &&
              room.ai?.available &&
              room.ai.enabled && <span className="font-mono text-[11px] text-faint">{Math.max(0, room.ai.quota - room.ai.used)}</span>
            )}
          </button>
          <button
            onClick={() => {
              setActiveId(EXAM_ID);
              setLeftOpen(false);
            }}
            className={cn(
              "mt-0.5 flex w-full items-center gap-2 rounded-lg px-2 py-[7px] text-left text-[14px] transition",
              examActive ? "bg-panel-3 text-fg" : "text-muted hover:bg-panel-3/50 hover:text-fg-2",
            )}
          >
            <ClipboardCheck className={cn("size-4 shrink-0", examActive && "text-focus")} />
            <span className="flex-1 truncate">Deneme</span>
            {examRunning ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-danger/15 px-1.5 py-px font-mono text-[10.5px] font-semibold text-danger">
                <span className="size-1.5 animate-pulse rounded-full bg-danger" />
                {formatClock(Math.max(0, examInfo!.endsAt - now))}
              </span>
            ) : examInfo?.status === "ended" ? (
              <span className="text-[10.5px] text-warn">puanlanıyor</span>
            ) : examInfo?.status === "published" ? (
              <span className="text-[10.5px] text-break">sonuçlar</span>
            ) : null}
          </button>
        </div>
      </nav>

      {voice.channelId && (
        <VoiceBar
          voice={voice}
          channel={channels.find((c) => c.id === voice.channelId)}
          onOpen={() => {
            const c = channels.find((x) => x.id === voice.channelId);
            if (c) selectChannel(c);
          }}
        />
      )}

      <div className="flex items-center gap-2.5 border-t border-line-soft bg-panel/60 p-3">
        <Avatar id={me.id} name={me.nickname} size={34} online />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold">{me.nickname}</p>
          <p className="text-[11.5px] text-muted">{ROLE_LABEL[me.role]}</p>
        </div>
        <FeedbackButton
          roomId={roomId}
          title="Geri bildirim gönder (beta)"
          className="grid size-9 place-items-center rounded-lg text-muted transition hover:bg-panel-3 hover:text-fg"
        >
          <MessageSquareText className="size-4" />
        </FeedbackButton>
        <button
          onClick={actions.leave}
          title="Odadan ayrıl"
          aria-label="Odadan ayrıl"
          className="grid size-9 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );

  const rightbar = (
    <div className="scroll-thin flex h-full flex-col gap-5 overflow-y-auto p-4">
      <div className="flex items-center justify-between xl:hidden">
        <span className="text-sm font-semibold">Oda paneli</span>
        <button onClick={() => setRightOpen(false)} className="grid size-8 place-items-center rounded-lg text-muted" aria-label="Kapat">
          <X className="size-4" />
        </button>
      </div>
      {pomoHidden ? (
        <PomodoroPill state={pomodoro} now={now} onOpen={() => togglePomodoro(false)} />
      ) : (
        <PomodoroPanel state={pomodoro} now={now} canControl={isMod} onAction={actions.pomodoro} onClose={() => togglePomodoro(true)} />
      )}
      <MembersPanel
        members={members}
        me={me}
        max={snapshot.maxMembers}
        onSetRole={actions.setRole}
        onKick={actions.kick}
        onBan={actions.ban}
        bans={bans}
        onUnban={actions.unban}
      />
    </div>
  );

  return (
    // Görünen alana sabitlenir: iPhone'da klavye açılınca yazma alanı klavyenin üstünde kalır
    <div
      className="fixed inset-x-0 flex overflow-hidden bg-ink"
      style={{ top: "var(--app-top, 0px)", height: "var(--app-h, 100dvh)" }}
    >
      {/* Sol: kanallar */}
      <aside className="hidden w-[268px] shrink-0 border-r border-line-soft bg-panel lg:block">{sidebar}</aside>
      <Drawer open={leftOpen} side="left" onClose={() => setLeftOpen(false)}>
        {sidebar}
      </Drawer>

      {/* Orta */}
      <main className="flex min-w-0 flex-1 flex-col">
        {room.maintenance && (room.maintenance.phase === "active" || room.maintenance.startsAt - now < 60 * 60 * 1000) && (
          <div role="status" className="flex shrink-0 items-start gap-2.5 border-b border-warn/25 bg-warn/10 px-3 py-2.5 text-[13px] leading-snug text-warn sm:items-center sm:px-5">
            <Wrench className="mt-0.5 size-4 shrink-0 sm:mt-0" />
            <p className="min-w-0 flex-1">
              {room.maintenance.phase === "active" || room.maintenance.startsAt <= now ? (
                <>
                  <b className="font-semibold">Site şu an bakımda.</b>{" "}
                  <span className="text-warn/80">Oturumun sürüyor; odadan ayrılırsan bakım bitene kadar tekrar giremezsin.</span>
                </>
              ) : (
                <>
                  <b className="font-semibold">Site {formatClock(Math.max(0, room.maintenance.startsAt - now))} sonra bakıma alınacak.</b>{" "}
                  <span className="text-warn/80">
                    {room.maintenance.kickAll
                      ? "O an herkes odadan çıkarılır; ihtiyacın olan dosyaları şimdi indir."
                      : "Oturumun sürer; ama odadan ayrılırsan bakım bitene kadar tekrar giremezsin."}
                    {room.maintenance.message ? ` ${room.maintenance.message}` : ""}
                  </span>
                </>
              )}
            </p>
          </div>
        )}
        {notices.map((n) => (
          <div
            key={n.id}
            role="alert"
            className="flex shrink-0 animate-fade-up items-start gap-2.5 border-b border-info/25 bg-info/10 px-3 py-2.5 text-[13px] leading-snug sm:items-center sm:px-5"
          >
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-info sm:mt-0" />
            <p className="min-w-0 flex-1 break-words">
              <b className="font-semibold text-info">Yönetim:</b> <span className="text-fg">{n.text}</span>
            </p>
            <button
              onClick={() => setNotices((l) => l.filter((x) => x.id !== n.id))}
              aria-label="Kapat"
              className="grid size-7 shrink-0 place-items-center rounded-md text-info/70 transition hover:bg-info/15 hover:text-info"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line-soft px-3 sm:px-5">
          <button onClick={() => setLeftOpen(true)} className="grid size-9 place-items-center rounded-lg text-fg-2 hover:bg-panel-3 lg:hidden" aria-label="Kanallar">
            <Menu className="size-5" />
          </button>
          {boardActive && (
            <h2 className="flex min-w-0 items-center gap-2 font-semibold">
              <PenLine className="size-[18px] shrink-0 text-muted" />
              <span className="truncate">Beyaz tahta</span>
            </h2>
          )}
          {notesActive && (
            <h2 className="flex min-w-0 items-center gap-2 font-semibold">
              <NotebookPen className="size-[18px] shrink-0 text-muted" />
              <span className="truncate">Not defteri</span>
            </h2>
          )}
          {codeActive && (
            <h2 className="flex min-w-0 items-center gap-2 font-semibold">
              <Braces className="size-[18px] shrink-0 text-muted" />
              <span className="truncate">Kod editörü</span>
            </h2>
          )}
          {examActive && (
            <h2 className="flex min-w-0 items-center gap-2 font-semibold">
              <ClipboardCheck className="size-[18px] shrink-0 text-muted" />
              <span className="truncate">Deneme</span>
            </h2>
          )}
          {aiActive && (
            <h2 className="flex min-w-0 items-center gap-2 font-semibold">
              <Sparkles className="size-[18px] shrink-0 text-muted" />
              <span className="truncate">Asistan</span>
            </h2>
          )}
          {docActive && (
            <h2 className="flex min-w-0 items-center gap-2 font-semibold">
              <Presentation className="size-[18px] shrink-0 text-muted" />
              <span className="truncate">Ortak belge</span>
            </h2>
          )}
          {active && (
            <h2 className="flex min-w-0 items-center gap-2 font-semibold">
              {active.type === "text" ? <Hash className="size-[18px] shrink-0 text-muted" /> : <Volume2 className="size-[18px] shrink-0 text-muted" />}
              <span className="truncate">{active.name}</span>
            </h2>
          )}
          <div className="ml-auto flex items-center gap-2">
            {!room.connected && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-warn/10 px-2.5 py-1 text-[12px] text-warn">
                <WifiOff className="size-3.5" /> Yeniden bağlanılıyor
              </span>
            )}
            {examRunning && !examActive && (
              <button
                onClick={() => setActiveId(EXAM_ID)}
                className="inline-flex items-center gap-1.5 rounded-full border border-danger/40 bg-danger/10 px-2.5 py-1 font-mono text-[12px] text-danger"
                title="Deneme sürüyor: optik forma dön"
              >
                <ClipboardCheck className="size-3.5" /> {formatClock(Math.max(0, examInfo!.endsAt - now))}
              </button>
            )}
            {isMod && (
              <button
                onClick={openPollCreate}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-fg-2 hover:bg-panel-3 hover:text-fg"
                title="Hızlı anket başlat"
              >
                <BarChart3 className="size-4" />
                <span className="hidden sm:inline">Anket</span>
              </button>
            )}
            <span className="lg:hidden">{timer}</span>
            <button
              onClick={() => setRightOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-fg-2 hover:bg-panel-3 xl:hidden"
              aria-label="Pomodoro ve katılımcılar"
            >
              <Users className="size-4" />
              <span className="font-mono">{members.filter((m) => m.online).length}</span>
            </button>
          </div>
        </header>

        {warn && (
          <div
            className={cn(
              "flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 px-4 py-2 text-center text-[13px]",
              critical ? "bg-danger/15 text-[#ff8a9c]" : "bg-warn/10 text-warn",
            )}
          >
            <Clock className="hidden size-4 shrink-0 sm:block" />
            <span>Oda {formatClock(remaining)} sonra tüm mesaj ve dosyalarıyla birlikte silinecek.</span>
            <button
              onClick={() => setPassOpen(true)}
              className="pass-btn pass-shine ml-1 inline-flex h-7 shrink-0 items-center gap-1 rounded-lg pl-1 pr-2.5 text-[12.5px]"
            >
              <PassMark id="pm-strip" className="size-5" /> 2 saat uzat
            </button>
          </div>
        )}

        {/* Hızlı anket: hangi araç açık olursa olsun başlığın altında, sağ üstte durur */}
        {poll.poll && (
          <div className="relative z-30 h-0">
            <div className="absolute right-3 top-3 flex w-[min(23rem,calc(100%-1.5rem))] sm:right-5">
              <PollCard
                poll={poll.poll}
                myVote={poll.myVote}
                voters={poll.voters}
                isMod={isMod}
                now={now}
                onVote={poll.vote}
                onEnd={poll.end}
                onClear={poll.clear}
              />
            </div>
          </div>
        )}

        {notesActive ? (
          <NotesStage
            roomId={roomId}
            roomName={snapshot.room.name}
            token={token}
            me={me}
            call={room.call}
            emit={room.emit}
            subscribe={room.subscribe}
            connected={room.connected}
            snapshotAt={room.snapshot?.serverNow}
            uploadMaxMb={snapshot.uploadMaxMb}
            toast={toast}
            confirm={(c) => setConfirm(c)}
          />
        ) : codeActive ? (
          <CodeStage
            me={me}
            members={members}
            call={room.call}
            emit={room.emit}
            subscribe={room.subscribe}
            toast={toast}
            confirm={(c) => setConfirm(c)}
            onAskAi={
              room.ai?.available && room.ai.enabled && !examRunning
                ? (question) => {
                    setAiDraft((d) => ({ text: question, seq: (d?.seq ?? 0) + 1 }));
                    setActiveId(AI_ID);
                  }
                : undefined
            }
          />
        ) : examActive ? (
          <ExamStage
            roomId={roomId}
            token={token}
            exam={exam}
            me={me}
            now={now}
            docOpen={!!room.doc}
            roomEndsAt={snapshot.room.expiresAt}
            onOpenDoc={() => setActiveId(DOC_ID)}
            confirm={(c) => setConfirm(c)}
            toast={toast}
          />
        ) : aiActive && room.ai ? (
          <AiAssistant
            roomId={roomId}
            token={token}
            ai={room.ai}
            draft={aiDraft}
            onDraftUsed={() => setAiDraft(null)}
            examRunning={examRunning}
            me={me}
            members={members}
            textChannels={textChannels}
            onShare={async (channelId, content) => fail(await room.call("message:send", { channelId, content }))}
            toast={toast}
            onToggle={async (off) => {
              if (fail(await room.call("ai:toggle", { off })))
                toast(off ? "Asistan bu odada kapatıldı." : "Asistan yeniden açıldı.", "ok");
            }}
          />
        ) : docActive ? (
          <DocStage
            doc={room.doc}
            board={board}
            me={me}
            members={members}
            call={room.call}
            toast={toast}
            pdfs={sharedPdfs}
            onPresent={actions.present}
            onGoChat={() => setActiveId(textChannels[0]?.id ?? null)}
            onClearRequest={(p, d) =>
              setConfirm({
                title: `Belgenin ${p + 1}. sayfasındaki çizimler silinsin mi?`,
                text: "Bu sayfanın üstüne çizilen her şey herkes için silinir. Belgenin kendisi değişmez.",
                label: "Çizimleri temizle",
                run: () => void board.clear(p, d),
              })
            }
          />
        ) : boardActive ? (
          <Whiteboard
            board={board}
            me={me}
            members={members}
            onClearRequest={(p) =>
              setConfirm({
                title: `${p + 1}. sayfa temizlensin mi?`,
                text: "Bu sayfadaki tüm çizimler ve yazılar herkes için silinir. Bu işlem geri alınamaz.",
                label: "Sayfayı temizle",
                run: () => void board.clear(p),
              })
            }
          />
        ) : active?.type === "text" ? (
          <ChatView
            key={active.id}
            roomId={roomId}
            token={token}
            channel={active}
            messages={activeMessages}
            me={me}
            members={members}
            uploadMaxMb={snapshot.uploadMaxMb}
            onSend={(content, attachmentId) => actions.send(active.id, content, attachmentId)}
            onDelete={actions.deleteMessage}
            onReport={setReporting}
            onPresent={actions.present}
          />
        ) : active ? (
          <VoiceStage
            channel={active}
            members={members}
            me={me}
            voiceStates={room.voice}
            voice={voice}
            onModMute={actions.voiceMute}
            onModRemove={actions.voiceRemove}
          />
        ) : null}
      </main>

      {/* Sağ: Pomodoro + katılımcılar */}
      <aside className="hidden w-[320px] shrink-0 border-l border-line-soft bg-panel xl:block">{rightbar}</aside>
      <Drawer open={rightOpen} side="right" onClose={() => setRightOpen(false)}>
        {rightbar}
      </Drawer>

      <InviteDialog open={invite} onClose={() => setInvite(false)} roomId={roomId} locked={snapshot.room.locked} />
      <AddChannelDialog
        open={addType !== null}
        initialType={addType ?? "text"}
        onClose={() => setAddType(null)}
        onCreate={actions.createChannel}
      />
      <ReportDialog
        open={reporting !== null}
        onClose={() => setReporting(null)}
        onSubmit={(reason) => actions.report(reporting!, reason)}
      />
      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm?.title ?? ""}
        text={confirm?.text ?? ""}
        confirmLabel={confirm?.label ?? ""}
        onConfirm={() => confirm?.run()}
      />
      <ModCelebration open={celebrate} onClose={() => setCelebrate(false)} />
      <PollCreateModal open={pollCreate} onClose={() => setPollCreate(false)} onCreate={poll.create} />
      <PassDialog open={passOpen} onClose={() => setPassOpen(false)} roomId={roomId} remaining={remaining} call={room.call} toast={toast} />
      <PassCelebration event={room.extended} meName={me.nickname} />
    </div>
  );
}

function ChannelSection({
  title,
  list,
  icon: Icon,
  active,
  isMod,
  onSelect,
  onAdd,
  onDelete,
  renderExtra,
}: {
  title: string;
  list: Channel[];
  icon: typeof Hash;
  active?: Channel;
  isMod: boolean;
  onSelect: (c: Channel) => void;
  onAdd: () => void;
  onDelete: (c: Channel) => void;
  renderExtra?: (c: Channel) => React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between px-2 pb-1">
        <p className="text-[10.5px] font-semibold uppercase tracking-wider text-faint">{title}</p>
        {isMod && (
          <button onClick={onAdd} title="Kanal ekle" aria-label={`${title}: kanal ekle`} className="grid size-6 place-items-center rounded-md text-muted hover:bg-panel-3 hover:text-fg">
            <Plus className="size-3.5" />
          </button>
        )}
      </div>
      <ul className="space-y-0.5">
        {list.map((c) => {
          const on = active?.id === c.id;
          return (
            <li key={c.id} className="group relative">
              <button
                onClick={() => onSelect(c)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2 py-[7px] text-left text-[14px] transition",
                  on ? "bg-panel-3 text-fg" : "text-muted hover:bg-panel-3/50 hover:text-fg-2",
                )}
              >
                <Icon className={cn("size-4 shrink-0", on ? "text-focus" : "")} />
                <span className="truncate pr-6">{c.name}</span>
              </button>
              {isMod && (
                <button
                  onClick={() => onDelete(c)}
                  title="Kanalı sil"
                  aria-label={`${c.name} kanalını sil`}
                  className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-faint opacity-0 transition hover:text-danger group-hover:opacity-100 focus:opacity-100 max-lg:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
              {renderExtra?.(c)}
            </li>
          );
        })}
        {list.length === 0 && <li className="px-2 py-1.5 text-[12.5px] text-faint">Henüz kanal yok</li>}
      </ul>
    </div>
  );
}

/** Kenar çubuğunda bir sesli kanalın altında, o an kanalda olanlar. */
function VoiceRoster({ channel, states, members, meId }: { channel: Channel; states: VoiceState[]; members: Member[]; meId: string }) {
  const inside = states.filter((v) => v.channelId === channel.id);
  if (inside.length === 0) return null;
  const byId = new Map(members.map((m) => [m.id, m]));
  return (
    <ul className="mb-1 ml-[26px] mt-0.5 space-y-0.5">
      {inside.map((v) => {
        const m = byId.get(v.memberId);
        if (!m) return null;
        return (
          <li key={v.memberId} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px] text-fg-2">
            <Avatar id={m.id} name={m.nickname} size={20} />
            <span className={cn("min-w-0 flex-1 truncate", m.id === meId && "text-fg")}>{m.nickname}</span>
            {v.screen && <MonitorUp className="size-3.5 shrink-0 text-break" aria-label="Ekran paylaşıyor" />}
            {v.camera && <Video className="size-3.5 shrink-0 text-muted" aria-label="Kamera açık" />}
            {v.deafened ? (
              <HeadphoneOff className="size-3.5 shrink-0 text-danger/80" aria-label="Sağırlaştırılmış" />
            ) : (
              v.muted && <MicOff className="size-3.5 shrink-0 text-danger/80" aria-label="Mikrofon kapalı" />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Sese bağlıyken, hangi kanalda olursan ol altta görünen kısa kontrol çubuğu. */
function VoiceBar({ voice, channel, onOpen }: { voice: VoiceController; channel?: Channel; onOpen: () => void }) {
  const live = voice.status === "connected";
  const btn = "grid size-8 place-items-center rounded-lg transition hover:bg-panel-3";
  return (
    <div className="border-t border-line-soft p-3">
      <div className="flex items-center gap-2">
        <Signal className={cn("size-4 shrink-0", live ? "text-break" : "animate-pulse text-warn")} />
        <button onClick={onOpen} className="min-w-0 flex-1 text-left">
          <p className={cn("text-[12.5px] font-semibold", live ? "text-break" : "text-warn")}>
            {voice.status === "connecting" ? "Bağlanılıyor…" : voice.status === "reconnecting" ? "Yeniden bağlanılıyor…" : "Sese bağlı"}
          </p>
          <p className="truncate text-[12px] text-muted hover:text-fg-2">{channel?.name ?? "Sesli kanal"}</p>
        </button>
        <button onClick={voice.toggleMic} className={cn(btn, voice.micOn ? "text-fg-2" : "text-danger")} aria-label={voice.micOn ? "Mikrofonu kapat" : "Mikrofonu aç"} title={voice.micOn ? "Mikrofonu kapat" : "Mikrofonu aç"}>
          {voice.micOn ? <Mic className="size-4" /> : <MicOff className="size-4" />}
        </button>
        <button onClick={voice.toggleDeafen} className={cn(btn, voice.deafened ? "text-danger" : "text-fg-2")} aria-label={voice.deafened ? "Sağırlaştırmayı kapat" : "Sağırlaştır"} title={voice.deafened ? "Sağırlaştırmayı kapat" : "Sağırlaştır"}>
          {voice.deafened ? <HeadphoneOff className="size-4" /> : <Headphones className="size-4" />}
        </button>
        <button onClick={voice.leave} className={cn(btn, "text-fg-2 hover:bg-danger/10 hover:text-danger")} aria-label="Sesli kanaldan ayrıl" title="Sesli kanaldan ayrıl">
          <PhoneOff className="size-4" />
        </button>
      </div>
    </div>
  );
}

function Drawer({ open, side, onClose, children }: { open: boolean; side: "left" | "right"; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className={cn("fixed inset-0 z-40", side === "left" ? "lg:hidden" : "xl:hidden", !open && "pointer-events-none")}>
      <div className={cn("absolute inset-0 bg-black/60 transition-opacity", open ? "opacity-100" : "opacity-0")} onClick={onClose} />
      <div
        className={cn(
          "absolute inset-y-0 w-[min(320px,88vw)] bg-panel shadow-2xl transition-transform duration-200",
          side === "left" ? "left-0 border-r border-line-soft" : "right-0 border-l border-line-soft",
          open ? "translate-x-0" : side === "left" ? "-translate-x-full" : "translate-x-full",
        )}
      >
        {children}
      </div>
    </div>
  );
}
