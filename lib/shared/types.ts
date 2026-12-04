// Sunucu ve istemci arasında paylaşılan tipler ve sabitler.

export type Role = "owner" | "mod" | "member";
export type ChannelType = "text" | "voice";
export type PomodoroPhase = "focus" | "break";

export const POMODORO_FOCUS_MS = 25 * 60 * 1000;
export const POMODORO_BREAK_MS = 5 * 60 * 1000;
/** Oda bu süre boyunca tamamen boş kalırsa, 30 dakikası dolmasa da silinir. */
export const EMPTY_ROOM_GRACE_MS = 5 * 60 * 1000;

export const LIMITS = {
  nickname: { min: 2, max: 24 },
  roomName: { min: 2, max: 40 },
  channelName: { min: 1, max: 28 },
  message: 2000,
  channelsPerRoom: 20,
  reportReason: 300,
} as const;

export const ALLOWED_UPLOAD_KINDS = ["image", "video", "pdf"] as const;
export type AttachmentKind = (typeof ALLOWED_UPLOAD_KINDS)[number];

export interface RoomInfo {
  id: string;
  name: string;
  createdAt: number;
  expiresAt: number;
  locked: boolean;
  /** Herkese açık odalar listesinde görünür mü */
  isPublic: boolean;
  category: RoomCategory | null;
}

// ---------- Herkese açık odalar ----------

export const ROOM_CATEGORIES = [
  { id: "yks", label: "YKS" },
  { id: "lgs", label: "LGS" },
  { id: "kpss", label: "KPSS" },
  { id: "ales-yds", label: "ALES / YDS" },
  { id: "universite", label: "Üniversite" },
  { id: "kodlama", label: "Kodlama" },
  { id: "dil", label: "Yabancı dil" },
  { id: "diger", label: "Diğer" },
] as const;
export type RoomCategory = (typeof ROOM_CATEGORIES)[number]["id"];
export const categoryLabel = (id: string | null | undefined) => ROOM_CATEGORIES.find((c) => c.id === id)?.label ?? "Diğer";
export const isRoomCategory = (v: unknown): v is RoomCategory => ROOM_CATEGORIES.some((c) => c.id === v);

/** Listede gösterilen açık oda (kişilerin takma adları paylaşılmaz, yalnızca sayı) */
export interface PublicRoom {
  id: string;
  name: string;
  category: RoomCategory;
  online: number;
  maxMembers: number;
  expiresAt: number;
  phase: PomodoroPhase;
  running: boolean;
}

export interface PublicRoomList {
  rooms: PublicRoom[];
  serverNow: number;
  /** Yeni herkese açık oda kurulabilir mi (yönetici kapatabilir) */
  status: PublicRoomsStatus;
}

export interface PublicRoomsStatus {
  open: boolean;
  /** Kapalıyken gösterilecek uyarı */
  message: string;
}

export interface Member {
  id: string;
  nickname: string;
  role: Role;
  online: boolean;
}

/** Odaya yasaklanmış kişi (yalnızca sahip ve moderatörler görür; IP gösterilmez) */
export interface RoomBan {
  id: string;
  nickname: string;
  bannedAt: number | null;
}

export interface Channel {
  id: string;
  name: string;
  type: ChannelType;
  position: number;
}

export interface Attachment {
  id: string;
  kind: AttachmentKind;
  mime: string;
  filename: string;
  size: number;
  url: string;
}

export interface Message {
  id: string;
  channelId: string;
  memberId: string;
  nickname: string;
  content: string;
  attachment: Attachment | null;
  createdAt: number;
}

export interface PomodoroState {
  phase: PomodoroPhase;
  running: boolean;
  /** Çalışırken: fazın bittiği an (ms). */
  endsAt: number | null;
  /** Durakken: kalan süre (ms). */
  remainingMs: number;
  /** Tamamlanan odak seansı sayısı. */
  cycles: number;
}

/** Bir üyenin sesli kanal durumu (kim hangi kanalda, mikrofon/kamera/ekran açık mı). */
export interface VoiceState {
  memberId: string;
  channelId: string;
  muted: boolean;
  deafened: boolean;
  camera: boolean;
  screen: boolean;
}

export interface VoiceJoinInfo {
  url: string;
  token: string;
}

// ---------- Yapay zekâ asistanı ----------

