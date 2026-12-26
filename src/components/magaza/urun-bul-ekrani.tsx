"use client";

import { AlertTriangle, ArrowLeft, History, Loader2, MapPin, Pencil, Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { OkutmaKutusu } from "@/components/barkod/okutma-kutusu";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { Button, ButtonLink } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import type { OkutmaYaniti } from "@/lib/barkod/yanit";
import { urunYolu, yeniUrunYolu } from "@/lib/perakende/magaza-ekranlari";
import { niteliklerOzeti, skuGosterimi } from "@/lib/perakende/katalog";
import { yazilacakYerler, type RafYeri } from "@/lib/perakende/raf-yeri";
import { ADLA_EN_AZ, SON_OKUTULANLAR_EN_COK } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { kdvKoduGosterimi } from "@/lib/perakende/vergi";
import { cn } from "@/lib/utils";
import { magazaUrunAdlaBul, magazaUrunBul, magazaUrunKarti } from "@/server/actions/magaza-urun";
import type { AdlaBulunanlar, UrunKarti } from "@/server/perakende/urun-bul";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";
import { DurumRozeti, Fiyat, Nitelikler, SonYer, StokBilgisi, type Bicim } from "./urun-parcalari";
import { UrunYeriPenceresi, type YerPenceresi } from "./urun-yeri";

/*
 * Ürün bul (KP-23; docs/PERAKENDE-KATALOG.md §9): rafta okutulan ürünün fiyatı (liste fiyatı üstü çizili), vergi kodu, satışta
 * olup olmadığı, aynı gruptaki öbür renk ve ebatlar (fiyat, stok ve yerle), son bilinen stok ve son bilinen yer. Okutma kutusu açılışta odakta (Zebra
 * DataWedge dize biçimi; klavye gibi okuyucunun tuş patlaması sayfa kancasıyla); kod elle yazılıp Enter'la da aranır. Arşivdeki
 * ürün "Arşivde" uyarısıyla; bilinmeyen kod "Bu barkod kataloğda yok" (katalog.yonet'i olana "Ürün ekle", barkod dolu).
 * Personel düzenleyemez; alış maliyeti hiç kimseye gösterilmez (yanıtta yok). Kör sayımda adet sunucudan hiç gelmez. Son
 * okutulanlar yalnız bu oturumda (sekmenin sessionStorage'ı), en çok 10.
 *
 * Adıyla arama okutma kutusunun altında ayrı bir kutudur (etiketi kopmuş ürün, "mavisi var mı" sorusu): ad ve renk, harf
 * katlanmış, en çok 20 ürün, aynı stok kuralıyla ve maliyetsiz; ürüne dokununca kartı açılır, "Sonuçlara dön" listeyi geri
 * getirir. Okutmanın yolu bundan ayrıdır; okutma sonuç listesini kapatır.
 *
 * Kamerayla (KP-47b; docs/BARKOD.md › Kamerayla okutma) tek seferlik: pencere kodu okuyunca okutmayı durdurur ve ekranın
 * aramasını bekler. Bulunursa pencere kendiliğinden kapanır, kart görünür alana gelir; bulunamazsa ya da bağlantı
 * yoksa pencere açık kalır, cümleyi ve "Yeniden okut"u (kataloğu yönetende "Ürün ekle"yi de) gösterir. Kameranın
 * okuyamadığı kod (sağlaması tutmayan EAN) stok kodu diye aranmaz: kamera simgeyi bilir, bu bir yanlış okumadır
 *
 * Son bilinen yerin yanında "Düzelt", yeri yazmayan yer için "Yer yaz" (urun-yeri.tsx). Pencere açıkken okuyucunun okuttuğu yok
 * sayılır: kanca açık kalır ki okutma pencerenin kutusuna yazılmasın
 */

interface SonOkutulan {
  id: number;
  ad: string;
  nitelik: string;
  kod: string;
}

type Durum = { tur: "bos" } | { tur: "kart"; kart: UrunKarti } | { tur: "yok"; kod: string } | { tur: "hata"; metin: string } | { tur: "liste" };

/** Son ad aramasının sonucu (karttan geri dönülebilsin) */
type Sonuclar = AdlaBulunanlar & { q: string };

export function UrunBulEkrani({
  subeId,
  kisiId,
  b,
  katalogYonet,
  okuyucu,
  kdvKodlu,
  depolar,
}: {
  subeId: string;
  kisiId: number;
  b: Bicim;
  katalogYonet: boolean;
  okuyucu: boolean;
  kdvKodlu: boolean;
  /** Yeri yazılabilecek depolar (arşivde olmayanlar) */
  depolar: readonly { id: number; ad: string }[];
}) {
  const hataMetni = useHataMetni();
  const m = urunMetinleri(b.dil);
  const router = useRouter();
  const anahtar = `asilpos.urunbul.son:${subeId}:${kisiId}`;
  const [durum, setDurum] = useState<Durum>({ tur: "bos" });
  const [bekliyor, setBekliyor] = useState(false);
  const [son, setSon] = useState<SonOkutulan[]>([]);
  const [ad, setAd] = useState("");
  const [sonuclar, setSonuclar] = useState<Sonuclar | null>(null);
  /** Açık yer penceresi: ürünü açıldığı andaki karttan (arada gelen yanıt kartı değiştirse de o ürüne yazar) */
  const [yerPenceresi, setYerPenceresi] = useState<YerPenceresi | null>(null);
  /** Ekrana yazılacak son isteğin sırası: arada ürün okutulduysa geç gelen arama yanıtı onun yerine geçmez */
  const istek = useRef(0);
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
    istek.current++;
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
        const urunEkle = { ad: m.urunEkle, onSec: () => router.push(yeniUrunYolu(kod)) };
        return { tur: "ret", metin: `${m.bulunamadi}. ${m.bulunamadiAciklama(kod)}`, ...(katalogYonet ? { eylemler: [urunEkle] } : {}) };
      }
      kartaKaydir.current = kamera;
      setDurum({ tur: "kart", kart: r.kart });
      sonaEkle(r.kart, kod || r.kart.urun.barkod || skuGosterimi(r.kart.urun.sku ?? ""));
      return { tur: "kabul", ad: r.kart.urun.ad };
    } catch {
      setDurum({ tur: "hata", metin: m.bulHatasi });
      return { tur: "ret", metin: m.bulHatasi };
    } finally {
      setBekliyor(false);
    }
  };

  const okut = (kod: string, kamera = false): Promise<OkutmaYaniti> | undefined => {
    if (!kod.trim()) return undefined;
    setSonuclar(null);
    return goster(() => magazaUrunBul(subeId, kod), kod.trim(), kamera);
  };
  const ac = (id: number) => void goster(() => magazaUrunKarti(subeId, id), "");
  const adlaAra = async () => {
    const q = ad.trim();
    if (q.length < ADLA_EN_AZ) return;
    const no = ++istek.current;
    setBekliyor(true);
    try {
      const r = await magazaUrunAdlaBul(subeId, q);
      if (no !== istek.current) return;
      if (!r.ok) setDurum({ tur: "hata", metin: hataMetni(r.metin, b.dil) });
      else {
        setSonuclar({ ...r.sonuc, q });
        setDurum({ tur: "liste" });
      }
    } catch {
      if (no === istek.current) setDurum({ tur: "hata", metin: m.adlaHatasi });
    } finally {
      if (no === istek.current) setBekliyor(false);
    }
  };

  const okuyucudan = (kod: string) => (yerPenceresi ? undefined : void okut(kod));
  useBarkodOkuyucu({ etkin: okuyucu, onOkut: (o) => okuyucudan(o.kod), onHata: (h) => okuyucudan(h.kod), tekrarSustur: false, ses: !yerPenceresi, titresim: !yerPenceresi });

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
      <form
        role="search"
        className="flex flex-col gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void adlaAra();
        }}
        data-adla-ara=""
      >
        <label htmlFor="urun-bul-ad" className="text-[13px] font-medium text-ink-soft">
          {m.adlaAra}
        </label>
        <div className="flex min-w-0 gap-2">
          <input
            id="urun-bul-ad"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={200}
            value={ad}
            onChange={(e) => setAd(e.target.value)}
            aria-describedby="urun-bul-ad-ipucu"
            className={cn(fieldControl, "h-12 min-w-0 flex-1")}
          />
          <Button type="submit" variant="secondary" size="lg" className="h-12" disabled={ad.trim().length < ADLA_EN_AZ} data-adla-dugme="">
            <Search size={18} aria-hidden="true" />
            {m.ara}
          </Button>
        </div>
        <p id="urun-bul-ad-ipucu" className="text-xs text-ink-mute">
          {m.adlaIpucu}
        </p>
      </form>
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
                <ButtonLink href={yeniUrunYolu(durum.kod)} variant="primary" size="lg" data-urun-ekle="">
                  <Plus size={18} aria-hidden="true" />
                  {m.urunEkle}
                </ButtonLink>
              </div>
            ) : null}
          </div>
        ) : null}
        {durum.tur === "liste" && sonuclar ? <SonucListesi s={sonuclar} b={b} onAc={ac} /> : null}
        {durum.tur === "kart" && sonuclar ? (
          <div>
            <Button variant="ghost" size="lg" onClick={() => setDurum({ tur: "liste" })} data-sonuclara-don="">
              <ArrowLeft size={18} aria-hidden="true" />
              {m.adlaSonucaDon}
            </Button>
          </div>
        ) : null}
        {durum.tur === "kart" ? <Kart kart={durum.kart} b={b} katalogYonet={katalogYonet} kdvKodlu={kdvKodlu} depolar={depolar} onCesit={ac} onYer={setYerPenceresi} /> : null}
      </div>
      {yerPenceresi ? (
        <UrunYeriPenceresi
          subeId={subeId}
          b={b}
          p={yerPenceresi}
          onKapat={() => setYerPenceresi(null)}
          onKaydedildi={(kart) => {
            setYerPenceresi(null);
            setDurum((d) => (d.tur === "kart" && d.kart.urun.id === kart.urun.id ? { tur: "kart", kart } : d));
          }}
        />
      ) : null}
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

