import fs from "node:fs/promises";
import { exec, one, rows } from "./db";
import { getAttachment, toAttachment, type AttachmentRow } from "./rooms";
import { newId } from "./util";
import { aiAvailable, gradeOpenAnswer } from "./ai";
import {
  EXAM_LETTERS,
  EXAM_LIMITS,
  canModerate,
  type AiGradeStatus,
  type ExamAnswer,
  type ExamInfo,
  type ExamQuestion,
  type ExamResult,
  type ExamStatus,
  type ExamView,
  type Role,
} from "../lib/shared/types";

/**
 * Deneme sınavı. Odada aynı anda tek deneme olur.
 * Test kısmı cevap anahtarıyla otomatik, klasik kısım yapay zekâ ÖNERİSİ + moderatör ONAYI ile puanlanır.
 * Cevaplar oda silinince CASCADE ile silinir; loglara yalnızca künye yazılır.
 */

export class ExamError extends Error {}

type ExamRow = {
  id: string;
  room_id: string;
  title: string;
  status: ExamStatus;
  options: number;
  penalty: number;
  duration_min: number;
  started_at: number;
  ends_at: number;
  ended_at: number | null;
  hide_names: number;
  created_by: string;
  questions: string;
};

type AnswerRow = {
  member_id: string;
  q: number;
  choice: string | null;
  text: string | null;
  attachment_id: string | null;
  ai_score: string | number | null;
  ai_feedback: string | null;
  ai_status: AiGradeStatus;
  score: string | number | null;
};

const num = (v: string | number | null) => (v === null ? null : Number(v));

function toInfo(r: ExamRow): ExamInfo {
  const qs = JSON.parse(r.questions) as ExamQuestion[];
  return {
    id: r.id,
    title: r.title,
    status: r.status,
    options: r.options === 4 ? 4 : 5,
    penalty: r.penalty === 3 ? 3 : r.penalty === 4 ? 4 : 0,
    durationMin: r.duration_min,
    startedAt: r.started_at,
    endsAt: r.ends_at,
    endedAt: r.ended_at,
    hideNames: !!r.hide_names,
    createdBy: r.created_by,
    questions: qs.map(({ type, prompt, maxPoints }) => ({ type, prompt, maxPoints })),
  };
}

export async function getExamRow(roomId: string) {
  return one<ExamRow>("SELECT * FROM exams WHERE room_id = ? ORDER BY started_at DESC LIMIT 1", [roomId]);
}

/** Süre işleyen bir deneme var mı (asistan bu sırada kapalıdır) */
export async function hasRunningExam(roomId: string) {
  const r = await one<{ n: number }>("SELECT COUNT(*) n FROM exams WHERE room_id = ? AND status = 'running'", [roomId]);
  return (r?.n ?? 0) > 0;
}

// ---------- Oluşturma ----------

export function sanitizeQuestions(raw: unknown, options: number): ExamQuestion[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new ExamError("En az bir soru ekle.");
  if (raw.length > EXAM_LIMITS.questions) throw new ExamError(`En fazla ${EXAM_LIMITS.questions} soru olabilir.`);
  const letters = EXAM_LETTERS.slice(0, options) as readonly string[];
  return raw.map((r, i) => {
    const q = (r ?? {}) as Record<string, unknown>;
    const type = q.type === "open" ? "open" : "mc";
    const prompt = String(q.prompt ?? "").trim().slice(0, EXAM_LIMITS.prompt);
    const rubric = String(q.rubric ?? "").trim().slice(0, EXAM_LIMITS.rubric);
    if (type === "open") {
      const maxPoints = Math.round(Number(q.maxPoints));
      if (!Number.isFinite(maxPoints) || maxPoints < 1 || maxPoints > 100) throw new ExamError(`${i + 1}. soru: puan 1–100 arası olmalı.`);
      if (!prompt) throw new ExamError(`${i + 1}. klasik sorunun metnini yaz (asistan puanlarken buna bakar).`);
      return { type, prompt, maxPoints, rubric, key: null };
    }
    const key = typeof q.key === "string" && letters.includes(q.key) ? q.key : null;
    return { type, prompt, maxPoints: 1, rubric: "", key };
  });
}

