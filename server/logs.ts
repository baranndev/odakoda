import { exec } from "./db";

/**
 * 5651 sayılı Kanun kapsamındaki trafik kayıtları.
 * Bu tablo odaya bağlı değildir; oda silindiğinde kayıtlar SİLİNMEZ.
 * Mesaj İÇERİĞİ burada tutulmaz; yalnızca künye (kim, ne zaman, hangi oda, hangi kayıt)
 * ve dosyalar için SHA-256 parmak izi tutulur.
 */
export type LogEvent =
  | "room_create"
  | "room_join"
  | "room_expire"
  | "room_lock"
  | "room_extend"
  | "pass_buy"
  | "admin_pass"
  | "connect"
  | "disconnect"
  | "message"
  | "message_delete"
  | "upload"
  | "share_create"
  | "share_delete"
  | "admin_delete_share"
  | "channel_create"
  | "channel_delete"
  | "role_change"
  | "kick"
  | "unban"
  | "poll_create"
  | "report"
  | "feedback"
  | "note_add"
  | "note_delete"
  | "code_lock"
  | "voice_join"
  | "voice_leave"
  | "screen_share"
  | "voice_mod"
  | "board_clear"
  | "board_lock"
  | "doc_open"
  | "doc_close"
  | "ai_consent"
  | "ai_ask"
  | "ai_toggle"
  | "exam_start"
  | "exam_end"
  | "exam_grade"
  | "exam_publish"
  | "admin_login"
  | "admin_login_fail"
  | "admin_login_password_ok"
  | "admin_login_2fa_fail"
  | "admin_login_backup_code"
  | "admin_logout"
  | "admin_ban"
  | "admin_unban"
  | "admin_close_room"
  | "admin_notice"
  | "admin_kick"
  | "admin_extend"
  | "admin_delete_message"
  | "admin_review"
  | "admin_maintenance"
  | "admin_public_rooms";

export interface LogEntry {
  event: LogEvent;
  ip: string;
  port?: number | null;
  userAgent?: string | null;
  roomId?: string | null;
  memberId?: string | null;
  nickname?: string | null;
  refId?: string | null;
  sha256?: string | null;
  detail?: string | null;
}

export async function logActivity(e: LogEntry) {
  try {
    await exec(
      `INSERT INTO activity_logs
        (created_at, event, room_id, member_id, nickname, ip, port, user_agent, ref_id, sha256, detail)
       VALUES (UTC_TIMESTAMP(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        e.event,
        e.roomId ?? null,
        e.memberId ?? null,
        e.nickname ?? null,
        e.ip,
        e.port ?? null,
        e.userAgent?.slice(0, 255) ?? null,
        e.refId ?? null,
        e.sha256 ?? null,
        e.detail?.slice(0, 255) ?? null,
      ],
    );
  } catch (err) {
    // Log yazılamaması uygulamayı düşürmemeli, ama mutlaka görünür olmalı.
    console.error("[log] yazılamadı:", err);
  }
}
