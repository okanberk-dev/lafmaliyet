"use client";

import { Smartphone } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { fisMetinleri, kuyrukRedMetni } from "@/lib/perakende/mal-kabul-metin";
import { belgeYolu } from "@/lib/perakende/magaza-ekranlari";
import {
  KUYRUK_ONEKI,
  kuyrukAnahtari,
  kuyrukGostergesi,
  kuyrukOku,
  reddedilenleriTemizle,
  reddedilenSatirlari,
  telefondakiKuyruklar,
  type ReddedilenSatir,
  type TelefondakiKuyruk,
} from "@/lib/perakende/sayim-kuyruk";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import { cihazKimligi, depoAc } from "./sayim-depo";
import { kuyruguGonder } from "./sayim-gonder";

/**
 * Bu telefonda bekleyen öbür kuyruklar (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu › Kuyruk): kişinin başka sayımlarında
 * kalmış okutmalar (sekme kapanmış, sayım kapanmış ya da yenisi açılmış) ve başka hesapların bekleyen okutmaları. Kişinin aynı
 * mağazadaki kuyrukları açılışta, bağlantı gelince ve sayfa görünür olunca arka planda gönderilir: kapanmış sayımın okutmaları
 * "yazılamadı" diye kalır ve o sayımın ekranında nedeniyle listelenir. Başka hesabın okutmaları gönderilmez (o kişinin adına
 * yazılmaz), yalnız sayısı görünür. Hiçbiri yoksa hiçbir şey çizilmez. Sayımlar listesinde ve sayım ekranında (o sayımın kendi
 * kuyruğu hariç); mal kabul ve stok çıkışı (KP-49) da aynı kuyruktadır, adı ve bağlantısı türüne göre.
 *
 * `bu`: kapanmış belgenin kendi ekranı (tamamlanmış mal kabul ve çıkış, bitmiş sayım). O belgenin kuyruğu da gönderilir; yazılmayan
 * okutmaları burada nedeniyle listelenir ve "Listeden kaldır" ile telefondan silinir, bağlantı aynı sayfaya dönmez
 */
