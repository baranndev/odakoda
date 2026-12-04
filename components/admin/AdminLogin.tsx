"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import { LogoMark } from "@/components/Logo";
import { Button, ErrorNote, Input, Label } from "@/components/ui";
import { adminApi } from "./adminApi";

type LoginResult = { username: string } | { twoFactor: true; ticket: string };

export function AdminLogin() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [ticket, setTicket] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Oturum zaten açıksa doğrudan panele
  useEffect(() => {
    void adminApi("/api/admin/me").then((r) => r.ok && router.replace("/admin"));
  }, [router]);

  const backToStart = (msg = "") => {
    setTicket(null);
    setCode("");
    setUseBackup(false);
    setPassword("");
    setError(msg);
  };

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const r = await adminApi<LoginResult>("/api/admin/login", { username, password });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      setPassword("");
      return;
    }
    if ("twoFactor" in r.data) {
      setTicket(r.data.ticket);
      setPassword("");
      return;
    }
    router.replace("/admin");
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !ticket) return;
    setBusy(true);
    setError("");
    const r = await adminApi("/api/admin/login/2fa", { ticket, code });
    setBusy(false);
    if (!r.ok) {
      setCode("");
      // Bilet düştüyse (süre doldu / çok deneme) ilk adıma dön
      if (/Baştan giriş yap/.test(r.error)) return backToStart(r.error);
      setError(r.error);
      return;
    }
    router.replace("/admin");
  };

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <div className="relative w-full max-w-[380px] animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <LogoMark className="size-12" />
          <h1 className="mt-5 text-2xl font-bold tracking-tight">Yönetim paneli</h1>
          <p className="mt-1.5 text-sm text-muted">
            {ticket ? "İki adımlı doğrulama" : "Yalnızca site yöneticileri içindir."}
          </p>
        </div>
        {!ticket ? (
          <form onSubmit={submitPassword} className="space-y-4 rounded-2xl border border-line bg-panel/90 p-6 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)] backdrop-blur">
            <div>
              <Label htmlFor="u">Kullanıcı adı</Label>
              <Input id="u" autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="p">Şifre</Label>
              <Input id="p" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <ErrorNote>{error}</ErrorNote>
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>
              <LockKeyhole className="size-4" />
              Giriş yap
            </Button>
          </form>
        ) : (
          <form onSubmit={submitCode} className="space-y-4 rounded-2xl border border-line bg-panel/90 p-6 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)] backdrop-blur">
            <div>
              <Label htmlFor="c">{useBackup ? "Yedek kod" : "Doğrulama kodu"}</Label>
              {useBackup ? (
                <Input
                  key="backup"
                  id="c"
                  autoComplete="off"
                  autoFocus
                  placeholder="XXXXX-XXXXX"
                  className="font-mono tracking-widest uppercase"
                  value={code}
                  onChange={(e) => setCode(e.target.value.slice(0, 16))}
                  required
                />
              ) : (
                <Input
                  key="totp"
                  id="c"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  placeholder="000000"
                  pattern="\d{6}"
                  maxLength={6}
                  className="text-center font-mono text-xl tracking-[0.5em]"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  required
                />
              )}
              <p className="mt-2 text-xs text-muted">
                {useBackup
                  ? "Kaydettiğin tek kullanımlık yedek kodlardan birini yaz."
                  : "Authenticator uygulamasındaki 6 haneli kodu yaz."}
              </p>
            </div>
            <ErrorNote>{error}</ErrorNote>
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>
              <ShieldCheck className="size-4" />
              Doğrula
            </Button>
            <div className="flex items-center justify-between text-xs">
              <button type="button" className="inline-flex items-center gap-1 text-muted hover:text-fg" onClick={() => backToStart()}>
                <ArrowLeft className="size-3.5" />
                Geri
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-muted hover:text-fg"
                onClick={() => {
                  setUseBackup((v) => !v);
                  setCode("");
                  setError("");
                }}
              >
                <KeyRound className="size-3.5" />
                {useBackup ? "Uygulama kodu kullan" : "Yedek kod kullan"}
              </button>
            </div>
          </form>
        )}
        <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-faint">
          <ShieldCheck className="size-3.5" />
          Tüm giriş denemeleri IP adresiyle kayıt altına alınır.
        </p>
      </div>
    </main>
  );
}
