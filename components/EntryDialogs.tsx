"use client";

import Link from "next/link";
import { DoorOpen, Plus } from "lucide-react";
import { Checkbox, Input, Label, buttonClass } from "./ui";
import { LIMITS } from "@/lib/shared/types";

export function ConsentFields({
  terms,
  privacy,
  setTerms,
  setPrivacy,
}: {
  terms: boolean;
  privacy: boolean;
  setTerms: (v: boolean) => void;
  setPrivacy: (v: boolean) => void;
}) {
  const link = "font-medium text-fg underline decoration-line underline-offset-4 hover:decoration-focus";
  return (
    <div className="space-y-2.5 rounded-xl border border-line-soft bg-ink/40 p-3.5">
      <Checkbox id="c-terms" checked={terms} onChange={setTerms}>
        <Link href="/kosullar" target="_blank" className={link}>
          Kullanım Koşulları
        </Link>
        &apos;nı okudum ve kabul ediyorum.
      </Checkbox>
      <Checkbox id="c-privacy" checked={privacy} onChange={setPrivacy}>
        <Link href="/aydinlatma" target="_blank" className={link}>
          KVKK Aydınlatma Metni
        </Link>
        &apos;ni okudum.
      </Checkbox>
    </div>
  );
}

export function NicknameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <Label htmlFor="nick">Takma adın</Label>
      <Input
        id="nick"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={LIMITS.nickname.max}
        placeholder="Örn. Elif"
        autoComplete="nickname"
      />
    </div>
  );
}

export function HomeActions({
  size = "lg",
  only,
  className,
}: {
  size?: "sm" | "md" | "lg";
  /** Yalnızca "Oda oluştur" düğmesi (ör. üst menü) */
  only?: "create";
  className?: string;
}) {
  if (only === "create")
    return (
      <Link href="/olustur" className={buttonClass("primary", size, className)}>
        <Plus className="size-4" /> Oda oluştur
      </Link>
    );
  return (
    <div className={className ?? "flex flex-col gap-3 sm:flex-row"}>
      <Link href="/olustur" className={buttonClass("primary", size)}>
        <Plus className="size-[18px]" /> Oda oluştur
      </Link>
      <Link href="/katil" className={buttonClass("secondary", size)}>
        <DoorOpen className="size-[18px]" /> Odaya katıl
      </Link>
    </div>
  );
}
