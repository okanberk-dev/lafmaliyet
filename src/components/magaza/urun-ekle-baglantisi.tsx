import { Plus } from "lucide-react";
import Link from "next/link";

import { yeniUrunYolu } from "@/lib/perakende/magaza-ekranlari";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";

/** Belgenin bilinmeyen barkod satırında "Ürün ekle" (yalnız katalog.yonet): barkodu dolu yeni ürün formu; kayıtla okutma eşleşir */
export function UrunEkleBaglantisi({ barkod, dil }: { barkod: string; dil: SubeDili }) {
  const m = urunMetinleri(dil);
  return (
    <Link
      href={yeniUrunYolu(barkod)}
      aria-label={`${m.urunEkle}: ${barkod}`}
      className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken"
      data-urun-ekle=""
    >
      <Plus size={16} aria-hidden="true" />
      {m.urunEkle}
    </Link>
  );
}
