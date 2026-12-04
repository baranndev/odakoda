import type { Metadata } from "next";
import { RoomGate } from "@/components/room/RoomGate";

export const metadata: Metadata = {
  title: "Çalışma odası",
  // Oda linkleri arama motorlarına düşmesin
  robots: { index: false, follow: false },
};

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RoomGate roomId={id.toLowerCase()} />;
}
