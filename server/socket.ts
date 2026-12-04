import fs from "node:fs/promises";
import path from "node:path";
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { config, reportsDir } from "./config";
import { exec, one } from "./db";
import { logActivity, type LogEntry } from "./logs";
import { presence } from "./presence";
import { applyPomodoro, clearPomodoro, setPomodoroBroadcast, type PomodoroAction } from "./pomodoro";
import {
  countChannels,
  createChannel,
  deleteChannel,
  deleteMessage,
  getAttachment,
  getChannel,
  getMember,
  getMessage,
  getRoom,
  insertMessage,
  isBanned,
  kickMember,
  listBans,
  unban,
  listChannels,
  listExpiredRooms,
  listMembers,
  listMessages,
  markEmpty,
  markOccupied,
  memberByToken,
  setLocked,
  purgeRoom,
  removeMember,
  toPomodoro,
  toRoomInfo,
  setRole,
  type MemberRow,
} from "./rooms";
import {
  BoardError,
  addItem,
  addPage,
  boardMeta,
  clearPage,
  deleteItems,
  getBoard,
  getDoc,
  sanitizeItem,
  setBoardLocked,
  setDoc,
  setDocPage,
} from "./board";
import { dropAiRoom, getAiState, setAiBroadcast, setAiOff } from "./ai";
import {
  ExamError,
  approveAll,
  createExam,
  discardExam,
  endExam,
  endExpiredExams,
  examParticipants,
  examView,
  getExamRow,
  publishExam,
  saveAnswer,
  setKey,
  setScore,
  startAiGrading,
  submitExam,
  setAiConsent,
} from "./exam";
import { NoteError, addNote, deleteNote, listNotes, moveNote, updateNote } from "./notes";
import { CodeError, codeSync, codeUpdate, setCodeBroadcast, setCodeLock } from "./code";
import { PollError, clearPoll, createPoll, dropPoll, endPoll, getPoll, myPollVote, pollView, pollVoters, setPollAutoEnd, votePoll } from "./poll";
import type { CodeSyncReply } from "../lib/shared/code";
import { createVoiceToken, deleteAllVoice, deleteVoiceChannel, muteMicrophone, removeFromVoice, screenSharers, stopScreenShare, voice } from "./voice";
import { activeBan, banKey, banMessage } from "./bans";
import { adminOps } from "./admin";
import { PassError, redeemPass } from "./pass";
import { maintenanceHooks, memberMayStay, publicMaintenance } from "./maintenance";
import { RateLimiter, cleanLine, cleanText, newId, clientIp } from "./util";
import { type NoteBlock, EMPTY_ROOM_GRACE_MS, LIMITS, canModerate, type Ack, type ChannelType, type Role, type RoomSnapshot, type RoomBan, type PollState, type BoardItem, type BoardState, type DocState, canDrawOnBoard, BOARD_MAX_PAGES, DOC_MAX_PAGES, type VoiceJoinInfo, type VoiceState, type RoomExtended, type AdminNotice, SCREEN_SHARE_MAX_PER_ROOM } from "../lib/shared/types";

interface SocketData {
  roomId: string;
  memberId: string;
  ip: string;
  port: number | null;
  userAgent: string | null;
}

type S = Socket<any, any, any, SocketData>;

const R = (roomId: string) => `room:${roomId}`;
const M = (memberId: string) => `member:${memberId}`;

const msgLimiter = new RateLimiter(8, 5_000);
const actionLimiter = new RateLimiter(20, 10_000);
/** Not defteri: yazarken her ~0,7 sn'de bir kayıt gider, bu yüzden daha geniş */
const notesLimiter = new RateLimiter(60, 10_000);
const voiceLimiter = new RateLimiter(40, 10_000);
const boardLimiter = new RateLimiter(120, 10_000);
const draftLimiter = new RateLimiter(600, 10_000);
const codeLimiter = new RateLimiter(300, 10_000);
setInterval(() => [msgLimiter, actionLimiter, voiceLimiter, boardLimiter, draftLimiter, codeLimiter, notesLimiter].forEach((l) => l.sweep()), 60_000).unref();

class UserError extends Error {}

/**
 * Ekran paylaşımı sırası: paylaşım başlamadan önce yer ayrılır (iki kişi aynı anda basarsa ikisi birden
 * geçmesin diye). Ayrılan yer 20 sn içinde paylaşım başlamazsa boşa çıkar.
 */
const screenHolds = new Map<string, Map<string, number>>();
const SCREEN_HOLD_MS = 20_000;
const SCREEN_LIMIT_TEXT = `Bu odada aynı anda en fazla ${SCREEN_SHARE_MAX_PER_ROOM} kişi ekran paylaşabilir. Biri paylaşımı bitirince tekrar dene.`;
/** Benim dışımda ekran paylaşan ya da paylaşmak için yer ayırmış kişi sayısı */
function screenBusy(roomId: string, memberId: string) {
  const busy = screenSharers(roomId);
  const holds = screenHolds.get(roomId);
  const now = Date.now();
  for (const [id, until] of holds ?? []) {
    if (until < now) holds!.delete(id);
    else busy.add(id);
  }
  busy.delete(memberId);
  return busy.size;
}

/** Sahnedeki belge kimliği önbelleği: her çizim taslağında veritabanına gitmemek için. */
const stageDoc = new Map<string, string | null>();
async function openDocId(roomId: string) {
  if (!stageDoc.has(roomId)) stageDoc.set(roomId, (await getDoc(roomId))?.attachmentId ?? null);
  return stageDoc.get(roomId)!;
}

