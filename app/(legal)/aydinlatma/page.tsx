import type { Metadata } from "next";

export const metadata: Metadata = { title: "KVKK Aydınlatma Metni" };

/**
 * Boş şablon: siteyi yayınlayan kişi kendi KVKK aydınlatma metnini buraya yazar.
 * Sitenin hangi kişisel verileri işlediği README.md içindeki "Veri saklama kuralları" bölümünde ve server/ klasöründe (ör. server/logs.ts, server/ipRetention.ts, server/ai.ts) görülebilir.
 */
export default function Page() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">KVKK Aydınlatma Metni</h1>
      <p>Bu sayfa henüz doldurulmadı.</p>
    </>
  );
}
