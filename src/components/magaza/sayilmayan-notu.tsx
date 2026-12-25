import Link from "next/link";

import { belgeYolu, MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { fisTuruMu } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import type { OncekiKayit } from "@/lib/perakende/onay-noktalari";
import { onayNoktalariMetni } from "@/lib/perakende/onay-noktalari-metin";
import type { EksiNotu, SatirNotu } from "@/lib/perakende/sayilmayan-satir";
import { sayilmayanSatirMetni } from "@/lib/perakende/sayilmayan-satir-metin";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import type { SubeDili } from "@/lib/sube-tipi";

import { Zaman } from "./zaman";

/** Fark listesinde sayılmayan ürünün açıklaması (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı); söylenecek bir şey yoksa çizilmez */
export function SayilmayanNotu({ not, dil }: { not: SatirNotu | undefined; dil: SubeDili }) {
  if (!not) return null;
  const m = sayilmayanSatirMetni(dil).baska;
  const sm = sayimMetinleri(dil);
  return (
    <>
      {not.eksi ? <Eksi not={not.eksi} dil={dil} burada={not.burada} /> : null}
      {not.baska.map((x) => (
        <Link
          key={x.id}
          href={`${MAGAZA_SAYIM_YOLU}/${x.id}`}
          className="flex min-h-11 items-center self-start text-xs text-accent-ink underline underline-offset-2 [overflow-wrap:anywhere]"
          data-baska-sayim={x.id}
        >
          {m[x.tur](x.yer === undefined ? sm.belgeAdi(x.id) : `${sm.belgeAdi(x.id)} (${x.yer ?? sm.magaza})`, x.adet)}
        </Link>
      ))}
    </>
  );
}

function Eksi({ not, dil, burada }: { not: EksiNotu; dil: SubeDili; burada: boolean }) {
  const m = sayilmayanSatirMetni(dil).eksi;
  const stok = "stok" in not && not.stok !== null ? m.stok(not.stok, burada) : null;
  const say = ("say" in not ? not.say : not.tur === "simdi" || not.tur === "nedensiz") ? m.say(burada) : null;
  const sifir = "sifirlandi" in not ? m.denemedeSifirlandi : null;
  return (
    <p className="text-xs text-ink-soft" data-eksi-notu={not.tur}>
      {[m[not.tur](burada), sifir, stok && say ? `${stok}.` : stok, say].filter(Boolean).join(" ")}
    </p>
  );
}

/** Belgenin adı ("Sayım #5", "Mal kabul #7"), kişinin dilinde */
export function stokBelgesiAdi(tur: string, id: number, dil: SubeDili): string {
  return fisTuruMu(tur) ? fisMetinleri(dil).tur[tur].belgeAdi(id) : sayimMetinleri(dil).belgeAdi(id);
}

/** Ürünün stoğa daha önce girdiği belge: ne kadar, nerede ve ne zaman (docs/MAGAZA-STOK.md › Onaylamadan önce bakın) */
export function OncekiKayitNotu({ x, dil, yerel }: { x: OncekiKayit; dil: SubeDili; yerel: string }) {
  const ad = stokBelgesiAdi(x.tur, x.id, dil);
  const belge = x.yer === undefined ? ad : `${ad} (${x.yer ?? sayimMetinleri(dil).magaza})`;
  return (
    <span className="text-xs text-ink-soft [overflow-wrap:anywhere]" data-onceki-kayit={x.id}>
      <Link href={belgeYolu(x.tur, x.id)} className="inline-flex min-h-11 items-center text-accent-ink underline underline-offset-2">
        {x.tur === "sayim" ? sayilmayanSatirMetni(dil).baska.sayildi(belge, x.adet) : onayNoktalariMetni[dil].geldi(belge, x.adet)}
      </Link>{" "}
      <Zaman iso={x.an} yerel={yerel} saatli={false} />
    </span>
  );
}
