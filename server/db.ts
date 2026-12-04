import mysql, { type Pool, type RowDataPacket, type ResultSetHeader } from "mysql2/promise";
import { config } from "./config";

let pool: Pool;

/**
 * Şema iki gruba ayrılır:
 *  - Geçici tablolar (rooms ve ona bağlı her şey): oda süresi dolunca CASCADE ile silinir.
 *  - Kalıcı tablolar (activity_logs, reports): 5651 kapsamındaki trafik kayıtları ve
 *    bildirilen içerikler. Odaya yabancı anahtarla BAĞLI DEĞİLDİR, oda silinince kalır.
 */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS rooms (
    id VARCHAR(16) PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    pomo_phase ENUM('focus','break') NOT NULL DEFAULT 'focus',
    pomo_running TINYINT(1) NOT NULL DEFAULT 0,
    pomo_ends_at BIGINT NULL,
    pomo_remaining_ms INT NOT NULL,
    pomo_cycles INT NOT NULL DEFAULT 0,
    empty_since BIGINT NULL COMMENT 'oda boşaldığı an; 5 dk boş kalırsa silinir',
    locked TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'kilitliyken yeni katılımcı alınmaz',
    board_pages INT NOT NULL DEFAULT 1,
    board_locked TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'kilitliyken tahtaya yalnızca sahip ve moderatörler çizer',
    doc_attachment_id VARCHAR(24) NULL COMMENT 'sahnede açık PDF',
    doc_page INT NOT NULL DEFAULT 0,
    doc_presenter VARCHAR(24) NULL,
    ai_used INT NOT NULL DEFAULT 0 COMMENT 'odada yanıtlanan yapay zekâ sorusu',
    ai_off TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'moderatör asistanı kapattı',
    is_public TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'herkese açık odalar listesinde görünür',
    category VARCHAR(16) NULL COMMENT 'açık oda kategorisi (yks, lgs, ...)',
    INDEX idx_rooms_expires (expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS members (
    id VARCHAR(24) PRIMARY KEY,
    room_id VARCHAR(16) NOT NULL,
    nickname VARCHAR(64) NOT NULL,
    role ENUM('owner','mod','member') NOT NULL DEFAULT 'member',
    token_hash CHAR(64) NOT NULL UNIQUE,
    ip VARCHAR(64) NOT NULL,
    kicked TINYINT(1) NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    INDEX idx_members_room (room_id),
    CONSTRAINT fk_members_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS channels (
    id VARCHAR(24) PRIMARY KEY,
    room_id VARCHAR(16) NOT NULL,
    name VARCHAR(64) NOT NULL,
    type ENUM('text','voice') NOT NULL,
    position INT NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX idx_channels_room (room_id),
    CONSTRAINT fk_channels_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS attachments (
    id VARCHAR(24) PRIMARY KEY,
    room_id VARCHAR(16) NOT NULL,
    member_id VARCHAR(24) NOT NULL,
    kind ENUM('image','video','pdf') NOT NULL,
    mime VARCHAR(64) NOT NULL,
    filename VARCHAR(255) NOT NULL,
    size INT NOT NULL,
    sha256 CHAR(64) NOT NULL,
    storage_path VARCHAR(512) NOT NULL,
    used TINYINT(1) NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    INDEX idx_att_room (room_id),
    CONSTRAINT fk_att_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS messages (
    id VARCHAR(24) PRIMARY KEY,
    room_id VARCHAR(16) NOT NULL,
    channel_id VARCHAR(24) NOT NULL,
    member_id VARCHAR(24) NOT NULL,
    nickname VARCHAR(64) NOT NULL,
    content TEXT NOT NULL,
    attachment_id VARCHAR(24) NULL,
    created_at BIGINT NOT NULL,
    INDEX idx_msg_channel (channel_id, created_at),
    CONSTRAINT fk_msg_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_msg_channel FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS room_bans (
    room_id VARCHAR(16) NOT NULL,
    ip VARCHAR(64) NOT NULL,
    nickname VARCHAR(64) NULL COMMENT 'yasaklanan kişinin o anki takma adı (listede gösterilir)',
    banned_at BIGINT NULL,
    PRIMARY KEY (room_id, ip),
    CONSTRAINT fk_bans_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Beyaz tahta: her çizgi/şekil/yazı bir satır. Oda silinince CASCADE ile silinir.
  `CREATE TABLE IF NOT EXISTS board_items (
    seq BIGINT AUTO_INCREMENT PRIMARY KEY,
    id VARCHAR(24) NOT NULL,
    room_id VARCHAR(16) NOT NULL,
    doc VARCHAR(24) NOT NULL DEFAULT '' COMMENT 'boş: beyaz tahta, dolu: üzerine çizilen PDF',
    page INT NOT NULL,
    member_id VARCHAR(24) NOT NULL,
    data MEDIUMTEXT NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE KEY uq_board_item (room_id, id),
    INDEX idx_board_room (room_id, doc, page),
    CONSTRAINT fk_board_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Deneme sınavı: oda silinince CASCADE ile silinir
  `CREATE TABLE IF NOT EXISTS exams (
    id VARCHAR(24) PRIMARY KEY,
    room_id VARCHAR(16) NOT NULL,
    title VARCHAR(80) NOT NULL,
    status ENUM('running','ended','published') NOT NULL,
    options TINYINT NOT NULL DEFAULT 5,
    penalty TINYINT(1) NOT NULL DEFAULT 1,
    duration_min INT NOT NULL,
    started_at BIGINT NOT NULL,
    ends_at BIGINT NOT NULL,
    ended_at BIGINT NULL,
    hide_names TINYINT(1) NOT NULL DEFAULT 0,
    created_by VARCHAR(24) NOT NULL,
    questions MEDIUMTEXT NOT NULL,
    INDEX idx_exam_room (room_id),
    CONSTRAINT fk_exam_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS exam_answers (
    exam_id VARCHAR(24) NOT NULL,
    member_id VARCHAR(24) NOT NULL,
    q INT NOT NULL,
    choice CHAR(1) NULL,
    text TEXT NULL,
    attachment_id VARCHAR(24) NULL,
    ai_score DECIMAL(6,2) NULL,
    ai_feedback TEXT NULL,
    ai_status VARCHAR(8) NOT NULL DEFAULT 'none',
    score DECIMAL(6,2) NULL,
    PRIMARY KEY (exam_id, member_id, q),
    CONSTRAINT fk_ans_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS exam_submissions (
    exam_id VARCHAR(24) NOT NULL,
    member_id VARCHAR(24) NOT NULL,
    submitted_at BIGINT NOT NULL,
    PRIMARY KEY (exam_id, member_id),
    CONSTRAINT fk_sub_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Klasik cevabının yapay zekâya (Gemini, yurt dışı) gönderilmesine onay veren öğrenciler (KVKK m.9).
  // Onay vermeyenin cevabı asistana gitmez, elle puanlanır. Onayın kanıtı activity_logs'ta ("ai_consent") kalır.
  `CREATE TABLE IF NOT EXISTS exam_ai_consents (
    exam_id VARCHAR(24) NOT NULL,
    member_id VARCHAR(24) NOT NULL,
    consented_at BIGINT NOT NULL,
    PRIMARY KEY (exam_id, member_id),
    CONSTRAINT fk_aicons_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // ---------- KALICI TABLOLAR (oda silinince SİLİNMEZ) ----------

  `CREATE TABLE IF NOT EXISTS activity_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    created_at DATETIME(3) NOT NULL COMMENT 'UTC',
    event VARCHAR(32) NOT NULL,
    room_id VARCHAR(16) NULL,
    member_id VARCHAR(24) NULL,
    nickname VARCHAR(64) NULL,
    ip VARCHAR(64) NOT NULL,
    port INT NULL,
    user_agent VARCHAR(255) NULL,
    ref_id VARCHAR(24) NULL COMMENT 'mesaj / dosya / kanal kimliği',
    sha256 CHAR(64) NULL COMMENT 'dosya parmak izi',
    detail VARCHAR(255) NULL,
    INDEX idx_logs_room (room_id),
    INDEX idx_logs_ip (ip),
    INDEX idx_logs_time (created_at),
    INDEX idx_logs_sha (sha256)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS reports (
    id VARCHAR(24) PRIMARY KEY,
    created_at DATETIME(3) NOT NULL COMMENT 'UTC',
    status ENUM('open','reviewed') NOT NULL DEFAULT 'open',
    room_id VARCHAR(16) NOT NULL,
    room_name VARCHAR(64) NOT NULL,
    message_id VARCHAR(24) NOT NULL,
    reason VARCHAR(300) NOT NULL,
    reporter_member_id VARCHAR(24) NOT NULL,
    reporter_nickname VARCHAR(64) NOT NULL,
    reporter_ip VARCHAR(64) NOT NULL,
    reported_member_id VARCHAR(24) NOT NULL,
    reported_nickname VARCHAR(64) NOT NULL,
    reported_ip VARCHAR(64) NULL,
    message_content TEXT NOT NULL,
    message_created_at BIGINT NOT NULL,
    attachment_sha256 CHAR(64) NULL,
    attachment_mime VARCHAR(64) NULL,
    attachment_path VARCHAR(512) NULL,
    reviewed_at BIGINT NULL,
    review_note VARCHAR(300) NULL,
    UNIQUE KEY uq_report (message_id, reporter_member_id),
    INDEX idx_reports_status (status, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Site geneli IP engelleri (yönetici paneli). Kalıcı tablo: oda silinince silinmez.
  `CREATE TABLE IF NOT EXISTS global_bans (
    id VARCHAR(24) PRIMARY KEY,
    ip VARCHAR(64) NOT NULL,
    ban_key VARCHAR(64) NOT NULL COMMENT 'IPv4 aynen, IPv6 /64 bloğu',
    until BIGINT NULL COMMENT 'NULL = kalıcı',
    reason VARCHAR(300) NOT NULL,
    report_id VARCHAR(24) NULL,
    created_at BIGINT NOT NULL,
    revoked_at BIGINT NULL,
    INDEX idx_bans_key (ban_key, revoked_at, until)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Oda Pass: satın alınan kodlar. Kalıcı tablo. Kodun kendisi tutulmaz, yalnızca SHA-256 özeti.
  `CREATE TABLE IF NOT EXISTS passes (
    id VARCHAR(24) PRIMARY KEY,
    code_hash CHAR(64) NOT NULL UNIQUE,
    hint CHAR(4) NOT NULL COMMENT 'kodun son 4 karakteri (destek için)',
    package_id VARCHAR(16) NOT NULL,
    credits INT NOT NULL,
    credits_left INT NOT NULL,
    amount_try DECIMAL(10,2) NOT NULL,
    provider ENUM('test','paddle','admin') NOT NULL,
    provider_ref VARCHAR(64) NULL COMMENT 'ödeme sağlayıcısındaki işlem kimliği',
    status ENUM('active','revoked') NOT NULL DEFAULT 'active',
    replaced_by VARCHAR(24) NULL,
    ip VARCHAR(64) NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE KEY uq_pass_ref (provider, provider_ref),
    INDEX idx_pass_time (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Ortak not defteri: oda silinince CASCADE ile silinir
  `CREATE TABLE IF NOT EXISTS note_blocks (
    id VARCHAR(24) PRIMARY KEY,
    room_id VARCHAR(16) NOT NULL,
    position DOUBLE NOT NULL,
    kind ENUM('text','image','drawing') NOT NULL,
    data MEDIUMTEXT NOT NULL COMMENT 'JSON: metin, açıklama, çizim ya da resim kimliği',
    author_id VARCHAR(24) NOT NULL,
    author_name VARCHAR(64) NOT NULL,
    updated_name VARCHAR(64) NOT NULL,
    updated_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX idx_notes_room (room_id, position),
    CONSTRAINT fk_notes_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Ortak kod editörü: odanın Yjs belgesi (dosyalar ve içerikleri). Oda silinince CASCADE ile silinir
  `CREATE TABLE IF NOT EXISTS code_docs (
    room_id VARCHAR(16) PRIMARY KEY,
    state MEDIUMBLOB NOT NULL,
    locked TINYINT(1) NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL,
    CONSTRAINT fk_code_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,

  // Paylaşılan not PDF'leri: odadan bağımsız yaşar (oda silinince silinmez), 7 gün sonra kendiliğinden silinir
  `CREATE TABLE IF NOT EXISTS note_shares (
    id VARCHAR(16) PRIMARY KEY,
    room_id VARCHAR(16) NOT NULL,
    room_name VARCHAR(64) NOT NULL,
    member_id VARCHAR(24) NOT NULL,
    nickname VARCHAR(64) NOT NULL,
    creator_ip VARCHAR(64) NOT NULL,
    key_hash CHAR(64) NOT NULL COMMENT 'silme anahtarının özeti (anahtar yalnızca oluşturanda)',
    ready TINYINT(1) NOT NULL DEFAULT 0,
    size INT NOT NULL DEFAULT 0,
    sha256 CHAR(64) NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    INDEX idx_shares_room (room_id),
    INDEX idx_shares_expiry (expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS pass_uses (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    pass_id VARCHAR(24) NOT NULL,
    room_id VARCHAR(16) NOT NULL,
    room_name VARCHAR(64) NOT NULL,
    member_id VARCHAR(24) NOT NULL,
    nickname VARCHAR(64) NOT NULL,
    ip VARCHAR(64) NOT NULL,
    minutes INT NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX idx_use_pass (pass_id, created_at),
    INDEX idx_use_time (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Site ayarları (bakım modu vb.): yeniden başlatmada korunur
  `CREATE TABLE IF NOT EXISTS site_settings (
    k VARCHAR(32) PRIMARY KEY,
    v TEXT NOT NULL,
    updated_at BIGINT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,


  // Kullanım istatistikleri: günlük TOPLAM sayılar (kişisel veri yok; bkz. server/stats.ts)
  `CREATE TABLE IF NOT EXISTS daily_stats (
    day DATE NOT NULL,
    metric VARCHAR(32) NOT NULL,
    n INT NOT NULL,
    PRIMARY KEY (day, metric)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Beta geri bildirimleri: kullanıcının gönderdiği hata/öneri notları (yönetim panelinde okunur)
  `CREATE TABLE IF NOT EXISTS feedback (
    id VARCHAR(24) PRIMARY KEY,
    created_at BIGINT NOT NULL,
    kind VARCHAR(8) NOT NULL,
    message TEXT NOT NULL,
    email VARCHAR(120) NULL,
    page VARCHAR(200) NULL,
    room_id VARCHAR(32) NULL,
    user_agent VARCHAR(255) NULL,
    ip VARCHAR(64) NOT NULL,
    status VARCHAR(8) NOT NULL DEFAULT 'open',
    INDEX idx_feedback_status (status, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Yönetici oturumları: tarayıcıdaki çerez değerinin yalnızca SHA-256 özeti tutulur
  `CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash CHAR(64) PRIMARY KEY,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    ip VARCHAR(64) NOT NULL,
    user_agent VARCHAR(255) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // 2FA: kullanılmış TOTP adımları (tekrar kullanıma karşı) ve harcanmış yedek kodlar
  `CREATE TABLE IF NOT EXISTS admin_2fa_used (
    code_key CHAR(64) PRIMARY KEY,
    kind VARCHAR(16) NOT NULL,
    used_at BIGINT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export async function initDb() {
  const { host, port, user, password, database } = config.db;
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error("DB_NAME yalnızca harf, rakam ve _ içerebilir");

  const bootstrap = await mysql.createConnection({ host, port, user, password });
  await bootstrap.query(
    `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
  await bootstrap.end();

  pool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    connectionLimit: 10,
    timezone: "Z",
    charset: "utf8mb4",
    supportBigNumbers: true,
    bigNumberStrings: false,
  });

  for (const stmt of SCHEMA) await pool.query(stmt);
  await migrate(database);
}

/** Önceden oluşturulmuş tablolara sonradan eklenen sütunları ekler. */
const ADDED_COLUMNS: { table: string; column: string; ddl: string }[] = [
  { table: "rooms", column: "empty_since", ddl: "ADD COLUMN empty_since BIGINT NULL AFTER pomo_cycles" },
  { table: "rooms", column: "locked", ddl: "ADD COLUMN locked TINYINT(1) NOT NULL DEFAULT 0 AFTER empty_since" },
  { table: "rooms", column: "board_pages", ddl: "ADD COLUMN board_pages INT NOT NULL DEFAULT 1 AFTER locked" },
  { table: "rooms", column: "board_locked", ddl: "ADD COLUMN board_locked TINYINT(1) NOT NULL DEFAULT 0 AFTER board_pages" },
  { table: "rooms", column: "doc_attachment_id", ddl: "ADD COLUMN doc_attachment_id VARCHAR(24) NULL AFTER board_locked" },
  { table: "rooms", column: "doc_page", ddl: "ADD COLUMN doc_page INT NOT NULL DEFAULT 0 AFTER doc_attachment_id" },
  { table: "rooms", column: "doc_presenter", ddl: "ADD COLUMN doc_presenter VARCHAR(24) NULL AFTER doc_page" },
  { table: "rooms", column: "ai_used", ddl: "ADD COLUMN ai_used INT NOT NULL DEFAULT 0 AFTER doc_presenter" },
  { table: "rooms", column: "ai_off", ddl: "ADD COLUMN ai_off TINYINT(1) NOT NULL DEFAULT 0 AFTER ai_used" },
  { table: "rooms", column: "is_public", ddl: "ADD COLUMN is_public TINYINT(1) NOT NULL DEFAULT 0 AFTER ai_off" },
  { table: "rooms", column: "category", ddl: "ADD COLUMN category VARCHAR(16) NULL AFTER is_public" },
  { table: "reports", column: "reviewed_at", ddl: "ADD COLUMN reviewed_at BIGINT NULL AFTER attachment_path" },
  { table: "reports", column: "review_note", ddl: "ADD COLUMN review_note VARCHAR(300) NULL AFTER reviewed_at" },
  { table: "room_bans", column: "nickname", ddl: "ADD COLUMN nickname VARCHAR(64) NULL AFTER ip" },
  { table: "room_bans", column: "banned_at", ddl: "ADD COLUMN banned_at BIGINT NULL AFTER nickname" },
  { table: "board_items", column: "doc", ddl: "ADD COLUMN doc VARCHAR(24) NOT NULL DEFAULT '' AFTER room_id" },
];

async function migrate(database: string) {
  for (const { table, column, ddl } of ADDED_COLUMNS) {
    const [r] = await pool.query<RowDataPacket[]>(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?",
      [database, table, column],
    );
    if (!r.length) await pool.query(`ALTER TABLE \`${table}\` ${ddl}`);
  }
}

export async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [r] = await pool.query<RowDataPacket[]>(sql, params);
  return r as T[];
}

export async function one<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await rows<T>(sql, params))[0];
}

export async function exec(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [r] = await pool.query<ResultSetHeader>(sql, params);
  return r;
}

export function getPool() {
  return pool;
}