/** İpucu: çözümü vermeden yol gösterir. Tam: adım adım çözüm. */
export type AiMode = "hint" | "full";
/** refused: ders dışı soru · blocked: güvenlik filtresi · error: teknik hata · note: selamlaşma gibi kısa karşılık (yapay zekâya gitmez) */
export type AiStatus = "streaming" | "done" | "refused" | "blocked" | "error" | "note";
/** ask: yeni soru · full: tam çözüm · similar: benzer alıştırma sorusu · simpler: daha basit anlatım */
export type AiAction = "ask" | "full" | "similar" | "simpler";
/** Alıştırma sorusunda cevabı sorudan ayıran işaret: arayüz cevabı "Cevabı göster" arkasına saklar. */
export const AI_ANSWER_MARK = "[[CEVAP]]";

export interface AiItem {
  id: string;
  memberId: string;
  nickname: string;
  question: string;
  mode: AiMode;
  action: AiAction;
  /** Soruya eklenen fotoğraf (küçültülmüş, data URL) */
  image: string | null;
  answer: string;
  status: AiStatus;
  createdAt: number;
  /** "Tam çözümü göster" ile önceki bir sorunun devamıysa */
  followUpOf: string | null;
}

export interface AiState {
  /** Sunucuda yapay zekâ anahtarı tanımlı mı */
  available: boolean;
  /** Oda sahibi/moderatör asistanı kapatmadıysa true */
  enabled: boolean;
  used: number;
  quota: number;
  busy: boolean;
  items: AiItem[];
}

export const AI_QUESTION_MAX = 2000;

// ---------- Deneme sınavı ----------

export type ExamQType = "mc" | "open";
/** running: süre işliyor · ended: bitti, puanlanıyor · published: sonuçlar herkese açık */
export type ExamStatus = "running" | "ended" | "published";
export const EXAM_LETTERS = ["A", "B", "C", "D", "E"] as const;
export const EXAM_LIMITS = { questions: 120, prompt: 1000, rubric: 2000, answer: 4000, title: 60, minMinutes: 1, maxMinutes: 240 } as const;

/** Herkesin gördüğü soru bilgisi (cevap anahtarı ve puanlama ölçütü YOK) */
export interface ExamQuestionPublic {
  type: ExamQType;
  prompt: string;
  maxPoints: number;
}
/** Moderatörün gördüğü tam soru */
export interface ExamQuestion extends ExamQuestionPublic {
  rubric: string;
  /** Test sorusu için doğru şık ("A"…"E"); henüz girilmediyse null */
  key: string | null;
}

export interface ExamInfo {
  id: string;
  title: string;
  status: ExamStatus;
  options: 4 | 5;
  /** Kaç yanlış bir doğruyu götürür: 0 = ceza yok, 3 = LGS, 4 = YKS/KPSS */
  penalty: 0 | 3 | 4;
  durationMin: number;
  startedAt: number;
  endsAt: number;
  endedAt: number | null;
  hideNames: boolean;
  createdBy: string;
  questions: ExamQuestionPublic[];
}

export type AiGradeStatus = "none" | "pending" | "done" | "error";

export interface ExamAnswer {
  q: number;
  choice: string | null;
  text: string;
  image: Attachment | null;
  aiScore: number | null;
  aiFeedback: string;
  aiStatus: AiGradeStatus;
  /** Moderatörün onayladığı puan */
  score: number | null;
}

export interface ExamResult {
  memberId: string;
  nickname: string;
  correct: number;
  wrong: number;
  blank: number;
  net: number;
  openScore: number;
  openMax: number;
  /** Her soru eşit ağırlıkta, 100 üzerinden */
  score100: number;
  rank: number;
}

export interface ExamView {
  exam: ExamInfo | null;
  /** Benim cevaplarım */
  mine: ExamAnswer[];
  submitted: boolean;
  /** Klasik cevaplarımın yapay zekâ ile puanlanmasına (yurt dışı aktarım) onay verdim mi */
  aiConsent: boolean;
  /** Yalnızca moderatörlere: tam sorular, herkesin ilerlemesi ve (sınav bitince) cevaplar */
  mod?: {
    questions: ExamQuestion[];
    progress: { memberId: string; nickname: string; answered: number; submitted: boolean }[];
    /** aiConsent false ise bu kişinin cevapları asistana gönderilmez, elle puanlanır */
    answers: { memberId: string; nickname: string; aiConsent: boolean; answers: ExamAnswer[] }[];
  };
  /** Yayımlandıktan sonra herkese */
  results?: ExamResult[];
  /** Yayımlandıktan sonra: doğru şıklar ve klasik soruların ölçütleri */
  key?: (string | null)[];
}

export interface RoomSnapshot {
  room: RoomInfo;
  me: Member;
  channels: Channel[];
  members: Member[];
  pomodoro: PomodoroState;
  voice: VoiceState[];
  doc: DocState | null;
  ai: AiState;
  serverNow: number;
  maxMembers: number;
  uploadMaxMb: number;
}

