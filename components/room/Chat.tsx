"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { FileText, Flag, Hash, ImageUp, Loader2, Paperclip, Presentation, SendHorizontal, Trash2, X } from "lucide-react";
import { cn } from "../ui";
import { Avatar } from "./bits";
import { Markdown } from "../Markdown";
import { useToast } from "./bits";
import { formatBytes } from "@/lib/client/session";
import { LIMITS, canModerate, type Attachment, type Channel, type Member, type Message } from "@/lib/shared/types";

const ACCEPT = "image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime,application/pdf";

type Pending = { file: File; progress: number; attachment?: Attachment; error?: string; xhr?: XMLHttpRequest; preview?: string };

function uploadFile(roomId: string, token: string, file: File, onProgress: (p: number) => void) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<Attachment>((resolve, reject) => {
    xhr.open("POST", `/api/rooms/${roomId}/upload`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText);
        if (body.ok) resolve(body.data);
        else reject(new Error(body.error));
      } catch {
        reject(new Error(xhr.status === 413 ? "Dosya çok büyük." : "Yükleme başarısız."));
      }
    };
    xhr.onerror = () => reject(new Error("Yükleme sırasında bağlantı koptu."));
    xhr.onabort = () => reject(new Error("İptal edildi."));
    const fd = new FormData();
    fd.append("file", file);
    xhr.send(fd);
  });
  return { xhr, promise };
}

const timeFmt = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });

export function ChatView({
  roomId,
  token,
  channel,
  messages,
  me,
  members,
  uploadMaxMb,
  onSend,
  onDelete,
  onReport,
  onPresent,
}: {
  roomId: string;
  token: string;
  channel: Channel;
  messages: Message[] | undefined;
  me: Member;
  members: Member[];
  uploadMaxMb: number;
  onSend: (content: string, attachmentId?: string) => Promise<boolean>;
  onDelete: (m: Message) => void;
  onReport: (m: Message) => void;
  onPresent?: (a: Attachment) => void;
}) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickRef = useRef(true);

  const roles = new Map(members.map((m) => [m.id, m.role]));
  const isMod = canModerate(me.role);

  // Kanal değişince taslağı temizle
  useEffect(() => {
    setText("");
    setPending((p) => (p?.xhr?.abort(), null));
    stickRef.current = true;
    taRef.current?.focus();
  }, [channel.id]);

  // Yeni mesaj gelince en alta kaydır (kullanıcı yukarıdaysa kaydırma)
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages?.length, channel.id]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  // Metin kutusunu içeriğe göre büyüt
  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "0px";
    ta.style.height = Math.min(ta.scrollHeight, 200) + "px";
  }, [text]);

  const startUpload = useCallback(
    (file: File) => {
      if (file.size > uploadMaxMb * 1024 * 1024) return toast(`Dosya en fazla ${uploadMaxMb} MB olabilir.`);
      if (!ACCEPT.split(",").includes(file.type)) return toast("Yalnızca resim, video (MP4/WEBM/MOV) ve PDF yüklenebilir.");
      pending?.xhr?.abort();
      const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
      const { xhr, promise } = uploadFile(roomId, token, file, (p) =>
        setPending((cur) => (cur?.file === file ? { ...cur, progress: p } : cur)),
      );
      setPending({ file, progress: 0, xhr, preview });
      promise
        .then((attachment) => setPending((cur) => (cur?.file === file ? { ...cur, progress: 1, attachment, xhr: undefined } : cur)))
        .catch((err: Error) => {
          setPending((cur) => (cur?.file === file ? null : cur));
          if (err.message !== "İptal edildi.") toast(err.message);
        });
      taRef.current?.focus();
    },
    [pending, roomId, token, toast, uploadMaxMb],
  );

  async function send() {
    const content = text.trim();
    if (sending) return;
    if (pending && !pending.attachment) return toast("Dosya yüklenirken bekle.");
    if (!content && !pending?.attachment) return;
    setSending(true);
    const ok = await onSend(content, pending?.attachment?.id);
    setSending(false);
    if (ok) {
      setText("");
      if (pending?.preview) URL.revokeObjectURL(pending.preview);
      setPending(null);
      stickRef.current = true;
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) startUpload(f);
  }

  return (
    <PresentCtx.Provider value={onPresent ?? null}>
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={onDrop}
    >
      <div ref={listRef} onScroll={onScroll} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-5">
        {!messages ? (
          <div className="grid h-full place-items-center">
            <Loader2 className="size-5 animate-spin text-muted" />
          </div>
        ) : (
          <>
            <ChannelIntro channel={channel} />
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const grouped = !!prev && prev.memberId === m.memberId && m.createdAt - prev.createdAt < 5 * 60 * 1000;
              const mine = m.memberId === me.id;
              const authorRole = roles.get(m.memberId);
              const canDelete = mine || (isMod && (authorRole !== "owner" || me.role === "owner"));
              return (
                <MessageRow
                  key={m.id}
                  m={m}
                  grouped={grouped}
                  canDelete={canDelete}
                  canReport={!mine}
                  onDelete={() => onDelete(m)}
                  onReport={() => onReport(m)}
                  onMediaLoad={() => {
                    const el = listRef.current;
                    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
                  }}
                />
              );
            })}
          </>
        )}
      </div>

      {/* Mesaj yazma alanı */}
      <div className="px-3 pb-4 sm:px-5">
        <div className="rounded-2xl border border-line bg-panel-2 transition focus-within:border-faint">
          {pending && (
            <div className="flex items-center gap-3 border-b border-line-soft p-3">
              {pending.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={pending.preview} alt="" className="size-12 rounded-lg object-cover" />
              ) : (
                <span className="grid size-12 place-items-center rounded-lg bg-panel-3">
                  <FileText className="size-5 text-muted" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{pending.file.name}</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-line">
                    <div
                      className={cn("h-full rounded-full transition-[width]", pending.attachment ? "bg-break" : "bg-focus")}
                      style={{ width: `${Math.round(pending.progress * 100)}%` }}
                    />
                  </div>
                  <span className="w-16 text-right text-[11px] text-muted">
                    {pending.attachment ? "Hazır" : `%${Math.round(pending.progress * 100)}`}
                  </span>
                </div>
              </div>
              <button
                onClick={() => {
                  pending.xhr?.abort();
                  if (pending.preview) URL.revokeObjectURL(pending.preview);
                  setPending(null);
                }}
                aria-label="Dosyayı kaldır"
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-panel-3 hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>
          )}
          <div className="flex items-end gap-1 p-2">
            <button
              onClick={() => fileRef.current?.click()}
              aria-label="Dosya ekle"
              title={`Resim, video veya PDF ekle (en fazla ${uploadMaxMb} MB)`}
              className="grid size-10 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-panel-3 hover:text-fg"
            >
              <Paperclip className="size-[18px]" />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) startUpload(f);
                e.target.value = "";
              }}
            />
            <textarea
              ref={taRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              onPaste={(e) => {
                const f = Array.from(e.clipboardData.files)[0];
                if (f) {
                  e.preventDefault();
                  startUpload(f);
                }
              }}
              rows={1}
              maxLength={LIMITS.message}
              placeholder={`#${channel.name} kanalına mesaj yaz`}
              className="scroll-thin max-h-[200px] min-h-10 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-[15px] leading-snug text-fg placeholder:text-faint outline-hidden"
            />
            <button
              onClick={() => void send()}
              disabled={sending || (!text.trim() && !pending?.attachment)}
              aria-label="Gönder"
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-focus text-[#1a0c07] transition hover:brightness-110 disabled:bg-panel-3 disabled:text-faint"
            >
              {sending ? <Loader2 className="size-[18px] animate-spin" /> : <SendHorizontal className="size-[18px]" />}
            </button>
          </div>
        </div>
        <p className="mt-1.5 hidden px-2 text-[11px] text-faint sm:block">
          <kbd className="font-sans">Enter</kbd> gönderir · <kbd className="font-sans">Shift + Enter</kbd> yeni satır · Dosyayı sürükleyip bırakabilirsin
        </p>
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-focus/60 bg-ink/85 backdrop-blur-sm">
          <div className="text-center">
            <ImageUp className="mx-auto size-8 text-focus" />
            <p className="mt-2 font-semibold">Yüklemek için bırak</p>
            <p className="text-sm text-muted">Resim, video veya PDF · en fazla {uploadMaxMb} MB</p>
          </div>
        </div>
      )}
    </div>
    </PresentCtx.Provider>
  );
}

