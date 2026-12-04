import type { Metadata } from "next";
import { JoinRoomPage } from "@/components/JoinRoomPage";

export const metadata: Metadata = {
  title: "Odaya katıl",
  description: "Davet linkini ya da 8 haneli oda kodunu yazarak bir çalışma odasına katıl.",
};

export default function Page() {
  return <JoinRoomPage />;
}