export interface RoomPreview {
  id: string;
  name: string;
  expiresAt: number;
  locked: boolean;
  online: number;
  maxMembers: number;
  serverNow: number;
}

// ---------- Beyaz tahta ----------

/** Tahtanın mantıksal boyutu: her ekranda aynı oranla ölçeklenir. */
export const BOARD_W = 1600;
export const BOARD_H = 1000;
export const BOARD_MAX_PAGES = 20;
export const BOARD_MAX_ITEMS_PER_PAGE = 2500;
export const BOARD_TEXT_MAX = 300;

export const BOARD_COLORS = ["#1b1f2a", "#2f6bff", "#e5484d", "#16a34a", "#f28c28", "#8e4ec6"] as const;
export const BOARD_HIGHLIGHTS = ["#ffe14d", "#6ee7a8", "#ff9ad5", "#7cc8ff"] as const;

export type BoardKind = "pen" | "highlighter" | "line" | "arrow" | "rect" | "ellipse" | "text";

export interface BoardItem {
  id: string;
  /** Boş/undefined: beyaz tahta. Dolu: üzerine çizilen PDF'in dosya kimliği. */
  doc?: string;
  page: number;
  memberId: string;
  kind: BoardKind;
  color: string;
  size: number;
  /** pen/highlighter: x,y,x,y… · şekiller: x1,y1,x2,y2 · text: x,y */
  points: number[];
  text?: string;
}

/** Belge sayfaları 1600 genişliğinde, yüksekliği sayfanın oranına göre; çok uzun sayfalar için üst sınır. */
export const DOC_MAX_H = 5000;
export const DOC_MAX_PAGES = 2000;

/** Sahnede (herkesin ortak gördüğü) açık PDF. */
export interface DocState {
  attachmentId: string;
  filename: string;
  url: string;
  page: number;
  presenterId: string;
}

export interface BoardState {
  pages: number;
  locked: boolean;
  items: BoardItem[];
}

export function canDrawOnBoard(role: Role, boardLocked: boolean) {
  return !boardLocked || canModerate(role);
}

export type Ack<T = undefined> = (res: { ok: true; data?: T } | { ok: false; error: string }) => void;

export function canModerate(role: Role) {
  return role === "owner" || role === "mod";
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Oda sahibi",
  mod: "Moderatör",
  member: "Üye",
};

// ---------- Oda Pass ----------

/** Bir Pass hakkının odaya eklediği süre (dakika) */
export const PASS_EXTEND_MIN = 120;
/** Oda en fazla bu kadar ileriye uzatılabilir (Pass'ler önceden yığılıp boşa harcanmasın) */
export const PASS_MAX_AHEAD_MIN = 6 * 60;

export interface PassPackage {
  id: string;
  credits: number;
  priceTry: number;
  label: string;
  note?: string;
}

export const PASS_PACKAGES: PassPackage[] = [
  { id: "p5", credits: 5, priceTry: 100, label: "5 Pass", note: "Pass başı 20 TL" },
  { id: "p12", credits: 12, priceTry: 200, label: "12 Pass", note: "2 Pass hediye · Pass başı 16,7 TL" },
];

export interface PassInfo {
  /** Kodun son 4 karakteri (tam kod sunucuda tutulmaz) */
  hint: string;
  credits: number;
  creditsLeft: number;
  status: "active" | "revoked";
  createdAt: number;
  uses: { roomName: string; nickname: string; at: number }[];
}

export interface RoomExtended {
  expiresAt: number;
  by: string;
  minutes: number;
}

// ---------- Ortak not defteri ----------

export type NoteKind = "text" | "image" | "drawing";

/** Çizimdeki tek bir çizgi: renk, kalınlık ve düz [x1, y1, x2, y2, ...] nokta listesi (mantıksal tuval) */
export interface NoteStroke {
  c: string;
  w: number;
  p: number[];
}

/** Çizim mantıksal olarak NOTE_DRAW_W genişliğinde ve h yüksekliğindedir; her ekranda orantılı ölçeklenir. */
export interface NoteDrawing {
  h: number;
  strokes: NoteStroke[];
}

export interface NoteBlock {
  id: string;
  kind: NoteKind;
  /** text: Markdown (LaTeX destekli) · image/drawing: isteğe bağlı açıklama */
  text: string;
  image: Attachment | null;
  drawing: NoteDrawing | null;
  position: number;
  authorId: string;
  authorName: string;
  updatedName: string;
  updatedAt: number;
}