function ChannelIntro({ channel }: { channel: Channel }) {
  return (
    <div className="pb-6 pt-10">
      <span className="grid size-14 place-items-center rounded-2xl border border-line bg-panel-2">
        <Hash className="size-7 text-muted" />
      </span>
      <h2 className="mt-4 text-2xl font-bold tracking-tight">#{channel.name} kanalına hoş geldin</h2>
      <p className="mt-1 text-[14px] text-muted">Bu kanaldaki mesajlar ve dosyalar oda kapandığında kalıcı olarak silinir.</p>
    </div>
  );
}

function MessageRow({
  m,
  grouped,
  canDelete,
  canReport,
  onDelete,
  onReport,
  onMediaLoad,
}: {
  m: Message;
  grouped: boolean;
  canDelete: boolean;
  canReport: boolean;
  onDelete: () => void;
  onReport: () => void;
  onMediaLoad: () => void;
}) {
  const time = timeFmt.format(m.createdAt);
  return (
    <div className={cn("group relative -mx-2 flex gap-3 rounded-lg px-2 hover:bg-panel/70", grouped ? "py-0.5" : "mt-3 pt-1.5 pb-0.5")}>
      <div className="w-9 shrink-0">
        {grouped ? (
          <span className="block pt-1 text-right text-[10px] leading-5 text-faint opacity-0 group-hover:opacity-100">{time}</span>
        ) : (
          <Avatar id={m.memberId} name={m.nickname} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {!grouped && (
          <p className="flex items-baseline gap-2">
            <span className="text-[14.5px] font-semibold">{m.nickname}</span>
            <span className="text-[11px] text-faint">{time}</span>
          </p>
        )}
        {m.content && <Markdown variant="chat">{m.content}</Markdown>}
        {m.attachment && <AttachmentView a={m.attachment} onLoad={onMediaLoad} />}
      </div>

      {(canDelete || canReport) && (
        <div className="absolute -top-3 right-2 hidden items-center rounded-lg border border-line bg-panel-2 p-0.5 shadow-lg group-hover:flex">
          {canReport && (
            <button onClick={onReport} title="Bildir" aria-label="Mesajı bildir" className="grid size-7 place-items-center rounded-md text-muted hover:bg-panel-3 hover:text-warn">
              <Flag className="size-3.5" />
            </button>
          )}
          {canDelete && (
            <button onClick={onDelete} title="Sil" aria-label="Mesajı sil" className="grid size-7 place-items-center rounded-md text-muted hover:bg-panel-3 hover:text-danger">
              <Trash2 className="size-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}


/** PDF'i sahnede (herkesin ortak gördüğü görüntüleyicide) açma işlevi. */
const PresentCtx = createContext<((a: Attachment) => void) | null>(null);

function AttachmentView({ a, onLoad }: { a: Attachment; onLoad: () => void }) {
  const present = useContext(PresentCtx);
  if (a.kind === "image")
    return (
      <a href={a.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 block w-fit">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={a.url}
          alt={a.filename}
          onLoad={onLoad}
          className="max-h-80 max-w-full rounded-xl border border-line-soft object-contain sm:max-w-md"
        />
      </a>
    );
  if (a.kind === "video")
    return (
      <video
        src={a.url}
        controls
        preload="metadata"
        onLoadedMetadata={onLoad}
        className="mt-1.5 max-h-80 w-full max-w-md rounded-xl border border-line-soft bg-black"
      />
    );
  return (
    <div className="mt-1.5 w-full max-w-sm overflow-hidden rounded-xl border border-line bg-panel-2 transition hover:border-faint">
      <a href={a.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 p-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-danger/15">
          <FileText className="size-5 text-danger" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-medium">{a.filename}</span>
          <span className="text-[12px] text-muted">PDF · {formatBytes(a.size)}</span>
        </span>
      </a>
      {present && (
        <button
          onClick={() => present(a)}
          className="flex w-full items-center justify-center gap-2 border-t border-line-soft px-3 py-2 text-[13px] font-medium text-focus transition hover:bg-focus/10"
        >
          <Presentation className="size-4" /> Sahnede aç · herkesle birlikte incele
        </button>
      )}
    </div>
  );
}
