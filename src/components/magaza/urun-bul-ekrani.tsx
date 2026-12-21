"use client";

import { AlertTriangle, History, Loader2, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { OkutmaKutusu } from "@/components/barkod/okutma-kutusu";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { ButtonLink } from "@/components/ui/button";
import type { OkutmaYaniti } from "@/lib/barkod/yanit";
import { MAGAZA_URUNLER_YOLU, urunYolu } from "@/lib/perakende/magaza-ekranlari";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { SON_OKUTULANLAR_EN_COK } from "@/lib/perakende/urun-ekrani";
import { hataMetni, urunMetinleri } from "@/lib/perakende/urun-metin";
import { kdvKoduGosterimi } from "@/lib/perakende/vergi";
import { magazaUrunBul, magazaUrunKarti } from "@/server/actions/magaza-urun";
import type { UrunKarti } from "@/server/perakende/urun-bul";

import { Uyari } from "./sayim-bitir";
import { DurumRozeti, Fiyat, Nitelikler, StokBilgisi, type Bicim } from "./urun-parcalari";

/*
 * Ürün bul (KP-23; docs/PERAKENDE-KATALOG.md §9): rafta okutulan ürünün fiyatı (liste fiyatı üstü çizili), vergi kodu, satışta
 * olup olmadığı, aynı gruptaki öbür renk ve ebatlar (fiyat ve stokla) ve son bilinen stok. Okutma kutusu açılışta odakta (Zebra
 * DataWedge dize biçimi; klavye gibi okuyucunun tuş patlaması sayfa kancasıyla); kod elle yazılıp Enter'la da aranır. Arşivdeki
 * ürün "Arşivde" uyarısıyla; bilinmeyen kod "Bu barkod kataloğda yok" (katalog.yonet'i olana "Ürün ekle", barkod dolu).
 * Personel düzenleyemez; alış maliyeti hiç kimseye gösterilmez (yanıtta yok). Kör sayımda adet sunucudan hiç gelmez. Son
 * okutulanlar yalnız bu oturumda (sekmenin sessionStorage'ı), en çok 10.
 *
 * Kamerayla (KP-47b; docs/BARKOD.md › Kamerayla okutma) tek seferlik: pencere kodu okuyunca okutmayı durdurur ve ekranın
 * aramasını bekler. Bulunursa pencere kendiliğinden kapanır, kart görünür alana gelir; bulunamazsa ya da bağlantı
 * yoksa pencere açık kalır, cümleyi ve "Yeniden okut"u (kataloğu yönetende "Ürün ekle"yi de) gösterir. Kameranın
 * okuyamadığı kod (sağlaması tutmayan EAN) stok kodu diye aranmaz: kamera simgeyi bilir, bu bir yanlış okumadır
 */

interface SonOkutulan {
  id: number;
  ad: string;
  nitelik: string;
  kod: string;
}

type Durum = { tur: "bos" } | { tur: "kart"; kart: UrunKarti } | { tur: "yok"; kod: string } | { tur: "hata"; metin: string };

/** Bilinmeyen kodla yeni ürün formu (barkod dolu) */
const yeniUrunAdresi = (kod: string) => `${MAGAZA_URUNLER_YOLU}/yeni?barkod=${encodeURIComponent(kod)}`;

export function UrunBulEkrani({ subeId, kisiId, b, katalogYonet, okuyucu, kdvKodlu }: { subeId: string; kisiId: number; b: Bicim; katalogYonet: boolean; okuyucu: boolean; kdvKodlu: boolean }) {
  const m = urunMetinleri(b.dil);
  const router = useRouter();
  const anahtar = `asilpos.urunbul.son:${subeId}:${kisiId}`;
  const [durum, setDurum] = useState<Durum>({ tur: "bos" });
  const [bekliyor, setBekliyor] = useState(false);
  const [son, setSon] = useState<SonOkutulan[]>([]);
  /** Kameranın bulduğu ürünün kartı, pencere kapanınca görünür alana kaydırılacak */
  const kartaKaydir = useRef(false);

  // Kamera penceresi kart çizilirken kapanır (aynı çizim); kaydırma ondan sonra
  useEffect(() => {
    if (durum.tur !== "kart" || !kartaKaydir.current) return;
    const id = durum.kart.urun.id;
    const t = setTimeout(() => {
      kartaKaydir.current = false;
      document.querySelector(`[data-urun-karti="${id}"]`)?.scrollIntoView({ block: "nearest" });
    }, 0);
    return () => clearTimeout(t);
  }, [durum]);

  // Oturumun son okutulanları sayfa açılınca okunur (sunucu çiziminde depo yok: ilk çizim boş liste)
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const v = JSON.parse(sessionStorage.getItem(anahtar) ?? "[]");
        if (Array.isArray(v)) setSon(v.filter((x) => x && typeof x.id === "number" && typeof x.ad === "string").slice(0, SON_OKUTULANLAR_EN_COK));
      } catch {
        // bozuk kayıt: boş liste
      }
    }, 0);
    return () => clearTimeout(t);
  }, [anahtar]);

  const sonaEkle = (k: UrunKarti, kod: string) => {
    setSon((l) => {
      const yeni = [{ id: k.urun.id, ad: k.urun.ad, nitelik: niteliklerOzeti(k.urun.nitelikler), kod }, ...l.filter((x) => x.id !== k.urun.id)].slice(0, SON_OKUTULANLAR_EN_COK);
      try {
        sessionStorage.setItem(anahtar, JSON.stringify(yeni));
      } catch {
        // depolama dolu ya da kapalı: liste yalnız bellekte
      }
      return yeni;
    });
  };

  /**
   * Ürünü arar, sonucu ekrana yazar ve kamera penceresine yanıtını döndürür (src/lib/barkod/yanit.ts): bulunduysa kabul
   * (pencere kapanır), bulunamadıysa ya da hata olduysa ret (pencere cümleyi gösterir). `kamera`: kart görünür alana gelsin
   */
  const goster = async (f: () => ReturnType<typeof magazaUrunBul>, kod: string, kamera = false): Promise<OkutmaYaniti> => {
    setBekliyor(true);
    try {
      const r = await f();
      if (!r.ok) {
        const metin = hataMetni(r.metin, b.dil);
        setDurum({ tur: "hata", metin });
        return { tur: "ret", metin };
      }
      if (!r.kart) {
        setDurum({ tur: "yok", kod });
        // Pencerede "Yeniden okut" kendiliğinden; kataloğu yönetene "Ürün ekle" (pencere kapanır, barkod dolu form)
        const urunEkle = { ad: m.urunEkle, onSec: () => router.push(yeniUrunAdresi(kod)) };
        return { tur: "ret", metin: `${m.bulunamadi}. ${m.bulunamadiAciklama(kod)}`, ...(katalogYonet ? { eylemler: [urunEkle] } : {}) };
      }
      kartaKaydir.current = kamera;
      setDurum({ tur: "kart", kart: r.kart });
      sonaEkle(r.kart, kod || r.kart.urun.barkod || r.kart.urun.sku || "");
      return { tur: "kabul", ad: r.kart.urun.ad };
    } catch {
      setDurum({ tur: "hata", metin: m.bulHatasi });
      return { tur: "ret", metin: m.bulHatasi };
    } finally {
      setBekliyor(false);
    }
  };

  const okut = (kod: string, kamera = false): Promise<OkutmaYaniti> | undefined => (kod.trim() ? goster(() => magazaUrunBul(subeId, kod), kod.trim(), kamera) : undefined);
  const ac = (id: number) => void goster(() => magazaUrunKarti(subeId, id), "");

  useBarkodOkuyucu({ etkin: okuyucu, onOkut: (o) => void okut(o.kod), onHata: (h) => void okut(h.kod), tekrarSustur: false });

  return (
    <div className="flex flex-col gap-4" lang={b.dil} data-urun-bul="">
      <div className="flex flex-col gap-1">
        <span className="text-[13px] font-medium text-ink-soft">{m.okutEtiket}</span>
        <OkutmaKutusu
          dil={b.dil}
          onOkut={(o) => (o.kaynak === "kamera" ? okut(o.kod, true) : void okut(o.kod))}
          onHata={(h) => (h.kaynak !== "kamera" && h.kod.trim() ? void okut(h.kod) : undefined)}
          tekrarSustur={false}
          id="urun-bul-kutu"
          kamera={okuyucu}
          kameraOtomatik
          kameraGorunumu={{ kip: "tek" }}
        />
      </div>
      <div aria-live="polite" className="flex flex-col gap-4">
        {bekliyor ? (
          <p className="flex items-center gap-2 text-sm text-ink-mute">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            {m.bul}
          </p>
        ) : null}
        {durum.tur === "hata" ? (
          <Uyari ton="bad" alert>
            {durum.metin}
          </Uyari>
        ) : null}
        {durum.tur === "yok" ? (
          <div className="flex flex-col gap-3 rounded-card bg-warn-soft px-4 py-4" data-bulunamadi={durum.kod}>
            <p className="flex items-center gap-2 text-base font-semibold text-ink">
              <AlertTriangle size={18} aria-hidden="true" />
              {m.bulunamadi}
            </p>
            <p className="text-sm break-all text-ink-soft">{m.bulunamadiAciklama(durum.kod)}</p>
            {katalogYonet ? (
              <div>
                <ButtonLink href={yeniUrunAdresi(durum.kod)} variant="primary" size="lg" data-urun-ekle="">
                  <Plus size={18} aria-hidden="true" />
                  {m.urunEkle}
                </ButtonLink>
              </div>
            ) : null}
          </div>
        ) : null}
        {durum.tur === "kart" ? <Kart kart={durum.kart} b={b} katalogYonet={katalogYonet} kdvKodlu={kdvKodlu} onCesit={ac} /> : null}
      </div>
      <section className="flex flex-col gap-2" data-son-okutulanlar="">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <History size={16} aria-hidden="true" />
          {m.sonOkutulanlar}
        </h2>
        {son.length === 0 ? (
          <p className="text-sm text-ink-mute">{m.sonOkutulanYok}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line">
            {son.map((s) => (
              <li key={s.id}>
                <button type="button" className="flex min-h-12 w-full flex-col items-start px-4 py-2 text-left hover:bg-sunken" onClick={() => ac(s.id)} data-son-okutulan={s.id}>
                  <span className="text-sm font-medium break-words text-ink">{s.ad}</span>
                  <span className="text-xs break-all text-ink-mute">{[s.nitelik, s.kod].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Kart({ kart, b, katalogYonet, kdvKodlu, onCesit }: { kart: UrunKarti; b: Bicim; katalogYonet: boolean; kdvKodlu: boolean; onCesit: (id: number) => void }) {
  const m = urunMetinleri(b.dil);
  const u = kart.urun;
  return (
    <article className="flex flex-col gap-4 rounded-card bg-surface p-4 ring-1 ring-line" data-urun-karti={u.id}>
      {u.arsivlendi ? (
        <Uyari ton="warn">
          <span data-arsivde="">{m.arsivdeAciklama}</span>
        </Uyari>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-lg font-semibold break-words text-ink">{u.ad}</h2>
          <Nitelikler n={u.nitelikler} />
          <span className="text-xs break-all text-ink-mute">{[u.barkod, u.sku ? `${m.skuKisa} ${u.sku}` : null, u.vergiKodu ? `${kdvKodlu ? m.sutun.vergi : m.kdv.kisa} ${kdvKoduGosterimi(u.vergiKodu, kdvKodlu, b.dil)}` : null].filter(Boolean).join(" · ")}</span>
        </div>
        <DurumRozeti aktif={u.aktif} arsivlendi={u.arsivlendi} dil={b.dil} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-mute">{m.fiyat}</span>
          <Fiyat fiyat={u.fiyat} liste={u.listeFiyati} b={b} buyuk />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-mute">{m.stok}</span>
          <StokBilgisi stok={kart.stok} birim={u.satisBirimi} b={b} />
        </div>
      </div>
      {katalogYonet ? (
        <div>
          <ButtonLink href={urunYolu(u.id)} variant="secondary" size="lg" data-duzenle="">
            <Pencil size={16} aria-hidden="true" />
            {m.duzenle}
          </ButtonLink>
        </div>
      ) : null}
      {u.grupKodu ? (
        <section className="flex flex-col gap-2" data-cesitler={kart.cesitler.length}>
          <h3 className="text-sm font-semibold text-ink">{m.cesitler}</h3>
          {kart.cesitler.length === 0 ? (
            <p className="text-sm text-ink-mute">{m.cesitYok}</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-card ring-1 ring-line">
              {kart.cesitler.map((c) => (
                <li key={c.urun.id}>
                  <button
                    type="button"
                    className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-3 py-2 text-left hover:bg-sunken"
                    onClick={() => onCesit(c.urun.id)}
                    data-cesit={c.urun.id}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm break-words text-ink">{niteliklerOzeti(c.urun.nitelikler) || c.urun.ad}</span>
                      <StokBilgisi stok={c.stok} birim={c.urun.satisBirimi} b={b} kisa />
                    </span>
                    <span className="text-right">
                      <Fiyat fiyat={c.urun.fiyat} liste={c.urun.listeFiyati} b={b} className="flex-col items-end gap-0" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </article>
  );
}