export const NOTE_DRAW_W = 1000;
export const NOTE_COLORS = ["#1f2430", "#ff6b4a", "#3a7bff", "#1fa971", "#e5a400", "#c03fd6"] as const;
export const NOTE_LIMITS = {
  blocks: 150,
  text: 6000,
  caption: 200,
  strokes: 600,
  points: 40000,
  drawH: { min: 300, max: 1400 },
} as const;

// ---------- Paylaşılan not PDF'leri ----------

export const SHARE_LIMITS = { days: 7, perRoom: 10, maxMb: 20 } as const;

/** Link alındığında oluşturana dönen bilgi (key: silme/yükleme anahtarı, yalnızca onun tarayıcısında saklanır) */
export interface NoteShare {
  id: string;
  key: string;
  path: string;
  expiresAt: number;
}

/** Görüntüleme sayfası için herkese açık bilgi */
export interface SharedPdfInfo {
  id: string;
  roomName: string;
  size: number;
  createdAt: number;
  expiresAt: number;
}

// ---------- Hızlı anket ----------

export const POLL_LIMITS = {
  question: { min: 2, max: 140 },
  option: { max: 60 },
  options: { min: 2, max: 6 },
  /** Saniye; 0 = süresiz (anketi açan kişi bitirir) */
  durations: [0, 30, 60, 120, 300] as const,
};

/** Herkese giden anket görünümü: yalnızca sayılar, kimin ne dediği yok */
export interface PollView {
  id: string;
  question: string;
  options: string[];
  counts: number[];
  total: number;
  /** Anketi açanın takma adı */
  createdBy: string;
  createdAt: number;
  endsAt: number | null;
  ended: boolean;
}

/** Yalnızca oda sahibi ve moderatörler: her şıkka kimin oy verdiği */
export interface PollVoters {
  pollId: string;
  byOption: string[][];
}

export interface PollState {
  poll: PollView | null;
  myVote: number | null;
  voters: PollVoters | null;
}

// ---------- Geri bildirim (beta) ----------

export const FEEDBACK_KINDS = ["bug", "idea", "other"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const FEEDBACK_LIMITS = { message: { min: 10, max: 1000 }, email: 120 } as const;

export interface FeedbackItem {
  id: string;
  createdAt: number;
  kind: FeedbackKind;
  message: string;
  email: string | null;
  page: string | null;
  roomId: string | null;
  userAgent: string | null;
  ip: string;
  status: "open" | "done";
}

// ---------- Yönetimin odaya müdahalesi ----------

/** Site yönetiminin odaya gönderdiği uyarı/duyuru (odada "Yönetim" imzasıyla görünür, saklanmaz) */
export interface AdminNotice {
  id: string;
  text: string;
  at: number;
}
export const ADMIN_NOTICE_MAX = 300;
export const ADMIN_EXTEND_MINUTES = [30, 60, 120] as const;

/** Panelde oda ayrıntısı: kimler var (mesaj içeriği YOK) */
export interface AdminRoomDetail {
  id: string;
  name: string;
  createdAt: number;
  expiresAt: number;
  locked: boolean;
  isPublic: boolean;
  bans: number;
  members: {
    id: string;
    nickname: string;
    role: Role;
    online: boolean;
    ip: string;
    joinedAt: number;
    voice: string | null;
  }[];
}

// ---------- Kullanım istatistikleri (yalnızca toplam sayılar, kişisel veri yok) ----------

export const STAT_RANGES = [7, 30, 90] as const;

export interface UsageStats {
  days: { day: string; rooms: number; joins: number }[];
  totals: { metric: string; label: string; n: number }[];
  /** [haftanın günü 0=Pzt .. 6=Paz][saat 0..23] → katılım sayısı */
  heat: number[][];
  updatedAt: number;
}

// ---------- Sunucu sağlığı (yalnızca teknik veriler) ----------

export interface ServerHealth {
  at: number;
  host: { platform: string; cpus: number; cpuPct: number | null; load: number[] | null; memTotal: number; memFree: number; uptimeSec: number };
  app: { rss: number; heapUsed: number; uptimeSec: number; node: string };
  disk: { total: number; free: number; storageBytes: number } | null;
  db: { pingMs: number | null; sizeBytes: number | null };
  live: { sockets: number; rooms: number; online: number; voice: number };
  traffic:
    | { available: false; reason: string }
    | { available: true; month: string; txBytes: number; rxBytes: number; since: number; warnTb: number; critTb: number; quotaTb: number };
}

/** Bir odada aynı anda en fazla bu kadar kişi ekran paylaşabilir (sunucu ve internet yükü için) */
export const SCREEN_SHARE_MAX_PER_ROOM = 2;
