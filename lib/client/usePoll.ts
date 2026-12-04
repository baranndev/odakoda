"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Ack, PollState, PollView, PollVoters } from "@/lib/shared/types";

type AckRes<T> = Parameters<Ack<T>>[0];
type Call = <T = unknown>(event: string, payload?: unknown) => Promise<AckRes<T>>;

/** Odadaki hızlı anket: herkes sayıları, sahip ve moderatörler kimin ne dediğini de görür. */
export function usePoll({
  call,
  subscribe,
  connected,
  isMod,
  toast,
}: {
  call: Call;
  subscribe: (event: string, fn: (...args: any[]) => void) => () => void;
  connected: boolean;
  isMod: boolean;
  toast: (text: string, tone?: "error" | "ok") => void;
}) {
  const [poll, setPoll] = useState<PollView | null>(null);
  const [myVote, setMyVote] = useState<number | null>(null);
  const [voters, setVoters] = useState<PollVoters | null>(null);
  const pollId = useRef<string | null>(null);

  const apply = useCallback((p: PollView | null) => {
    // Yeni anket gelince önceki oy sıfırlanır
    if (p?.id !== pollId.current) {
      setMyVote(null);
      setVoters(null);
    }
    pollId.current = p?.id ?? null;
    setPoll(p);
  }, []);

  useEffect(() => {
    if (!connected) return;
    let alive = true;
    void call<PollState>("poll:get").then((r) => {
      if (!alive || !r.ok || !r.data) return;
      apply(r.data.poll);
      setMyVote(r.data.myVote);
      setVoters(r.data.voters);
    });
    const offUpdate = subscribe("poll:update", (p: PollView | null) => apply(p));
    const offVoters = subscribe("poll:voters", (v: PollVoters) => v.pollId === pollId.current && setVoters(v));
    return () => {
      alive = false;
      offUpdate();
      offVoters();
    };
    // Moderatör olunca kimin ne dediği de gelsin diye isMod değişince yeniden alınır
  }, [connected, isMod, call, subscribe, apply]);

  const vote = useCallback(
    async (option: number) => {
      if (!poll || poll.ended) return;
      const next = myVote === option ? null : option;
      const prev = myVote;
      setMyVote(next);
      const r = await call<number | null>("poll:vote", { pollId: poll.id, option: next });
      if (!r.ok) {
        setMyVote(prev);
        toast(r.error);
      }
    },
    [poll, myVote, call, toast],
  );

  const create = useCallback(
    async (body: { question: string; options: string[]; durationSec: number }) => {
      const r = await call("poll:create", body);
      if (!r.ok) toast(r.error);
      return r.ok;
    },
    [call, toast],
  );

  const end = useCallback(async () => {
    if (!poll) return;
    const r = await call("poll:end", { pollId: poll.id });
    if (!r.ok) toast(r.error);
  }, [poll, call, toast]);

  const clear = useCallback(async () => {
    if (!poll) return;
    const r = await call("poll:clear", { pollId: poll.id });
    if (!r.ok) toast(r.error);
  }, [poll, call, toast]);

  return { poll, myVote, voters, vote, create, end, clear };
}

export type PollApi = ReturnType<typeof usePoll>;
