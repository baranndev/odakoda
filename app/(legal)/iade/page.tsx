import type { Metadata } from "next";

export const metadata: Metadata = { title: "İade Politikası" };

/**
 * Boş şablon: siteyi yayınlayan kişi kendi iade politikasını buraya yazar.
 * Bu sürümde ödeme altyapısı yoktur; ücretli satış eklenirse bu sayfa doldurulmalıdır.
 */
export default function Page() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">İade Politikası</h1>
      <p>Bu sayfa henüz doldurulmadı.</p>
    </>
  );
}
