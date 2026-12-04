import type { Metadata } from "next";
import { CreateRoomPage } from "@/components/CreateRoomPage";

export const metadata: Metadata = {
  title: "Oda oluştur",
  description: "Üyelik olmadan 30 dakikalık bir çalışma odası kur, linki arkadaşlarına gönder.",
};

export default function Page() {
  return <CreateRoomPage />;
}
