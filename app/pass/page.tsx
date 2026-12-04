import type { Metadata } from "next";
import { Suspense } from "react";
import { PassPage } from "@/components/pass/PassPage";

export const metadata: Metadata = {
  title: "Oda Pass",
  description: "Süre bitince odanı kapatma: bir Oda Pass, odayı herkes için 2 saat uzatır. Üyelik ve abonelik yok.",
};

export default function Page() {
  return (
    <Suspense>
      <PassPage />
    </Suspense>
  );
}