export async function createExam(
  roomId: string,
  memberId: string,
  body: { title?: unknown; durationMin?: unknown; options?: unknown; penalty?: unknown; questions?: unknown },
) {
  const cur = await getExamRow(roomId);
  if (cur && cur.status !== "published") throw new ExamError("Odada bitmemiş bir deneme var. Önce onu bitirip sonuçlarını yayımla ya da sil.");
  const options = body.options === 4 ? 4 : 5;
  const questions = sanitizeQuestions(body.questions, options);
  const durationMin = Math.round(Number(body.durationMin));
  if (!Number.isFinite(durationMin) || durationMin < EXAM_LIMITS.minMinutes || durationMin > EXAM_LIMITS.maxMinutes)
    throw new ExamError(`Süre ${EXAM_LIMITS.minMinutes}–${EXAM_LIMITS.maxMinutes} dakika arası olmalı.`);
  // Oda silinince deneme de silinir: deneme odanın kalan süresinden uzun olamaz (1 dk pay)
  const room = await one<{ expires_at: number }>("SELECT expires_at FROM rooms WHERE id = ?", [roomId]);
  const leftMin = room ? Math.floor((room.expires_at - Date.now()) / 60_000) - 1 : 0;
  if (durationMin > leftMin)
    throw new ExamError(
      leftMin < EXAM_LIMITS.minMinutes
        ? "Odanın süresi bitmek üzere; yeni deneme başlatılamaz."
        : `Odanın kapanmasına ${leftMin + 1} dakika var; deneme en fazla ${leftMin} dakika olabilir.`,
    );
  const title = String(body.title ?? "").trim().slice(0, EXAM_LIMITS.title) || "Deneme sınavı";
  if (cur) await exec("DELETE FROM exams WHERE id = ?", [cur.id]);
  const now = Date.now();
  const id = newId();
  await exec(
    `INSERT INTO exams (id, room_id, title, status, options, penalty, duration_min, started_at, ends_at, created_by, questions)
     VALUES (?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?)`,
    [id, roomId, title, options, body.penalty === 0 || body.penalty === 3 ? body.penalty : 4, durationMin, now, now + durationMin * 60_000, memberId, JSON.stringify(questions)],
  );
  return id;
}

export async function discardExam(roomId: string) {
  await exec("DELETE FROM exams WHERE room_id = ?", [roomId]);
}

// ---------- Cevaplama ----------

async function runningExam(roomId: string) {
  const ex = await getExamRow(roomId);
  if (!ex) throw new ExamError("Odada deneme yok.");
  if (ex.status !== "running" || Date.now() > ex.ends_at) throw new ExamError("Süre doldu, cevaplar artık değiştirilemez.");
  return ex;
}

export async function saveAnswer(
  roomId: string,
  memberId: string,
  body: { q?: unknown; choice?: unknown; text?: unknown; attachmentId?: unknown },
) {
  const ex = await runningExam(roomId);
  const sub = await one("SELECT 1 FROM exam_submissions WHERE exam_id = ? AND member_id = ?", [ex.id, memberId]);
  if (sub) throw new ExamError("Sınavı teslim ettin; cevaplar artık değiştirilemez.");
  const qs = JSON.parse(ex.questions) as ExamQuestion[];
  const q = Number(body.q);
  if (!Number.isInteger(q) || q < 0 || q >= qs.length) throw new ExamError("Geçersiz soru.");

  if (qs[q].type === "mc") {
    const letters = EXAM_LETTERS.slice(0, ex.options) as readonly string[];
    const choice = body.choice === null || body.choice === "" ? null : String(body.choice);
    if (choice !== null && !letters.includes(choice)) throw new ExamError("Geçersiz şık.");
    await exec(
      `INSERT INTO exam_answers (exam_id, member_id, q, choice) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE choice = VALUES(choice)`,
      [ex.id, memberId, q, choice],
    );
    return;
  }

  const text = typeof body.text === "string" ? body.text.replace(/\u0000/g, "").slice(0, EXAM_LIMITS.answer) : undefined;
  let attachmentId: string | null | undefined;
  if (body.attachmentId === null) attachmentId = null;
  else if (typeof body.attachmentId === "string") {
    const a = await getAttachment(body.attachmentId);
    if (!a || a.room_id !== roomId || a.member_id !== memberId || a.kind !== "image") throw new ExamError("Fotoğraf geçersiz.");
    await exec("UPDATE attachments SET used = 1 WHERE id = ?", [a.id]);
    attachmentId = a.id;
  }
  await exec(
    `INSERT INTO exam_answers (exam_id, member_id, q, text, attachment_id) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE text = COALESCE(?, text), attachment_id = IF(?, ?, attachment_id)`,
    [ex.id, memberId, q, text ?? "", attachmentId ?? null, text ?? null, attachmentId !== undefined ? 1 : 0, attachmentId ?? null],
  );
}