export function TelefondakiKuyruklar({ kisiId, sube, dil, haric, bu, className }: { kisiId: number; sube: string; dil: SubeDili; haric?: number; bu?: number; className?: string }) {
  const m = sayimMetinleri(dil);
  const fm = fisMetinleri(dil);
  const [g, setG] = useState<{ kendi: TelefondakiKuyruk[]; baskaHesap: number }>({ kendi: [], baskaHesap: 0 });
  const [buRed, setBuRed] = useState<ReddedilenSatir[]>([]);
  const calisiyor = useRef(false);

  const tara = useCallback(async () => {
    if (calisiyor.current) return;
    calisiyor.current = true;
    try {
      const depo = await depoAc();
      let liste = telefondakiKuyruklar(await depo.tara(KUYRUK_ONEKI));
      const gonderilecek = kuyrukGostergesi(liste, kisiId, haric).kendi.filter((k) => k.bekleyen > 0 && k.sube === sube);
      if (gonderilecek.length && navigator.onLine) {
        const cihaz = cihazKimligi();
        for (const k of gonderilecek) await kuyruguGonder(depo, { anahtar: k.anahtar, kisi: k.kisi, belge: k.belge, sube, cihaz });
        liste = telefondakiKuyruklar(await depo.tara(KUYRUK_ONEKI));
      }
      setG(kuyrukGostergesi(liste, kisiId, haric));
      setBuRed(bu ? reddedilenSatirlari(kuyrukOku(await depo.oku(kuyrukAnahtari(kisiId, bu)), kisiId, bu)) : []);
    } catch {
      // depo yok: gösterge çizilmez
    } finally {
      calisiyor.current = false;
    }
  }, [kisiId, sube, haric, bu]);

  // Kapanmış belge bağlantı yokken okutma sayfası olarak açılmasın (use-okutma-kabugu.ts yalnız açık okutma ekranında çalışır)
  useEffect(() => {
    if (bu) void import("./okutma-kabugu-deposu").then((d) => d.kabukKaydiSil(bu)).catch(() => undefined);
  }, [bu]);

  const kaldir = async () => {
    if (!bu) return;
    try {
      const depo = await depoAc();
      await depo.degistir(kuyrukAnahtari(kisiId, bu), (ham) => reddedilenleriTemizle(kuyrukOku(ham, kisiId, bu)));
    } catch {
      // depo yok: liste kalır
    }
    await tara();
  };

  useEffect(() => {
    const ilk = setTimeout(() => void tara(), 0);
    const gorunur = () => {
      if (document.visibilityState === "visible") void tara();
    };
    const cevrimici = () => void tara();
    window.addEventListener("online", cevrimici);
    document.addEventListener("visibilitychange", gorunur);
    return () => {
      clearTimeout(ilk);
      window.removeEventListener("online", cevrimici);
      document.removeEventListener("visibilitychange", gorunur);
    };
  }, [tara]);

  if (!g.kendi.length && !g.baskaHesap) return null;
  return (
    <section className={cn("flex flex-col gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink", className)} data-telefondaki-kuyruklar="" aria-live="polite">
      <h2 className="flex items-center gap-2 font-semibold">
        <Smartphone size={16} className="shrink-0" aria-hidden="true" />
        {m.telefondaBaslik}
      </h2>
      {g.kendi.length ? (
        <ul className="flex flex-col gap-1">
          {g.kendi.map((k) => {
            // Mal kabul ve stok çıkışının kuyruğu kendi adıyla ve ekranına (KP-49); eski kayıtta tür yok: sayım
            const ad = k.tur === "sayim" ? m.belgeAdi(k.belge) : fm.tur[k.tur].belgeAdi(k.belge);
            const buMagaza = !k.sube || k.sube === sube;
            const buBelge = k.belge === bu;
            return (
              <li key={k.anahtar} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-telefondaki-kuyruk={k.belge} data-bekleyen={k.bekleyen} data-reddedilen={k.reddedilen}>
                <span className="min-w-0 flex-1">
                  {k.bekleyen ? m.telefondaBekliyor(ad, k.bekleyen) : null}
                  {k.bekleyen && k.reddedilen ? " · " : null}
                  {k.reddedilen ? m.telefondaGonderilemedi(ad, k.reddedilen) : null}
                  {buMagaza ? null : ` · ${m.telefondaBaskaMagaza}`}
                </span>
                {buBelge ? null : buMagaza ? (
                  <Link href={belgeYolu(k.tur, k.belge)} className="inline-flex min-h-11 items-center rounded-full px-2 font-medium text-ink underline underline-offset-4">
                    {k.tur === "sayim" ? m.telefondaAc : fm.tur[k.tur].telefondaAc}
                  </Link>
                ) : null}
                {buBelge && buRed.length ? (
                  <div className="flex w-full flex-col gap-2 rounded-card bg-bad-soft px-3 py-2" data-reddedilenler="">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">{m.reddedilenler}</h3>
                      <Button variant="ghost" size="sm" onClick={() => void kaldir()} data-listeden-kaldir="">
                        {m.listedenKaldir}
                      </Button>
                    </div>
                    <ul className="flex flex-col gap-1">
                      {buRed.slice(-20).map((r) => (
                        <li key={r.id} className="flex flex-wrap gap-x-2 [overflow-wrap:anywhere]" data-reddedilen-kod={r.kod}>
                          <span className="font-mono font-medium">{r.barkod ?? "?"}</span>
                          <span className="text-ink-mute">{kuyrukRedMetni(r.kod, dil, k.tur)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {g.baskaHesap ? <p data-baska-hesap={g.baskaHesap}>{m.baskaHesabin(g.baskaHesap)}</p> : null}
    </section>
  );
}
