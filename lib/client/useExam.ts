"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Ack, ExamAnswer, ExamView, Role } from "@/lib/shared/types";

type AckRes<T> = Parameters<Ack<T>>[0];
type Call = <T = unknown>(event: string, payload?: unknown) => Promise<AckRes<T>>;

const emptyAnswer = (q: number): ExamAnswer => ({
  q,
  choice: null,
  text: "",
  image: null,
  aiScore: null,
  aiFeedback: "",
  aiStatus: "none",
  score: null,
});

/**
 * Deneme sınavı durumu. Sunucu her değişiklikte "exam:changed" der; görünüm role göre yeniden istenir
 * (öğrenci cevap anahtarını hiç almaz, moderatör ilerlemeyi ve süre bitince cevapları alır).
 */
export function useExam({
  call,
  subscribe,
  connected,
  snapshotAt,
  role,
  toast,
}: {
  call: Call;
  subscribe: (event: string, fn: (...args: any[]) => void) => () => void;
  connected: boolean;
  /** Oda görüntüsü geldiği an: sunucu olay dinleyicilerini bundan önce kurmuş olur */
  snapshotAt: number | undefined;
  role: Role | undefined;
  toast: (text: string, tone?: "error" | "ok") => void;
}) {
  const [view, setView] = useState<ExamView | null>(null);
  const loading = useRef(false);
  const again = useRef(false);

  const load = useCallback(async () => {
    // Üst üste gelen yenileme isteklerini tek isteğe indir
    if (loading.current) return void (again.current = true);
    loading.current = true;
    const res = await call<ExamView>("exam:get");
    loading.current = false;
    if (res.ok && res.data) setView(res.data);
    if (again.current) {
      again.current = false;
      void load();
    }
  }, [call]);

  // Bağlanınca değil, oda görüntüsü gelince iste (yeniden bağlanmada da yeni görüntü gelir)
  useEffect(() => {
    if (connected && snapshotAt) void load();
  }, [connected, snapshotAt, load, role]);
  useEffect(() => subscribe("exam:changed", () => void load()), [subscribe, load]);

  const run = useCallback(
    async <T = unknown>(event: string, payload?: unknown, okText?: string) => {
      const res = await call<T>(event, payload);
      if (!res.ok) toast(res.error);
      else {
        if (okText) toast(okText, "ok");
        void load();
      }
      return res;
    },
    [call, toast, load],
  );

  /** Cevabı önce ekranda göster, sonra kaydet (bağlantı yavaşsa bile form hızlı tepki versin) */
  const answer = useCallback(
    async (q: number, patch: Partial<Pick<ExamAnswer, "choice" | "text">> & { attachmentId?: string | null; image?: ExamAnswer["image"] }) => {
      setView((v) => {
        if (!v) return v;
        const mine = [...v.mine];
        const i = mine.findIndex((a) => a.q === q);
        const cur = i >= 0 ? mine[i] : emptyAnswer(q);
        const next = { ...cur, ...("choice" in patch ? { choice: patch.choice ?? null } : {}), ...("text" in patch ? { text: patch.text ?? "" } : {}), ...("image" in patch ? { image: patch.image ?? null } : {}) };
        if (i >= 0) mine[i] = next;
        else mine.push(next);
        return { ...v, mine };
      });
      const { image: _img, ...payload } = patch;
      const res = await call("exam:answer", { q, ...payload });
      if (!res.ok) {
        toast(res.error);
        void load();
      }
      return res.ok;
    },
    [call, toast, load],
  );

  return { view, reload: load, run, answer };
}

export type ExamController = ReturnType<typeof useExam>;