/** Ad aramasının sonucu: ürün başına satır (ad, renk ve ebat, kod, fiyat, son bilinen stok); dokununca kart açılır */
export function SonucListesi({ s, b, onAc }: { s: Sonuclar; b: Bicim; onAc: (id: number) => void }) {
  const m = urunMetinleri(b.dil);
  if (s.urunler.length === 0)
    return (
      <div className="flex flex-col gap-1 rounded-card bg-sunken px-4 py-4" data-adla-yok="">
        <p className="text-base font-semibold text-ink">{m.adlaYok}</p>
        <p className="text-sm break-words text-ink-soft">{m.adlaYokAciklama(s.q)}</p>
      </div>
    );
  return (
    <section className="flex flex-col gap-2" data-adla-sonuclar={s.urunler.length}>
      <p className="text-sm text-ink-mute">{m.adlaSonuc(s.urunler.length, s.fazla)}</p>
      <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line">
        {s.urunler.map(({ urun: u, stok }) => (
          <li key={u.id}>
            <button
              type="button"
              className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 px-4 py-2 text-left hover:bg-sunken"
              onClick={() => onAc(u.id)}
              data-adla-sonuc={u.id}
            >
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium break-words text-ink">{u.ad}</span>
                <Nitelikler n={u.nitelikler} />
                <span className="text-xs break-all text-ink-mute">{u.barkod ?? (u.sku ? `${m.skuKisa} ${skuGosterimi(u.sku)}` : "")}</span>
                <StokBilgisi stok={stok} birim={u.satisBirimi} b={b} kisa />
              </span>
              <span className="flex flex-col items-end gap-1 text-right">
                <Fiyat fiyat={u.fiyat} liste={u.listeFiyati} b={b} className="flex-col items-end gap-0" />
                {u.aktif ? null : <DurumRozeti aktif={u.aktif} arsivlendi={u.arsivlendi} dil={b.dil} />}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Okutulan ya da listeden seçilen ürünün kartı */
export function Kart({
  kart,
  b,
  katalogYonet,
  kdvKodlu,
  depolar,
  onCesit,
  onYer,
}: {
  kart: UrunKarti;
  b: Bicim;
  katalogYonet: boolean;
  kdvKodlu: boolean;
  depolar: readonly { id: number; ad: string }[];
  onCesit: (id: number) => void;
  onYer: (p: YerPenceresi) => void;
}) {
  const m = urunMetinleri(b.dil);
  const u = kart.urun;
  const yazilacak = yazilacakYerler(kart.raflar, kart.stok, depolar);
  const yerAc = (yerler: YerPenceresi["yerler"], raflar: readonly string[]) =>
    onYer({ urunId: u.id, ad: [u.ad, niteliklerOzeti(u.nitelikler)].filter(Boolean).join(" "), yerler, raflar, depolu: depolar.length > 0 });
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
          <span className="text-xs break-all text-ink-mute">{[u.barkod, u.sku ? `${m.skuKisa} ${skuGosterimi(u.sku)}` : null, u.vergiKodu ? `${kdvKodlu ? m.sutun.vergi : m.kdv.kisa} ${kdvKoduGosterimi(u.vergiKodu, kdvKodlu, b.dil)}` : null].filter(Boolean).join(" · ")}</span>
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
          <StokBilgisi stok={kart.stok} birim={u.satisBirimi} b={b} tasi={u.id} />
        </div>
      </div>
      <SonYer yerler={kart.raflar} b={b} onDuzelt={(y: RafYeri) => yerAc([y], y.raflar)} />
      {yazilacak.length ? (
        <div>
          <Button variant="secondary" size="lg" onClick={() => yerAc(yazilacak, [])} data-yer-yaz="">
            <MapPin size={16} aria-hidden="true" />
            {m.yer.yaz}
          </Button>
        </div>
      ) : null}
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
                      <SonYer yerler={c.raflar} b={b} kisa />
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