/**
 * Öğrencinin klasik cevaplarının yapay zekâya (yurt dışı) gönderilmesine onayı. Sonuçlar yayımlanana kadar
 * verilebilir ya da geri alınabilir; geri alınırsa sonraki puanlamalarda cevabı gönderilmez.
 * Daha önce gönderilmiş bir cevap geri çağrılamaz. Değişti mi döner.
 */
export async function setAiConsent(roomId: string, memberId: string, on: boolean) {
  const ex = await getExamRow(roomId);
  if (!ex || ex.status === "published") throw new ExamError("Bu denemede onay artık değiştirilemez.");
  const r = on
    ? await exec("INSERT IGNORE INTO exam_ai_consents (exam_id, member_id, consented_at) VALUES (?, ?, ?)", [ex.id, memberId, Date.now()])
    : await exec("DELETE FROM exam_ai_consents WHERE exam_id = ? AND member_id = ?", [ex.id, memberId]);
  return r.affectedRows > 0;
}

export async function submitExam(roomId: string, memberId: string) {
  const ex = await runningExam(roomId);
  await exec("INSERT IGNORE INTO exam_submissions (exam_id, member_id, submitted_at) VALUES (?, ?, ?)", [ex.id, memberId, Date.now()]);
}

// ---------- Bitirme ----------

export async function endExam(roomId: string) {
  const ex = await getExamRow(roomId);
  if (!ex || ex.status !== "running") throw new ExamError("Süre işleyen bir deneme yok.");
  await exec("UPDATE exams SET status = 'ended', ended_at = ? WHERE id = ?", [Date.now(), ex.id]);
  return ex.id;
}

/** Süresi dolan denemeleri bitirir; bitirilen odaların listesini döner. */
export async function endExpiredExams() {
  const list = await rows<{ id: string; room_id: string }>("SELECT id, room_id FROM exams WHERE status = 'running' AND ends_at <= ?", [Date.now()]);
  for (const e of list) await exec("UPDATE exams SET status = 'ended', ended_at = ends_at WHERE id = ? AND status = 'running'", [e.id]);
  return list.map((e) => e.room_id);
}

// ---------- Cevap anahtarı ve puanlama (moderatör) ----------

export async function setKey(roomId: string, key: unknown) {
  const ex = await getExamRow(roomId);
  if (!ex || ex.status === "published") throw new ExamError("Yayımlanmış denemenin anahtarı değiştirilemez.");
  if (!Array.isArray(key)) throw new ExamError("Geçersiz cevap anahtarı.");
  const qs = JSON.parse(ex.questions) as ExamQuestion[];
  const letters = EXAM_LETTERS.slice(0, ex.options) as readonly string[];
  qs.forEach((q, i) => {
    if (q.type !== "mc") return;
    const k = key[i];
    q.key = typeof k === "string" && letters.includes(k) ? k : null;
  });
  await exec("UPDATE exams SET questions = ? WHERE id = ?", [JSON.stringify(qs), ex.id]);
}

async function endedExam(roomId: string) {
  const ex = await getExamRow(roomId);
  if (!ex || ex.status !== "ended") throw new ExamError("Puanlama yalnızca deneme bittikten sonra, yayımlanmadan önce yapılabilir.");
  return ex;
}

