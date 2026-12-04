import type { Metadata } from "next";
import { AdminLogin } from "@/components/admin/AdminLogin";

export const metadata: Metadata = { title: "Yönetici girişi" };

export default function Page() {
  return <AdminLogin />;
}