export function attachSocket(server: HttpServer) {
  const io = new Server<any, any, any, SocketData>(server, {
    path: "/socket.io",
    maxHttpBufferSize: 64 * 1024,
    // Next.js HMR websocket bağlantılarını kapatmasın
    destroyUpgrade: false,
    cors: config.dev ? { origin: true } : undefined,
  });

  setPomodoroBroadcast((roomId, state) => io.to(R(roomId)).emit("pomodoro:update", state));
  setAiBroadcast((roomId, event, payload) => io.to(R(roomId)).emit(event, payload));
  setCodeBroadcast((roomId, update) => io.to(R(roomId)).emit("code:update", update));

  /** Anketi herkese (yalnızca sayılar), kimin ne dediğini sahip ve moderatörlere gönderir */
  const broadcastPoll = async (roomId: string) => {
    const p = getPoll(roomId);
    io.to(R(roomId)).emit("poll:update", p ? pollView(p) : null);
    if (!p) return;
    const voters = pollVoters(p);
    for (const m of await listMembers(roomId)) if (m.online && canModerate(m.role)) io.to(M(m.id)).emit("poll:voters", voters);
  };
  setPollAutoEnd((roomId) => void broadcastPoll(roomId));

  const broadcastMembers = async (roomId: string) =>
    io.to(R(roomId)).emit("members:update", await listMembers(roomId));
  const broadcastVoice = (roomId: string) => io.to(R(roomId)).emit("voice:update", voice.list(roomId));

  /** Deneme değişti: istemciler kendi görünümlerini (role göre) yeniden ister. Saniyede en fazla bir kez. */
  const examTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const examChanged = (roomId: string, now = false) => {
    if (now) {
      clearTimeout(examTimers.get(roomId));
      examTimers.delete(roomId);
      io.to(R(roomId)).emit("exam:changed");
      return;
    }
    if (examTimers.has(roomId)) return;
    examTimers.set(
      roomId,
      setTimeout(() => {
        examTimers.delete(roomId);
        io.to(R(roomId)).emit("exam:changed");
      }, 1000),
    );
  };

  // ---------- Kimlik doğrulama ----------
  io.use(async (socket, next) => {
    try {
      const { roomId, token } = (socket.handshake.auth ?? {}) as { roomId?: string; token?: string };
      if (typeof roomId !== "string" || typeof token !== "string") return next(new Error("unauthorized"));
      const room = await getRoom(roomId);
      if (!room) return next(new Error("room_not_found"));
      const member = await memberByToken(token);
      if (!member || member.room_id !== room.id) return next(new Error("unauthorized"));
      const ip = clientIp(socket.handshake.address, socket.handshake.headers);
      // Yasaklanarak çıkarıldıysa "kicked", yalnızca çıkarıldıysa (tekrar katılabilir) "removed"
      if (member.kicked) return next(new Error((await isBanned(room.id, ip)) ? "kicked" : "removed"));

      const ban = await activeBan(ip);
      if (ban) {
        const err = new Error("banned") as Error & { data?: unknown };
        err.data = { message: banMessage(ban) };
        return next(err);
      }
      // Yasaklı IP'den bağlanan üyeler de giremez; ama oda sahibi ve moderatörler aynı ağda (okul, ev)
      // olabilecekleri için yasaktan etkilenmez (yoksa kendi odalarından düşerlerdi)
      if (member.role === "member" && (await isBanned(room.id, ip))) return next(new Error("kicked"));
      // Bakımda yalnızca bakımdan önce odada olanlar (oturumu süren) bağlanabilir
      if (!(await memberMayStay(token))) return next(new Error("maintenance"));
      if (!presence.isOnline(room.id, member.id) && presence.count(room.id) >= config.roomMaxMembers)
        return next(new Error("room_full"));

      socket.data = {
        roomId: room.id,
        memberId: member.id,
        ip,
        port: (socket.request.socket.remotePort as number | undefined) ?? null,
        userAgent: (socket.handshake.headers["user-agent"] as string | undefined) ?? null,
      };
      next();
    } catch (err) {
      console.error("[socket auth]", err);
      next(new Error("server_error"));
    }
  });

  io.on("connection", async (socket: S) => {
    const { roomId, memberId } = socket.data;
    const log = (e: Omit<LogEntry, "ip" | "port" | "userAgent" | "roomId">) =>
      logActivity({ ...e, roomId, ip: socket.data.ip, port: socket.data.port, userAgent: socket.data.userAgent });

    /** Her işlemde üyeyi ve odayı yeniden okur: rol değişiklikleri ve atılmalar anında geçerli olur. */
    const ctx = async () => {
      const [room, me] = await Promise.all([getRoom(roomId), getMember(memberId)]);
      if (!room) throw new UserError("Oda süresi doldu.");
      if (!me || me.kicked) throw new UserError("Bu odada değilsin.");
      return { room, me };
    };

    const requireMod = (me: MemberRow) => {
      if (!canModerate(me.role)) throw new UserError("Bu işlem için yetkin yok.");
    };

    /** Olay işleyicisi sarmalayıcı: hız sınırı, hata yakalama ve ack. */
    function on<P, T>(event: string, limiter: RateLimiter, fn: (p: P) => Promise<T>) {
      socket.on(event, async (payload: P, ack?: Ack<T>) => {
        const reply = typeof ack === "function" ? ack : () => {};
        if (!limiter.allow(memberId)) return reply({ ok: false, error: "Çok hızlı gidiyorsun, biraz yavaşla." });
        try {
          const data = await fn(payload ?? ({} as P));
          reply({ ok: true, data });
        } catch (err) {
          if (err instanceof UserError || err instanceof BoardError || err instanceof ExamError || err instanceof PassError || err instanceof NoteError || err instanceof CodeError || err instanceof PollError) return reply({ ok: false, error: err.message });
          console.error(`[socket ${event}]`, err);
          reply({ ok: false, error: "Sunucuda bir hata oluştu." });
        }
      });
    }

    try {
      const { room, me } = await ctx();
      socket.join([R(roomId), M(memberId)]);
      const wasEmpty = presence.count(roomId) === 0;
      const cameOnline = presence.add(roomId, memberId, socket.id);
      if (wasEmpty) await markOccupied(roomId);
      void log({ event: "connect", memberId, nickname: me.nickname });

      const snapshot: RoomSnapshot = {
        room: toRoomInfo(room),
        me: { id: me.id, nickname: me.nickname, role: me.role, online: true },
        channels: await listChannels(roomId),
        members: await listMembers(roomId),
        pomodoro: toPomodoro(room),
        voice: voice.list(roomId),
        doc: await getDoc(roomId),
        ai: await getAiState(roomId),
        serverNow: Date.now(),
        maxMembers: config.roomMaxMembers,
        uploadMaxMb: config.uploadMaxMb,
      };
      socket.emit("room:snapshot", snapshot);
      const maint = publicMaintenance();
      if (maint) socket.emit("site:maintenance", maint);
      if (cameOnline) void broadcastMembers(roomId);
    } catch (err) {
      socket.emit("room:error", err instanceof UserError ? err.message : "Sunucuda bir hata oluştu.");
      socket.disconnect(true);
      return;
    }

    // ---------- Mesajlar ----------

    on<{ channelId: string }, unknown>("channel:history", actionLimiter, async ({ channelId }) => {
      await ctx();
      const ch = await getChannel(roomId, String(channelId));
      if (!ch || ch.type !== "text") throw new UserError("Kanal bulunamadı.");
      return listMessages(ch.id);
    });

    on<{ channelId: string; content?: string; attachmentId?: string }, unknown>(
      "message:send",
      msgLimiter,
      async ({ channelId, content, attachmentId }) => {
        const { me } = await ctx();
        const ch = await getChannel(roomId, String(channelId));
        if (!ch || ch.type !== "text") throw new UserError("Kanal bulunamadı.");
        const text = cleanText(content, LIMITS.message);

        let att = null;
        if (attachmentId) {
          att = await getAttachment(String(attachmentId));
          if (!att || att.room_id !== roomId || att.member_id !== me.id || att.used) throw new UserError("Dosya geçersiz.");
        }
        if (!text && !att) throw new UserError("Boş mesaj gönderilemez.");

        const msg = await insertMessage(roomId, ch.id, me, text, att ?? null);
        // Mesaj İÇERİĞİ loglanmaz; yalnızca künye ve varsa dosya parmak izi.
        void log({ event: "message", memberId, nickname: me.nickname, refId: msg.id, sha256: att?.sha256 ?? null, detail: `channel=${ch.id}` });
        io.to(R(roomId)).emit("message:new", msg);
        return msg;
      },
    );

    on<{ messageId: string }, null>("message:delete", actionLimiter, async ({ messageId }) => {
      const { me } = await ctx();
      const msg = await getMessage(roomId, String(messageId));
      if (!msg) throw new UserError("Mesaj bulunamadı.");
      if (msg.memberId !== me.id) {
        requireMod(me);
        const author = await getMember(msg.memberId);
        if (author?.role === "owner" && me.role !== "owner") throw new UserError("Oda sahibinin mesajını silemezsin.");
      }
      await deleteMessage(roomId, msg.id);
      // Sahnedeki belgenin mesajı silindiyse belge de sahneden kalkar
      if (msg.attachment && msg.attachment.id === (await openDocId(roomId))) {
        await setDoc(roomId, null, null);
        stageDoc.set(roomId, null);
        io.to(R(roomId)).emit("doc:state", null);
      }
      void log({ event: "message_delete", memberId, nickname: me.nickname, refId: msg.id });
      io.to(R(roomId)).emit("message:deleted", { channelId: msg.channelId, messageId: msg.id });
      return null;
    });

    on<{ messageId: string; reason: string }, null>("message:report", actionLimiter, async ({ messageId, reason }) => {
      const { room, me } = await ctx();
      const msg = await getMessage(roomId, String(messageId));
      if (!msg) throw new UserError("Mesaj bulunamadı.");
      if (msg.memberId === me.id) throw new UserError("Kendi mesajını bildiremezsin.");
      const why = cleanLine(reason, LIMITS.reportReason) || "Belirtilmedi";
      const author = await getMember(msg.memberId);
      const exists = await one("SELECT 1 FROM reports WHERE message_id = ? AND reporter_member_id = ?", [msg.id, me.id]);
      if (exists) throw new UserError("Bu mesajı zaten bildirdin.");

      // Bildirilen içerik, 30 dakikalık silmeden muaf olarak ayrı klasöre kopyalanır.
      const reportId = newId();
      let attPath: string | null = null;
      let attSha: string | null = null;
      let attMime: string | null = null;
      if (msg.attachment) {
        const a = await getAttachment(msg.attachment.id);
        if (a) {
          await fs.mkdir(reportsDir, { recursive: true });
          attPath = path.join(reportsDir, reportId + path.extname(a.storage_path));
          await fs.copyFile(a.storage_path, attPath);
          attSha = a.sha256;
          attMime = a.mime;
        }
      }
      await exec(
        `INSERT INTO reports (id, created_at, room_id, room_name, message_id, reason,
          reporter_member_id, reporter_nickname, reporter_ip,
          reported_member_id, reported_nickname, reported_ip,
          message_content, message_created_at, attachment_sha256, attachment_mime, attachment_path)
         VALUES (?, UTC_TIMESTAMP(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          reportId, roomId, room.name, msg.id, why,
          me.id, me.nickname, socket.data.ip,
          msg.memberId, msg.nickname, author?.ip ?? null,
          msg.content, msg.createdAt, attSha, attMime, attPath,
        ],
      );
      void log({ event: "report", memberId, nickname: me.nickname, refId: msg.id, sha256: attSha, detail: why });
      return null;
    });

    // ---------- Kanallar ----------

    on<{ name: string; type: ChannelType }, unknown>("channel:create", actionLimiter, async ({ name, type }) => {
      const { me } = await ctx();
      requireMod(me);
      if (type !== "text" && type !== "voice") throw new UserError("Geçersiz kanal türü.");
      const clean = cleanLine(name, LIMITS.channelName.max);
      if (clean.length < LIMITS.channelName.min) throw new UserError("Kanal adı boş olamaz.");
      if ((await countChannels(roomId)) >= LIMITS.channelsPerRoom)
        throw new UserError(`Bir odada en fazla ${LIMITS.channelsPerRoom} kanal olabilir.`);
      const ch = await createChannel(roomId, type === "text" ? clean.toLowerCase().replace(/\s+/g, "-") : clean, type);
      void log({ event: "channel_create", memberId, nickname: me.nickname, refId: ch.id, detail: `${type}:${ch.name}` });
      io.to(R(roomId)).emit("channel:created", ch);
      return ch;
    });

    on<{ channelId: string }, null>("channel:delete", actionLimiter, async ({ channelId }) => {
      const { me } = await ctx();
      requireMod(me);
      const ch = await getChannel(roomId, String(channelId));
      if (!ch) throw new UserError("Kanal bulunamadı.");
      if (ch.type === "text" && (await countChannels(roomId, "text")) <= 1)
        throw new UserError("Odada en az bir metin kanalı kalmalı.");
      await deleteChannel(roomId, ch.id);
      if (ch.type === "voice") {
        voice.clearChannel(roomId, ch.id);
        void deleteVoiceChannel(roomId, ch.id);
        broadcastVoice(roomId);
      }
      void log({ event: "channel_delete", memberId, nickname: me.nickname, refId: ch.id, detail: ch.name });
      io.to(R(roomId)).emit("channel:deleted", { channelId: ch.id });
      return null;
    });

    // ---------- Roller ve üyeler ----------

    on<{ memberId: string; role: Role }, null>("member:setRole", actionLimiter, async ({ memberId: targetId, role }) => {
      const { me } = await ctx();
      if (me.role !== "owner") throw new UserError("Rolleri yalnızca oda sahibi değiştirebilir.");
      if (role !== "mod" && role !== "member") throw new UserError("Geçersiz rol.");
      const target = await getMember(String(targetId));
      if (!target || target.room_id !== roomId || target.kicked) throw new UserError("Üye bulunamadı.");
      if (target.id === me.id) throw new UserError("Kendi rolünü değiştiremezsin.");
      await setRole(target.id, role);
      void log({ event: "role_change", memberId, nickname: me.nickname, refId: target.id, detail: `${target.nickname} -> ${role}` });
      io.to(M(target.id)).emit("me:role", role);
      await broadcastMembers(roomId);
      return null;
    });

    // ban: true → bu odaya bir daha giremez (yasak listesinden kaldırılana kadar); false → linkle geri gelebilir
    on<{ memberId: string; ban?: boolean }, null>("member:kick", actionLimiter, async ({ memberId: targetId, ban }) => {
      const banned = ban === true;
      const { me } = await ctx();
      requireMod(me);
      const target = await getMember(String(targetId));
      if (!target || target.room_id !== roomId || target.kicked) throw new UserError("Üye bulunamadı.");
      if (target.id === me.id) throw new UserError("Kendini atamazsın.");
      if (target.role === "owner") throw new UserError("Oda sahibi atılamaz.");
      if (target.role === "mod" && me.role !== "owner") throw new UserError("Moderatörleri yalnızca oda sahibi atabilir.");
      await kickMember(target, banned);
      const inVoice = voice.clear(roomId, target.id);
      if (inVoice) {
        void removeFromVoice(roomId, inVoice.channelId, target.id);
        broadcastVoice(roomId);
      }
      void log({
        event: "kick",
        memberId,
        nickname: me.nickname,
        refId: target.id,
        detail: `${target.nickname} ip=${target.ip}${banned ? " (yasaklandı)" : ""}`,
      });
      io.to(M(target.id)).emit("me:kicked", { banned });
      io.in(M(target.id)).disconnectSockets(true);
      await broadcastMembers(roomId);
      if (banned) io.to(R(roomId)).emit("bans:changed");
      return null;
    });

    // Yasak listesi: yalnızca sahip ve moderatörler
    on<Record<string, never>, RoomBan[]>("member:bans", actionLimiter, async () => {
      const { me } = await ctx();
      requireMod(me);
      return listBans(roomId);
    });

    on<{ id: string }, null>("member:unban", actionLimiter, async ({ id }) => {
      const { me } = await ctx();
      requireMod(me);
      const nick = await unban(roomId, String(id ?? ""));
      if (nick === null) throw new UserError("Bu yasak bulunamadı; zaten kaldırılmış olabilir.");
      void log({ event: "unban", memberId, nickname: me.nickname, detail: nick });
      io.to(R(roomId)).emit("bans:changed");
      return null;
    });

    // ---------- Hızlı anket ----------

    on<Record<string, never>, PollState>("poll:get", actionLimiter, async () => {
      const { me } = await ctx();
      const p = getPoll(roomId);
      return {
        poll: p ? pollView(p) : null,
        myVote: myPollVote(roomId, me.id),
        voters: p && canModerate(me.role) ? pollVoters(p) : null,
      };
    });

    on<Record<string, unknown>, null>("poll:create", actionLimiter, async (body) => {
      const { me } = await ctx();
      requireMod(me);
      const p = createPoll(roomId, { id: me.id, nickname: me.nickname }, body);
      void log({ event: "poll_create", memberId, nickname: me.nickname, refId: p.id, detail: `${p.question} [${p.options.join(" | ")}]`.slice(0, 255) });
      await broadcastPoll(roomId);
      return null;
    });

    on<{ pollId: string; option: number | null }, number | null>("poll:vote", boardLimiter, async ({ pollId, option }) => {
      const { me } = await ctx();
      const mine = votePoll(roomId, String(pollId), { id: me.id, nickname: me.nickname }, option);
      await broadcastPoll(roomId);
      return mine;
    });

    on<{ pollId: string }, null>("poll:end", actionLimiter, async ({ pollId }) => {
      const { me } = await ctx();
      requireMod(me);
      endPoll(roomId, String(pollId));
      await broadcastPoll(roomId);
      return null;
    });

    on<{ pollId: string }, null>("poll:clear", actionLimiter, async ({ pollId }) => {
      const { me } = await ctx();
      requireMod(me);
      clearPoll(roomId, String(pollId));
      await broadcastPoll(roomId);
      return null;
    });

    on<Record<string, never>, null>("room:leave", actionLimiter, async () => {
      const { me } = await ctx();
      if (me.role !== "owner") {
        await removeMember(me.id);
        io.in(M(me.id)).disconnectSockets(true);
      } else {
        socket.disconnect(true);
      }
      return null;
    });

    // ---------- Kilit ----------

    on<{ locked: boolean }, null>("room:lock", actionLimiter, async ({ locked }) => {
      const { me } = await ctx();
      if (me.role !== "owner") throw new UserError("Odayı yalnızca oda sahibi kilitleyebilir.");
      const value = locked === true;
      await setLocked(roomId, value);
      void log({ event: "room_lock", memberId, nickname: me.nickname, detail: value ? "locked" : "unlocked" });
      io.to(R(roomId)).emit("room:locked", value);
      return null;
    });

    // ---------- Oda Pass: odayı uzat ----------

    on<{ code: string }, { expiresAt: number; creditsLeft: number }>("room:extend", actionLimiter, async ({ code }) => {
      const { me } = await ctx();
      const r = await redeemPass({ code, roomId, memberId, nickname: me.nickname, ip: socket.data.ip });
      void log({ event: "room_extend", memberId, nickname: me.nickname, refId: r.passId, detail: `+${r.minutes} dk` });
      const payload: RoomExtended = { expiresAt: r.expiresAt, by: me.nickname, minutes: r.minutes };
      io.to(R(roomId)).emit("room:extended", payload);
      return { expiresAt: r.expiresAt, creditsLeft: r.creditsLeft };
    });

    // ---------- Sesli kanallar ----------

    const voiceChannel = async (channelId: unknown) => {
      const ch = await getChannel(roomId, String(channelId));
      if (!ch || ch.type !== "voice") throw new UserError("Sesli kanal bulunamadı.");
      return ch;
    };

    on<{ channelId: string }, VoiceJoinInfo>("voice:token", actionLimiter, async ({ channelId }) => {
      const { me } = await ctx();
      const ch = await voiceChannel(channelId);
      return { url: config.livekit.url, token: await createVoiceToken(roomId, ch.id, me.id, me.nickname) };
    });

    // Ekran paylaşımı başlamadan önce: odada yer var mı (aynı anda en fazla SCREEN_SHARE_MAX_PER_ROOM kişi)
    on<Record<string, never>, null>("voice:screenSlot", voiceLimiter, async () => {
      await ctx();
      if (screenBusy(roomId, memberId) >= SCREEN_SHARE_MAX_PER_ROOM) throw new UserError(SCREEN_LIMIT_TEXT);
      if (!screenHolds.has(roomId)) screenHolds.set(roomId, new Map());
      screenHolds.get(roomId)!.set(memberId, Date.now() + SCREEN_HOLD_MS);
      return null;
    });

    type VoicePayload = { channelId: string | null; muted?: boolean; deafened?: boolean; camera?: boolean; screen?: boolean };
    on<VoicePayload, null>("voice:state", voiceLimiter, async (p) => {
      const { me } = await ctx();
      if (!p.channelId) {
        const left = voice.clear(roomId, memberId, socket.id);
        if (left) {
          void log({ event: "voice_leave", memberId, nickname: me.nickname, refId: left.channelId });
          broadcastVoice(roomId);
        }
        return null;
      }
      const ch = await voiceChannel(p.channelId);
      const next: VoiceState = {
        memberId,
        channelId: ch.id,
        muted: p.muted === true,
        deafened: p.deafened === true,
        camera: p.camera === true,
        screen: p.screen === true,
      };
      const startsScreen = next.screen && !voice.list(roomId).some((v) => v.memberId === memberId && v.screen);
      if (startsScreen) {
        screenHolds.get(roomId)?.delete(memberId);
        // Sırayı atlayan (yer ayırmadan yayın açan) istemci: paylaşım sunucuda durdurulur
        if (screenBusy(roomId, memberId) >= SCREEN_SHARE_MAX_PER_ROOM) {
          next.screen = false;
          void stopScreenShare(roomId, ch.id, memberId);
          socket.emit("voice:screenDenied", SCREEN_LIMIT_TEXT);
        }
      }
      const prev = voice.set(roomId, socket.id, next);
      if (prev?.channelId !== ch.id) void log({ event: "voice_join", memberId, nickname: me.nickname, refId: ch.id, detail: ch.name });
      if (next.screen && !(prev?.channelId === ch.id && prev.screen))
        void log({ event: "screen_share", memberId, nickname: me.nickname, refId: ch.id });
      broadcastVoice(roomId);
      return null;
    });

    /** Moderatörün başka bir üyenin sesine müdahalesi: atma kurallarıyla aynı hiyerarşi. */
    const voiceTarget = async (targetId: unknown) => {
      const { me } = await ctx();
      requireMod(me);
      const target = await getMember(String(targetId));
      if (!target || target.room_id !== roomId) throw new UserError("Üye bulunamadı.");
      if (target.id === me.id) throw new UserError("Bunu kendine yapamazsın.");
      if (target.role === "owner") throw new UserError("Oda sahibine bu işlem yapılamaz.");
      if (target.role === "mod" && me.role !== "owner") throw new UserError("Moderatörlere yalnızca oda sahibi müdahale edebilir.");
      const state = voice.get(roomId, target.id);
      if (!state) throw new UserError(`${target.nickname} şu an sesli kanalda değil.`);
      return { me, target, state };
    };

    on<{ memberId: string }, null>("voice:mute", actionLimiter, async ({ memberId: targetId }) => {
      const { me, target, state } = await voiceTarget(targetId);
      if (!(await muteMicrophone(roomId, state.channelId, target.id))) throw new UserError("Mikrofonu zaten kapalı.");
      void log({ event: "voice_mod", memberId, nickname: me.nickname, refId: target.id, detail: `mute ${target.nickname}` });
      io.to(M(target.id)).emit("voice:mutedBy", me.nickname);
      return null;
    });

    on<{ memberId: string }, null>("voice:remove", actionLimiter, async ({ memberId: targetId }) => {
      const { me, target, state } = await voiceTarget(targetId);
      io.to(M(target.id)).emit("voice:removedBy", me.nickname);
      await removeFromVoice(roomId, state.channelId, target.id);
      voice.clear(roomId, target.id);
      void log({ event: "voice_mod", memberId, nickname: me.nickname, refId: target.id, detail: `remove ${target.nickname}` });
      broadcastVoice(roomId);
      return null;
    });

    // ---------- Beyaz tahta ----------

    const boardCtx = async () => {
      const c = await ctx();
      const meta = await boardMeta(roomId);
      return { ...c, ...meta, canDraw: canDrawOnBoard(c.me.role, meta.locked) };
    };
    const requireDraw = (canDraw: boolean) => {
      if (!canDraw) throw new UserError("Tahta kilitli: şu an yalnızca oda sahibi ve moderatörler çizebilir.");
    };

    on<Record<string, never>, BoardState>("board:state", actionLimiter, async () => {
      await ctx();
      return getBoard(roomId);
    });

    on<{ item: unknown }, BoardItem>("board:add", boardLimiter, async ({ item }) => {
      const { pages, canDraw } = await boardCtx();
      requireDraw(canDraw);
      const clean = sanitizeItem(item, memberId, pages, false, await openDocId(roomId));
      await addItem(roomId, clean);
      socket.to(R(roomId)).emit("board:added", clean);
      return clean;
    });

    on<{ ids: string[] }, string[]>("board:delete", boardLimiter, async ({ ids }) => {
      const { canDraw } = await boardCtx();
      requireDraw(canDraw);
      if (!Array.isArray(ids)) throw new UserError("Geçersiz istek.");
      const removed = await deleteItems(roomId, ids.map(String));
      if (removed.length) socket.to(R(roomId)).emit("board:deleted", removed);
      return removed;
    });

    on<{ page: number; doc?: string }, null>("board:clear", actionLimiter, async ({ page, doc }) => {
      const { me, pages } = await boardCtx();
      requireMod(me);
      const d = doc ? String(doc) : "";
      if (d && d !== (await openDocId(roomId))) throw new UserError("Bu belge artık sahnede değil.");
      const p = Number(page);
      if (!Number.isInteger(p) || p < 0 || p >= (d ? DOC_MAX_PAGES : pages)) throw new UserError("Geçersiz sayfa.");
      await clearPage(roomId, p, d);
      void log({ event: "board_clear", memberId, nickname: me.nickname, refId: d || null, detail: `page=${p + 1}` });
      io.to(R(roomId)).emit("board:cleared", { page: p, doc: d, by: me.nickname });
      return null;
    });

    on<Record<string, never>, number>("board:addPage", actionLimiter, async () => {
      const { canDraw, pages } = await boardCtx();
      requireDraw(canDraw);
      if (pages >= BOARD_MAX_PAGES) throw new UserError(`En fazla ${BOARD_MAX_PAGES} sayfa açılabilir.`);
      const n = await addPage(roomId);
      io.to(R(roomId)).emit("board:pages", n);
      return n;
    });

    on<{ locked: boolean }, null>("board:lock", actionLimiter, async ({ locked }) => {
      const { me } = await ctx();
      requireMod(me);
      await setBoardLocked(roomId, locked === true);
      void log({ event: "board_lock", memberId, nickname: me.nickname, detail: locked === true ? "locked" : "unlocked" });
      io.to(R(roomId)).emit("board:locked", locked === true);
      return null;
    });

    on<{ page: number }, null>("board:goto", actionLimiter, async ({ page }) => {
      const { me, pages } = await boardCtx();
      requireMod(me);
      const p = Number(page);
      if (!Number.isInteger(p) || p < 0 || p >= pages) throw new UserError("Geçersiz sayfa.");
      socket.to(R(roomId)).emit("board:goto", { page: p, by: me.nickname });
      return null;
    });

    // Çizim sürerken anlık önizleme ve imleçler: kaydedilmez, kaybolabilir (volatile)
    socket.on("board:draft", async (item: unknown) => {
      if (!draftLimiter.allow(memberId)) return;
      try {
        const clean = sanitizeItem(item, memberId, BOARD_MAX_PAGES, true, await openDocId(roomId));
        socket.to(R(roomId)).volatile.emit("board:draft", clean);
      } catch {
        /* geçersiz taslak sessizce yok sayılır */
      }
    });
    socket.on("board:cursor", (c: { page?: unknown; x?: unknown; y?: unknown; doc?: unknown } | null) => {
      if (!draftLimiter.allow(memberId)) return;
      if (c === null) return void socket.to(R(roomId)).volatile.emit("board:cursor", { memberId, gone: true });
      const page = Number(c?.page);
      const x = Number(c?.x);
      const y = Number(c?.y);
      if (![page, x, y].every(Number.isFinite)) return;
      const doc = typeof c?.doc === "string" ? c.doc.slice(0, 24) : "";
      socket.to(R(roomId)).volatile.emit("board:cursor", { memberId, doc, page, x: Math.round(x), y: Math.round(y) });
    });

    // ---------- Sahnedeki belge (ortak PDF) ----------

    const broadcastDoc = async () => {
      const d = await getDoc(roomId);
      stageDoc.set(roomId, d?.attachmentId ?? null);
      io.to(R(roomId)).emit("doc:state", d);
      return d;
    };
    /** Belgeyi yalnızca sunan kişi ya da sahip/moderatör yönetebilir. */
    const docControl = async () => {
      const { me } = await ctx();
      const d = await getDoc(roomId);
      if (!d) throw new UserError("Sahnede açık bir belge yok.");
      if (d.presenterId !== me.id && !canModerate(me.role))
        throw new UserError("Belgeyi yalnızca sunan kişi ya da bir moderatör yönetebilir.");
      return { me, d };
    };

    on<{ attachmentId: string }, DocState | null>("doc:open", actionLimiter, async ({ attachmentId }) => {
      const { me } = await ctx();
      const a = await getAttachment(String(attachmentId));
      if (!a || a.room_id !== roomId || !a.used) throw new UserError("Dosya bulunamadı.");
      if (a.kind !== "pdf") throw new UserError("Sahnede yalnızca PDF açılabilir.");
      const cur = await getDoc(roomId);
      if (cur && cur.presenterId !== me.id && !canModerate(me.role))
        throw new UserError("Sahnede başka bir belge açık. Yalnızca sunan kişi ya da bir moderatör değiştirebilir.");
      await setDoc(roomId, a.id, me.id);
      void log({ event: "doc_open", memberId, nickname: me.nickname, refId: a.id, sha256: a.sha256 });
      return broadcastDoc();
    });

    on<{ page: number }, null>("doc:page", boardLimiter, async ({ page }) => {
      await docControl();
      const p = Number(page);
      if (!Number.isInteger(p) || p < 0 || p >= DOC_MAX_PAGES) throw new UserError("Geçersiz sayfa.");
      await setDocPage(roomId, p);
      await broadcastDoc();
      return null;
    });

    on<Record<string, never>, null>("doc:close", actionLimiter, async () => {
      const { me, d } = await docControl();
      await setDoc(roomId, null, null);
      void log({ event: "doc_close", memberId, nickname: me.nickname, refId: d.attachmentId });
      await broadcastDoc();
      return null;
    });

    on<Record<string, never>, null>("doc:takeover", actionLimiter, async () => {
      const { me } = await ctx();
      requireMod(me);
      const d = await getDoc(roomId);
      if (!d) throw new UserError("Sahnede açık bir belge yok.");
      await exec("UPDATE rooms SET doc_presenter = ? WHERE id = ?", [me.id, roomId]);
      await broadcastDoc();
      return null;
    });

    // ---------- Deneme sınavı ----------

    on<Record<string, never>, unknown>("exam:get", actionLimiter, async () => {
      const { me } = await ctx();
      const members = await listMembers(roomId);
      return examView(roomId, me, members);
    });

    on<Record<string, unknown>, null>("exam:create", actionLimiter, async (body) => {
      const { me } = await ctx();
      requireMod(me);
      const id = await createExam(roomId, me.id, body);
      void log({ event: "exam_start", memberId, nickname: me.nickname, refId: id, detail: `${(body.questions as unknown[])?.length ?? 0} soru, ${body.durationMin} dk` });
      examChanged(roomId, true);
      return null;
    });

    on<{ q: number; choice?: string | null; text?: string; attachmentId?: string | null }, null>("exam:answer", boardLimiter, async (body) => {
      await ctx();
      await saveAnswer(roomId, memberId, body);
      examChanged(roomId);
      return null;
    });

    // Klasik cevapların yapay zekâya (yurt dışı) gönderilmesine onay / onayı geri alma. Kanıt olarak loglanır.
    on<{ on: boolean; adult?: boolean }, null>("exam:aiConsent", actionLimiter, async (body) => {
      const { me } = await ctx();
      const on = body?.on === true;
      if (on && body.adult !== true) throw new ExamError("Yapay zekâ puanlaması yalnızca 18 yaşından büyükler içindir.");
      if (await setAiConsent(roomId, memberId, on)) {
        void log({
          event: "ai_consent",
          memberId,
          nickname: me.nickname,
          detail: on ? "deneme: 18+ ve klasik cevapların yurt dışına (Gemini) aktarım onayı" : "deneme: yurt dışı aktarım onayı geri alındı",
        });
        examChanged(roomId);
      }
      return null;
    });

    on<Record<string, never>, null>("exam:submit", actionLimiter, async () => {
      await ctx();
      await submitExam(roomId, memberId);
      examChanged(roomId, true);
      return null;
    });

    on<Record<string, never>, null>("exam:end", actionLimiter, async () => {
      const { me } = await ctx();
      requireMod(me);
      const id = await endExam(roomId);
      void log({ event: "exam_end", memberId, nickname: me.nickname, refId: id, detail: "moderatör bitirdi" });
      examChanged(roomId, true);
      return null;
    });

    on<{ key: (string | null)[] }, null>("exam:key", actionLimiter, async ({ key }) => {
      const { me } = await ctx();
      requireMod(me);
      await setKey(roomId, key);
      examChanged(roomId, true);
      return null;
    });

    on<Record<string, never>, number>("exam:aiGrade", actionLimiter, async () => {
      const { me } = await ctx();
      requireMod(me);
      const n = await startAiGrading(roomId, () => examChanged(roomId));
      void log({ event: "exam_grade", memberId, nickname: me.nickname, detail: `${n} klasik cevap asistana gönderildi` });
      return n;
    });

    on<{ memberId: string; q: number; score: number | null }, null>("exam:score", boardLimiter, async (body) => {
      const { me } = await ctx();
      requireMod(me);
      await setScore(roomId, body);
      examChanged(roomId);
      return null;
    });

    on<{ q: number | null }, number>("exam:approve", actionLimiter, async ({ q }) => {
      const { me } = await ctx();
      requireMod(me);
      const n = await approveAll(roomId, q === null || q === undefined ? null : Number(q));
      examChanged(roomId, true);
      return n;
    });

    on<{ hideNames: boolean }, null>("exam:publish", actionLimiter, async ({ hideNames }) => {
      const { me } = await ctx();
      requireMod(me);
      await publishExam(roomId, hideNames === true, await examParticipants(roomId));
      void log({ event: "exam_publish", memberId, nickname: me.nickname, detail: hideNames ? "isimler gizli" : "isimler açık" });
      examChanged(roomId, true);
      return null;
    });

    on<Record<string, never>, null>("exam:discard", actionLimiter, async () => {
      const { me } = await ctx();
      requireMod(me);
      const ex = await getExamRow(roomId);
      if (ex?.status === "running") throw new UserError("Süren bir deneme silinemez; önce bitir.");
      await discardExam(roomId);
      examChanged(roomId, true);
      return null;
    });

    // ---------- Yapay zekâ asistanı ----------

    on<{ off: boolean }, null>("ai:toggle", actionLimiter, async ({ off }) => {
      const { me } = await ctx();
      requireMod(me);
      await setAiOff(roomId, off === true);
      void log({ event: "ai_toggle", memberId, nickname: me.nickname, detail: off === true ? "off" : "on" });
      return null;
    });

    // ---------- Ortak not defteri ----------

    on<Record<string, never>, NoteBlock[]>("notes:list", actionLimiter, async () => {
      await ctx();
      return listNotes(roomId);
    });

    on<Record<string, unknown>, NoteBlock>("notes:add", notesLimiter, async (p) => {
      const { me } = await ctx();
      const block = await addNote(roomId, me, p);
      socket.to(R(roomId)).emit("notes:upsert", [block]);
      void log({ event: "note_add", memberId, nickname: me.nickname, refId: block.id, detail: block.kind });
      return block;
    });

    on<Record<string, unknown>, NoteBlock>("notes:update", notesLimiter, async (p) => {
      const { me } = await ctx();
      const block = await updateNote(roomId, me, p);
      socket.to(R(roomId)).emit("notes:upsert", [block]);
      return block;
    });

    on<{ id: string }, string | null>("notes:delete", actionLimiter, async ({ id }) => {
      const { me } = await ctx();
      const removed = await deleteNote(roomId, me, id);
      if (removed) {
        socket.to(R(roomId)).emit("notes:deleted", removed);
        void log({ event: "note_delete", memberId, nickname: me.nickname, refId: removed });
      }
      return removed;
    });

    on<{ id: string; dir: number }, NoteBlock[]>("notes:move", actionLimiter, async ({ id, dir }) => {
      await ctx();
      const changed = await moveNote(roomId, id, dir);
      if (changed.length) socket.to(R(roomId)).emit("notes:upsert", changed);
      return changed;
    });

    // Kim hangi bölümü düzenliyor (yalnızca gösterge; kaybolabilir)
    socket.on("notes:editing", (p: { id?: unknown }) => {
      const id = typeof p?.id === "string" ? p.id.slice(0, 24) : null;
      void getMember(memberId).then((me) => {
        if (me && !me.kicked) socket.to(R(roomId)).volatile.emit("notes:editing", { memberId, nickname: me.nickname, id });
      });
    });

    // ---------- Ortak kod editörü (Yjs; kod herkesin kendi tarayıcısında çalışır) ----------

    on<{ vector?: unknown }, CodeSyncReply>("code:sync", actionLimiter, async (p) => {
      await ctx();
      return codeSync(roomId, p?.vector);
    });

    on<{ update: unknown }, null>("code:update", codeLimiter, async (p) => {
      const { me } = await ctx();
      const update = await codeUpdate(roomId, p?.update, (locked) => !locked || canModerate(me.role));
      socket.to(R(roomId)).emit("code:update", update);
      return null;
    });

    on<{ locked: boolean }, null>("code:lock", actionLimiter, async ({ locked }) => {
      const { me } = await ctx();
      requireMod(me);
      await setCodeLock(roomId, locked === true);
      io.to(R(roomId)).emit("code:locked", locked === true);
      void log({ event: "code_lock", memberId, nickname: me.nickname, detail: locked === true ? "on" : "off" });
      return null;
    });

    // İmleç ve seçimler (Yjs awareness). Gönderen üye kimliğini sunucu ekler: ad sahteciliği olmasın.
    socket.on("code:aw", (u: unknown) => {
      if (!draftLimiter.allow(memberId)) return;
      if (!(u instanceof Uint8Array) || u.byteLength > 4096) return;
      socket.to(R(roomId)).volatile.emit("code:aw", { memberId, u });
    });

    // ---------- Pomodoro ----------

    on<{ action: PomodoroAction }, unknown>("pomodoro", actionLimiter, async ({ action }) => {
      const { room, me } = await ctx();
      requireMod(me);
      if (!["start", "pause", "reset", "skip"].includes(action)) throw new UserError("Geçersiz işlem.");
      return applyPomodoro(room, action);
    });

    // ---------- Bağlantı kopması ----------

    socket.on("disconnect", async () => {
      const wentOffline = presence.remove(roomId, memberId, socket.id);
      const leftVoice = voice.clear(roomId, memberId, socket.id);
      socket.to(R(roomId)).emit("board:cursor", { memberId, gone: true });
      socket.to(R(roomId)).emit("notes:editing", { memberId, id: null });
      socket.to(R(roomId)).emit("code:gone", memberId);
      if (leftVoice) broadcastVoice(roomId);
      const me = await getMember(memberId).catch(() => undefined);
      if (leftVoice) void log({ event: "voice_leave", memberId, nickname: me?.nickname ?? null, refId: leftVoice.channelId });
      void log({ event: "disconnect", memberId, nickname: me?.nickname ?? null });
      if (wentOffline) await broadcastMembers(roomId).catch(() => {});
      // Son kişi de çıktıysa 5 dakikalık bekleme başlar
      if (presence.count(roomId) === 0) await markEmpty(roomId).catch(() => {});
    });
  });

  /** Odayı herkesi çıkararak ve tüm içeriğiyle siler. */
  const destroyRoom = async (roomId: string, event: "room:expired" | "room:closed", payload?: unknown) => {
    io.to(R(roomId)).emit(event, payload);
    io.in(R(roomId)).disconnectSockets(true);
    clearPomodoro(roomId);
    dropPoll(roomId);
    screenHolds.delete(roomId);
    stageDoc.delete(roomId);
    dropAiRoom(roomId);
    presence.dropRoom(roomId);
    await deleteAllVoice(roomId);
    await purgeRoom(roomId);
  };

  // ---------- Bakım modu ----------
  maintenanceHooks.onChange = (m) => io.emit("site:maintenance", m ? publicMaintenance() : null);
  maintenanceHooks.onStart = (m) => {
    if (!m.kickAll) {
      console.log(`[bakım] site bakıma alındı; odadaki ${io.sockets.sockets.size} bağlantının oturumu sürüyor`);
      void logActivity({ event: "admin_maintenance", ip: "system", detail: `bakım başladı (${io.sockets.sockets.size} bağlantı oturumunu sürdürüyor)` });
      return;
    }
    let n = 0;
    for (const s of io.sockets.sockets.values()) {
      s.emit("site:maintenance:start", { message: m.message });
      s.disconnect(true);
      n++;
    }
    console.log(`[bakım] site bakıma alındı, ${n} bağlantı kapatıldı`);
    void logActivity({ event: "admin_maintenance", ip: "system", detail: `bakım başladı (${n} bağlantı kapatıldı)` });
  };

  // ---------- Yönetici paneli işlemleri ----------
  adminOps.closeRoom = async (roomId, reason) => {
    if (!(await getRoom(roomId))) return false;
    await destroyRoom(roomId, "room:closed", { reason });
    console.log(`[yönetici] ${roomId} odası kapatıldı (${reason})`);
    return true;
  };
  adminOps.liveCounts = () => {
    let voiceN = 0;
    for (const roomId of io.sockets.adapter.rooms.keys()) if (roomId.startsWith("room:")) voiceN += voice.list(roomId.slice(5)).length;
    return { sockets: io.engine.clientsCount, voice: voiceN };
  };
  adminOps.notice = (roomId, text) => {
    const notice: AdminNotice = { id: newId(), text, at: Date.now() };
    io.to(R(roomId)).emit("admin:notice", notice);
    return presence.count(roomId);
  };
  adminOps.kickMember = async (roomId, targetId, ban) => {
    const target = await getMember(targetId);
    if (!target || target.room_id !== roomId || target.kicked) return null;
    await kickMember(target, ban);
    const inVoice = voice.clear(roomId, target.id);
    if (inVoice) {
      void removeFromVoice(roomId, inVoice.channelId, target.id);
      broadcastVoice(roomId);
    }
    io.to(M(target.id)).emit("me:kicked", { banned: ban });
    io.in(M(target.id)).disconnectSockets(true);
    await broadcastMembers(roomId);
    if (ban) io.to(R(roomId)).emit("bans:changed");
    return { nickname: target.nickname, ip: target.ip };
  };
  adminOps.extendRoom = async (roomId, minutes) => {
    const room = await getRoom(roomId);
    if (!room) return null;
    const expiresAt = Math.max(Number(room.expires_at), Date.now()) + minutes * 60_000;
    await exec("UPDATE rooms SET expires_at = ? WHERE id = ?", [expiresAt, roomId]);
    io.to(R(roomId)).emit("room:expires", expiresAt);
    adminOps.notice(roomId, `Yönetim odanın süresini ${minutes} dakika uzattı.`);
    return expiresAt;
  };
  adminOps.kickBanKey = (key, message) => {
    let n = 0;
    for (const s of io.sockets.sockets.values()) {
      if (banKey(s.data.ip) !== key) continue;
      s.emit("me:banned", { message });
      s.disconnect(true);
      n++;
    }
    return n;
  };
  adminOps.deleteMessage = async (roomId, messageId) => {
    const msg = await getMessage(roomId, messageId);
    if (!msg) return false;
    await deleteMessage(roomId, msg.id);
    if (msg.attachment && msg.attachment.id === (await openDocId(roomId))) {
      await setDoc(roomId, null, null);
      stageDoc.set(roomId, null);
      io.to(R(roomId)).emit("doc:state", null);
    }
    io.to(R(roomId)).emit("message:deleted", { channelId: msg.channelId, messageId: msg.id });
    return true;
  };

  // ---------- Süresi dolan ya da 5 dakikadır boş olan odaları sil ----------
  const sweep = async () => {
    try {
      // Süresi dolan denemeler
      for (const roomId of await endExpiredExams()) {
        void logActivity({ event: "exam_end", ip: "system", roomId, detail: "süre doldu" });
        examChanged(roomId, true);
      }
      for (const { id: roomId, reason } of await listExpiredRooms(EMPTY_ROOM_GRACE_MS)) {
        if (reason === "empty" && presence.count(roomId) > 0) {
          // Güvenlik ağı: içeride biri varsa boş sayılmaz
          await markOccupied(roomId);
          continue;
        }
        await destroyRoom(roomId, "room:expired");
        await logActivity({ event: "room_expire", ip: "system", roomId, detail: reason === "empty" ? "5 dk boş kaldı" : "süre doldu" });
        console.log(`[temizlik] ${roomId} odası ve tüm içeriği silindi (${reason === "empty" ? "5 dk boş kaldı" : "süre doldu"})`);
      }
    } catch (err) {
      console.error("[temizlik]", err);
    }
  };
  setInterval(sweep, 5_000).unref();
  void sweep();

  return io;
}
