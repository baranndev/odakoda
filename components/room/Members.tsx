"use client";

import { useEffect, useRef, useState } from "react";
import { Ban, ChevronDown, MoreHorizontal, ShieldCheck, ShieldOff, UserMinus, UserX } from "lucide-react";
import { cn } from "../ui";
import { Avatar, RoleBadge } from "./bits";
import type { Member, Role, RoomBan } from "@/lib/shared/types";

const ORDER: Record<Role, number> = { owner: 0, mod: 1, member: 2 };

export function MembersPanel({
  members,
  me,
  max,
  onSetRole,
  onKick,
  onBan,
  bans,
  onUnban,
}: {
  members: Member[];
  me: Member;
  max: number;
  onSetRole: (m: Member, role: Role) => void;
  onKick: (m: Member) => void;
  onBan: (m: Member) => void;
  /** Yalnızca sahip ve moderatörlerde dolu */
  bans: RoomBan[];
  onUnban: (b: RoomBan) => void | Promise<void>;
}) {
  const sorted = [...members].sort((a, b) => ORDER[a.role] - ORDER[b.role] || a.nickname.localeCompare(b.nickname, "tr"));
  const online = sorted.filter((m) => m.online);
  const offline = sorted.filter((m) => !m.online);

  return (
    <section>
      <div className="flex items-center justify-between px-1">
        <h3 className="text-[13px] font-semibold text-fg-2">Katılımcılar</h3>
        <span className="font-mono text-[12px] text-muted">
          {online.length}/{max}
        </span>
      </div>
      <Group title="Çevrimiçi" list={online} me={me} onSetRole={onSetRole} onKick={onKick} onBan={onBan} />
      {offline.length > 0 && <Group title="Ayrıldı" list={offline} me={me} onSetRole={onSetRole} onKick={onKick} onBan={onBan} dim />}
      {bans.length > 0 && <BanList bans={bans} onUnban={onUnban} />}
    </section>
  );
}

function Group({
  title,
  list,
  me,
  dim,
  onSetRole,
  onKick,
  onBan,
}: {
  title: string;
  list: Member[];
  me: Member;
  dim?: boolean;
  onSetRole: (m: Member, role: Role) => void;
  onKick: (m: Member) => void;
  onBan: (m: Member) => void;
}) {
  return (
    <div className="mt-3">
      <p className="px-1 pb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
        {title} — {list.length}
      </p>
      <ul className="space-y-0.5">
        {list.map((m) => (
          <MemberRow key={m.id} m={m} me={me} dim={dim} onSetRole={onSetRole} onKick={onKick} onBan={onBan} />
        ))}
      </ul>
    </div>
  );
}

function MemberRow({
  m,
  me,
  dim,
  onSetRole,
  onKick,
  onBan,
}: {
  m: Member;
  me: Member;
  dim?: boolean;
  onSetRole: (m: Member, role: Role) => void;
  onKick: (m: Member) => void;
  onBan: (m: Member) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const isMe = m.id === me.id;
  const canRole = me.role === "owner" && !isMe;
  const canKick = !isMe && m.role !== "owner" && (me.role === "owner" || (me.role === "mod" && m.role === "member"));
  const hasMenu = canRole || canKick;

  return (
    <li ref={ref} className={cn("group relative flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-panel-3/60", dim && "opacity-50")}>
      <Avatar id={m.id} name={m.nickname} size={30} online={m.online} />
      <span className="min-w-0 flex-1 truncate text-[13.5px]">
        {m.nickname}
        {isMe && <span className="text-muted"> (sen)</span>}
      </span>
      <RoleBadge role={m.role} />
      {hasMenu && (
        <button
          onClick={() => setOpen((v) => !v)}
          aria-label={`${m.nickname} için seçenekler`}
          className="grid size-7 place-items-center rounded-md text-muted opacity-0 transition hover:bg-panel-3 hover:text-fg group-hover:opacity-100 focus:opacity-100 max-lg:opacity-100"
        >
          <MoreHorizontal className="size-4" />
        </button>
      )}
      {open && (
        <div className="absolute right-0 top-full z-20 mt-1 w-52 overflow-hidden rounded-xl border border-line bg-panel-2 p-1 shadow-2xl animate-pop">
          {canRole &&
            (m.role === "mod" ? (
              <MenuItem onClick={() => (setOpen(false), onSetRole(m, "member"))} icon={<ShieldOff className="size-4" />}>
                Moderatörlüğü kaldır
              </MenuItem>
            ) : (
              <MenuItem onClick={() => (setOpen(false), onSetRole(m, "mod"))} icon={<ShieldCheck className="size-4" />}>
                Moderatör yap
              </MenuItem>
            ))}
          {canKick && (
            <>
              <MenuItem onClick={() => (setOpen(false), onKick(m))} icon={<UserMinus className="size-4" />}>
                Odadan çıkar
              </MenuItem>
              <MenuItem danger onClick={() => (setOpen(false), onBan(m))} icon={<UserX className="size-4" />}>
                Odadan yasakla
              </MenuItem>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** Odaya yasaklananlar: sahip ve moderatörler yasağı buradan kaldırır */
function BanList({ bans, onUnban }: { bans: RoomBan[]; onUnban: (b: RoomBan) => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="mt-4 border-t border-line-soft pt-3">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-1 pb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-faint hover:text-muted"
      >
        <Ban className="size-3" />
        Yasaklılar — {bans.length}
        <ChevronDown className={cn("ml-auto size-3.5 transition", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="space-y-0.5">
          {bans.map((b) => (
            <li key={b.id} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-panel-3/60">
              <span className="grid size-[30px] shrink-0 place-items-center rounded-full bg-danger/10 text-danger">
                <Ban className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px]">{b.nickname}</span>
                {b.bannedAt && (
                  <span className="block text-[11px] text-muted">
                    {new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(b.bannedAt)} yasaklandı
                  </span>
                )}
              </span>
              <button
                disabled={busy === b.id}
                onClick={async () => {
                  setBusy(b.id);
                  try {
                    await onUnban(b);
                  } finally {
                    setBusy(null);
                  }
                }}
                className="shrink-0 rounded-md border border-line px-2 py-1 text-[12px] text-fg-2 transition hover:bg-panel-3 hover:text-fg disabled:opacity-50"
              >
                Yasağı kaldır
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MenuItem({
  children,
  icon,
  onClick,
  danger,
}: {
  children: React.ReactNode;
  icon: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition",
        danger ? "text-danger hover:bg-danger/10" : "text-fg-2 hover:bg-panel-3 hover:text-fg",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