export async function setScore(roomId: string, body: { memberId?: unknown; q?: unknown; score?: unknown }) {
  const ex = await endedExam(roomId);
  const qs = JSON.parse(ex.questions) as ExamQuestion[];
  const q = Number(body.q);
  if (!Number.isInteger(q) || !qs[q] || qs[q].type !== "open") throw new ExamError("Geçersiz soru.");
  const score = body.score === null ? null : Number(body.score);
  if (score !== null && (!Number.isFinite(score) || score < 0 || score > qs[q].maxPoints))
    throw new ExamError(`Puan 0–${qs[q].maxPoints} arası olmalı.`);
  const memberId = String(body.memberId ?? "");
  await exec(
    `INSERT INTO exam_answers (exam_id, member_id, q, text, score) VALUES (?, ?, ?, '', ?)
     ON DUPLICATE KEY UPDATE score = VALUES(score)`,
    [ex.id, memberId, q, score === null ? null : Math.round(score * 2) / 2],
  );
}

/** Bir sorudaki (ya da tüm sorulardaki) yapay zekâ önerilerini onaylar. */
export async function approveAll(roomId: string, q: number | null) {
  const ex = await endedExam(roomId);
  const r = await exec(
    `UPDATE exam_answers SET score = ai_score WHERE exam_id = ? AND score IS NULL AND ai_score IS NOT NULL ${q === null ? "" : "AND q = ?"}`,
    q === null ? [ex.id] : [ex.id, q],
  );
  return r.affectedRows;
}

/**
 * Klasik cevapları yapay zekâya puanlatır (yalnızca ÖNERİ). Arka planda çalışır;
 * her cevap bitince onChange çağrılır. Daha önce önerilmiş ya da onaylanmış cevaplar atlanır.
 */
export async function startAiGrading(roomId: string, onChange: () => void) {
  if (!aiAvailable()) throw new ExamError("Asistan bu sunucuda etkin değil; klasik cevapları elle puanlayabilirsin.");
  const ex = await endedExam(roomId);
  const qs = JSON.parse(ex.questions) as ExamQuestion[];
  const open = qs.map((q, i) => (q.type === "open" ? i : -1)).filter((i) => i >= 0);
  if (!open.length) throw new ExamError("Bu denemede klasik soru yok.");
  // Yalnızca yurt dışı aktarıma onay veren öğrencilerin cevapları (KVKK m.9)
  const where = `exam_id = ? AND q IN (?) AND score IS NULL AND ai_status IN ('none','error')
       AND (COALESCE(text,'') <> '' OR attachment_id IS NOT NULL)
       AND member_id IN (SELECT member_id FROM exam_ai_consents WHERE exam_id = ?)`;
  const todo = await rows<AnswerRow>(`SELECT * FROM exam_answers WHERE ${where}`, [ex.id, open, ex.id]);
  if (!todo.length) throw new ExamError("Asistana gönderilebilecek cevap yok: kalan cevapların sahipleri yapay zekâ puanlamasına onay vermedi. Elle puanla.");
  await exec(`UPDATE exam_answers SET ai_status = 'pending' WHERE ${where}`, [ex.id, open, ex.id]);
  onChange();

  void (async () => {
    // Aynı anda en fazla 3 istek: hızlı ama sağlayıcıyı zorlamadan
    const queue = [...todo];
    const worker = async () => {
      for (let a = queue.shift(); a; a = queue.shift()) {
        const q = qs[a.q];
        let image: { mime: string; data: string } | null = null;
        if (a.attachment_id) {
          const att = await getAttachment(a.attachment_id).catch(() => undefined);
          if (att) image = { mime: att.mime, data: (await fs.readFile(att.storage_path).catch(() => Buffer.alloc(0))).toString("base64") };
        }
        const res = await gradeOpenAnswer({ prompt: q.prompt, rubric: q.rubric, maxPoints: q.maxPoints, text: a.text ?? "", image }).catch(() => null);
        if (res)
          await exec("UPDATE exam_answers SET ai_score = ?, ai_feedback = ?, ai_status = 'done' WHERE exam_id = ? AND member_id = ? AND q = ?", [
            res.score,
            res.feedback,
            ex.id,
            a.member_id,
            a.q,
          ]);
        else await exec("UPDATE exam_answers SET ai_status = 'error' WHERE exam_id = ? AND member_id = ? AND q = ?", [ex.id, a.member_id, a.q]);
        onChange();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  })().catch((err) => console.error("[deneme puanlama]", err));
  return todo.length;
}

// ---------- Yayımlama ve sonuçlar ----------

export async function publishExam(roomId: string, hideNames: boolean, memberIds: string[]) {
  const ex = await endedExam(roomId);
  const qs = JSON.parse(ex.questions) as ExamQuestion[];
  const missingKey = qs.findIndex((q) => q.type === "mc" && !q.key);
  if (missingKey >= 0) throw new ExamError(`${missingKey + 1}. sorunun cevap anahtarı eksik.`);
  const open = qs.map((q, i) => (q.type === "open" ? i : -1)).filter((i) => i >= 0);
  if (open.length) {
    // Boş bırakılan klasik cevaplar 0 puan
    for (const m of memberIds)
      for (const q of open)
        await exec(
          `INSERT INTO exam_answers (exam_id, member_id, q, text, score) VALUES (?, ?, ?, '', 0)
           ON DUPLICATE KEY UPDATE score = IF(score IS NULL AND COALESCE(text,'') = '' AND attachment_id IS NULL, 0, score)`,
          [ex.id, m, q],
        );
    const waiting = await one<{ n: number }>("SELECT COUNT(*) n FROM exam_answers WHERE exam_id = ? AND q IN (?) AND score IS NULL", [ex.id, open]);
    if ((waiting?.n ?? 0) > 0) throw new ExamError(`${waiting!.n} klasik cevap henüz onaylanmadı.`);
  }
  await exec("UPDATE exams SET status = 'published', hide_names = ? WHERE id = ?", [hideNames ? 1 : 0, ex.id]);
}

function computeResults(qs: ExamQuestion[], penalty: number, byMember: Map<string, { nickname: string; answers: Map<number, AnswerRow> }>) {
  const mcCount = qs.filter((q) => q.type === "mc").length;
  const openMax = qs.reduce((s, q) => s + (q.type === "open" ? q.maxPoints : 0), 0);
  const list: ExamResult[] = [...byMember.entries()].map(([memberId, m]) => {
    let correct = 0;
    let wrong = 0;
    let openScore = 0;
    let openRatio = 0;
    qs.forEach((q, i) => {
      const a = m.answers.get(i);
      if (q.type === "mc") {
        if (!a?.choice) return;
        if (a.choice === q.key) correct++;
        else wrong++;
      } else {
        const s = num(a?.score ?? null) ?? 0;
        openScore += s;
        openRatio += s / q.maxPoints;
      }
    });
    const blank = mcCount - correct - wrong;
    const net = penalty ? Math.max(0, correct - wrong / penalty) : correct;
    const score100 = qs.length ? Math.round(((net + openRatio) / qs.length) * 1000) / 10 : 0;
    return { memberId, nickname: m.nickname, correct, wrong, blank, net: Math.round(net * 100) / 100, openScore, openMax, score100, rank: 0 };
  });
  list.sort((a, b) => b.score100 - a.score100);
  list.forEach((r, i) => (r.rank = i > 0 && r.score100 === list[i - 1].score100 ? list[i - 1].rank : i + 1));
  return list;
}

// ---------- Görünüm (role göre) ----------

async function answersOf(examId: string, memberId?: string) {
  const list = await rows<AnswerRow & { a_id: string | null; a_kind: AttachmentRow["kind"] | null; a_mime: string | null; a_filename: string | null; a_size: number | null }>(
    `SELECT e.*, a.id a_id, a.kind a_kind, a.mime a_mime, a.filename a_filename, a.size a_size
       FROM exam_answers e LEFT JOIN attachments a ON a.id = e.attachment_id
      WHERE e.exam_id = ? ${memberId ? "AND e.member_id = ?" : ""}`,
    memberId ? [examId, memberId] : [examId],
  );
  return list;
}

const toAnswer = (r: Awaited<ReturnType<typeof answersOf>>[number]): ExamAnswer => ({
  q: r.q,
  choice: r.choice,
  text: r.text ?? "",
  image: r.a_id ? toAttachment({ id: r.a_id, kind: r.a_kind!, mime: r.a_mime!, filename: r.a_filename!, size: r.a_size! }) : null,
  aiScore: num(r.ai_score),
  aiFeedback: r.ai_feedback ?? "",
  aiStatus: r.ai_status,
  score: num(r.score),
});

export async function examView(roomId: string, me: { id: string; role: Role }, members: { id: string; nickname: string; online: boolean }[]): Promise<ExamView> {
  const ex = await getExamRow(roomId);
  if (!ex) return { exam: null, mine: [], submitted: false, aiConsent: false };
  const info = toInfo(ex);
  const qs = JSON.parse(ex.questions) as ExamQuestion[];
  const isMod = canModerate(me.role);
  const all = await answersOf(ex.id);
  const subs = new Set((await rows<{ member_id: string }>("SELECT member_id FROM exam_submissions WHERE exam_id = ?", [ex.id])).map((s) => s.member_id));
  const consents = new Set((await rows<{ member_id: string }>("SELECT member_id FROM exam_ai_consents WHERE exam_id = ?", [ex.id])).map((c) => c.member_id));
  const nick = new Map(members.map((m) => [m.id, m.nickname]));

  const view: ExamView = {
    exam: info,
    mine: all.filter((a) => a.member_id === me.id).map(toAnswer),
    submitted: subs.has(me.id),
    aiConsent: consents.has(me.id),
  };

  // Katılımcılar: cevap verenler + teslim edenler + şu an çevrimiçi olanlar (sahip/moderatör hariç değil)
  const participantIds = new Set<string>([...all.map((a) => a.member_id), ...subs]);
  if (ex.status === "running") members.filter((m) => m.online).forEach((m) => participantIds.add(m.id));

  if (isMod) {
    const answered = new Map<string, number>();
    for (const a of all) if (a.choice || a.text || a.attachment_id) answered.set(a.member_id, (answered.get(a.member_id) ?? 0) + 1);
    view.mod = {
      questions: qs,
      progress: [...participantIds].map((id) => ({ memberId: id, nickname: nick.get(id) ?? "?", answered: answered.get(id) ?? 0, submitted: subs.has(id) })),
      // Cevaplar yalnızca süre bitince görünür (kopya olmasın)
      answers:
        ex.status === "running"
          ? []
          : [...participantIds].map((id) => ({
              memberId: id,
              nickname: nick.get(id) ?? "?",
              aiConsent: consents.has(id),
              answers: all.filter((a) => a.member_id === id).map(toAnswer),
            })),
    };
  }

  if (ex.status === "published") {
    const byMember = new Map<string, { nickname: string; answers: Map<number, AnswerRow> }>();
    for (const id of participantIds) byMember.set(id, { nickname: nick.get(id) ?? "?", answers: new Map() });
    for (const a of all) byMember.get(a.member_id)?.answers.set(a.q, a);
    const results = computeResults(qs, info.penalty, byMember);
    view.results = info.hideNames && !isMod ? results.map((r) => (r.memberId === me.id ? r : { ...r, nickname: `${r.rank}. sıradaki katılımcı` })) : results;
    view.key = qs.map((q) => (q.type === "mc" ? q.key : q.rubric || null));
  }
  return view;
}

export const examParticipants = async (roomId: string) => {
  const ex = await getExamRow(roomId);
  if (!ex) return [];
  const list = await rows<{ member_id: string }>(
    "SELECT DISTINCT member_id FROM exam_answers WHERE exam_id = ? UNION SELECT member_id FROM exam_submissions WHERE exam_id = ?",
    [ex.id, ex.id],
  );
  return list.map((l) => l.member_id);
};
