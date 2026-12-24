"use client";

import { ArrowRight, Loader2, PackageOpen, RotateCw, Search, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { OkutmaKutusu } from "@/components/barkod/okutma-kutusu";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import type { OkutmaYaniti } from "@/lib/barkod/yanit";
import { bekleyenTasimaOku, geriAlma, kategoriSecenekleri, kaynaktaArama, TASIMA_SATIR_EN_COK, tasimaToplami, type BekleyenTasima, type TasimaAdresi } from "@/lib/perakende/depo-bolumu";
import { bolumDagilimiMetni, bolumPayiAdi, depoBolumuHatasi, depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { kategoriOnekiTutar, niteliklerOzeti, skuGosterimi } from "@/lib/perakende/katalog";
import { transferAcmaYolu } from "@/lib/perakende/magaza-ekranlari";
import { miktarMetni } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { magazaBolumdekiler, magazaBolumTasi } from "@/server/actions/magaza-depo-bolumu";
import { magazaUrunBul } from "@/server/actions/magaza-urun";
import type { Bolumdekiler, BolumdekiUrun, TasimaDeposu, UrununBolumleri } from "@/server/perakende/depo-bolumu";
import type { UrunKarti } from "@/server/perakende/urun-bul";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";

/*
 * Bölümler arası taşıma (docs/MAGAZA-STOK.md › Bölümler arası taşıma): Nereden ve Nereye seçilir, kaynaktaki ürünler adetleriyle
 * listelenir. Satırda adet ya da "Tümü"; arama ve kategoriyle süzülenlerin hepsi tek düğmeyle seçilir; okutulan ürünün adedi bir
 * artar. Kasayı bekleyen belgenin ürünü seçilemez. Kural sunucuda (src/server/perakende/depo-bolumu.ts › bolumTasi).
 *
 * "Taşı" listeyi kimliğiyle (`islemId`) önce cihaza yazar, sonra gönderir. Yanıt gelmezse (bağlantı, sunucu hatası, kapanan
 * sayfa) ekran yalnız o listeyi yeniden göndermeyi sunar: sunucu aynı kimliği ikinci kez yazmaz. Kesin ret hiçbir şey yazmamıştır,
 * liste ekranda kalır.
 *
 * Düzeltme (eksi Bölümsüz'ün bağlantısı): eksik adet adresten değil sunucudan okunur ve her kaynak seçiminde, her taşımadan sonra
 * yenilenir. Kalan varsa hangi bölümden alındığı yeniden sorulur, bitince hiçbir ürün kendiliğinden seçilmez. Eksiği kapatan adet
 * taşımayla gönderilir (`duzeltme`): arada başkası düzelttiyse sunucu reddeder. Yalnız bu taşımanın geri alması yoktur.
 *
 * Bağlantıyla her gelişte ekran baştan kurulur (`HerGeliste`); tarayıcının geri düğmesiyle dönünce olduğu gibi durur, liste ve eksik
 * adet yeniden okunur.
 */

/** İlk çizimdeki ve her "Daha fazla göster"deki satır */
const SATIR_ADIMI = 100;
/** Adet kutusuna yazılan en çok hane: kutuya düşen barkod adet sayılmaz */
const ADET_HANESI = 7;

type Yer = number | null | undefined;
type Kart = { ad: string; yerler: string | null; transfer: boolean };
/** `ozet`: yapılan taşımanın nereden nereye olduğu; `geri`: geri alınabiliyorsa gönderilecek ters taşıma */
type Bilgi = { metin: string; ozet?: string; geri?: BekleyenTasima | null };

const yerDegeri = (y: Yer) => (y === undefined ? "" : y === null ? "yok" : String(y));
const yerOku = (v: string): Yer => (v === "" ? undefined : v === "yok" ? null : Number(v));
const urunAdi = (x: BolumdekiUrun) => [x.ad, niteliklerOzeti(x.nitelikler)].filter(Boolean).join(" ");

function sakla(anahtar: string, b: BekleyenTasima | null) {
  try {
    if (b) localStorage.setItem(anahtar, JSON.stringify(b));
    else localStorage.removeItem(anahtar);
  } catch {
    // depolama kapalı ya da dolu: kayıt yalnız bellekte
  }
}

function saklanan(anahtar: string): BekleyenTasima | null {
  try {
    return bekleyenTasimaOku(localStorage.getItem(anahtar));
  } catch {
    return null;
  }
}

export function BolumlerArasi({
  sube,
  kisiId,
  dil,
  yerel,
  okuyucu,
  depolar,
  depo: ilkDepo,
  adres,
  ilk,
  urun,
}: {
  sube: string;
  kisiId: number;
  dil: SubeDili;
  yerel: string;
  okuyucu: boolean;
  depolar: readonly TasimaDeposu[];
  depo: number;
  adres: TasimaAdresi;
  ilk: Bolumdekiler | null;
  /** Adresteki ürün, bu depodaki bölümleri ve o anki eksik adedi */
  urun: UrununBolumleri | null;
}) {
  const dm = depoBolumuMetinleri(dil);
  const m = dm.tasima;
  const um = urunMetinleri(dil);
  const hataMetni = useHataMetni();
  const anahtar = `asilpos.bolum-tasima:${sube}:${kisiId}`;
  /** Düzeltilen ürün: hedefi Bölümsüz olan, eksik adetli bağlantı */
  const duzeltilen = adres.hedef === null && adres.adet !== undefined ? urun : null;

  const [depo, setDepo] = useState(ilkDepo);
  const [kaynak, setKaynak] = useState<Yer>(adres.kaynak);
  const [hedef, setHedef] = useState<Yer>(adres.hedef);
  const [liste, setListe] = useState<Bolumdekiler | null>(ilk);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [listeHatasi, setListeHatasi] = useState<string | null>(null);
  const [secim, setSecim] = useState<ReadonlyMap<number, number>>(() => {
    const n = duzeltilen ? (duzeltilen.eksik ?? 0) : (adres.adet ?? 0);
    const x = n > 0 ? ilk?.urunler.find((y) => y.id === adres.urun && !y.bekliyor) : undefined;
    return new Map(x ? [[x.id, Math.min(n, x.adet)]] : []);
  });
  /** Düzeltilen ürünün sunucudan son okunan bölümleri ve eksik adedi */
  const [onarim, setOnarim] = useState(duzeltilen);
  /** Son okunan eksik adet: okuma başarısız olsa da durur */
  const sonEksik = useRef(duzeltilen?.eksik ?? 0);
  const [ara, setAra] = useState("");
  const [kategori, setKategori] = useState("");
  const [yalniz, setYalniz] = useState(urun !== null);
  const [sinir, setSinir] = useState(SATIR_ADIMI);
  const [hata, setHata] = useState<string | null>(null);
  const [bilgi, setBilgi] = useState<Bilgi | null>(null);
  const [kart, setKart] = useState<Kart | null>(null);
  /** Son okutulan ürün ve taşınacak adedi: liste ekranın altındayken de okutmanın yazıldığı görünür */
  const [son, setSon] = useState<string | null>(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [bekleyen, setBekleyen] = useState<BekleyenTasima | null>(null);
  /** Cihazda yanıtsız taşıma var mı, okundu */
  const [hazir, setHazir] = useState(false);
  const istek = useRef(0);
  const calisan = useRef(false);
  /** Okutmanın gördüğü güncel liste ve seçim (kamera ve sunucu yanıtı çizimden bağımsız gelir) */
  const simdi = useRef({ liste, secim });
  useEffect(() => {
    simdi.current.liste = liste;
  }, [liste]);

  useEffect(() => {
    const t = setTimeout(() => {
      setBekleyen(saklanan(anahtar));
      setHazir(true);
    }, 0);
    return () => clearTimeout(t);
  }, [anahtar]);

  const secimYaz = useCallback((yeni: ReadonlyMap<number, number>) => {
    simdi.current.secim = yeni;
    setSecim(yeni);
  }, []);

  const secilenDepo = depolar.find((d) => d.id === depo) ?? depolar[0];
  const bolumAdi = (y: Yer): string => {
    const b = y == null ? null : secilenDepo.bolumler.find((x) => x.id === y);
    return b ? bolumPayiAdi(b, dm) : dm.bolumsuz;
  };

  /**
   * Kaynağın listesi ve düzeltilen ürünün eksik adedi yeniden okunur; seçim yeni adetlere, eksik azaldıysa düzeltilen ürünün seçimi
   * kalan eksiğe kısılır. `sec`: liste gelince eksik adet seçilir. `sor`: eksik kaldıysa kaynak boşalır, ekran yine hangi bölümden
   * alındığını sorar
   */
  const getir = async (d: number, k: Yer, { sec, sor }: { sec?: boolean; sor?: boolean } = {}) => {
    const no = ++istek.current;
    const o = d === ilkDepo ? duzeltilen : null;
    setYukleniyor(true);
    setListeHatasi(null);
    const r = await magazaBolumdekiler(sube, d, k ?? null, o?.id).catch(() => null);
    if (no !== istek.current) return;
    setYukleniyor(false);
    if (!r?.ok) {
      if (o) setOnarim(null);
      setListe(null);
      setListeHatasi(r ? depoBolumuHatasi(dil, r.error) : m.listeHatasi);
      return;
    }
    const kalan = o ? (r.data.urun ?? null) : null;
    const azaldi = !!o && (kalan?.eksik ?? 0) < sonEksik.current;
    if (o) {
      setOnarim(kalan);
      sonEksik.current = kalan?.eksik ?? 0;
    }
    const sorulur = !!sor && !!kalan?.eksik && kalan.bolumler.length > 0;
    if (k === undefined || sorulur) {
      if (sorulur) setYalniz(true);
      setKaynak(undefined);
      secimYaz(new Map());
      setListe(null);
      return;
    }
    const byId = new Map(r.data.urunler.map((x) => [x.id, x]));
    const istenen = !sec ? [...simdi.current.secim] : kalan?.eksik ? [[kalan.id, kalan.eksik] as const] : [];
    const enCok = (x: BolumdekiUrun) => (azaldi && x.id === kalan?.id ? Math.min(kalan.eksik ?? 0, x.adet) : x.adet);
    secimYaz(
      new Map(
        istenen.flatMap(([id, n]) => {
          const x = byId.get(id);
          const adet = x && !x.bekliyor ? Math.min(n, enCok(x)) : 0;
          return adet > 0 ? [[id, adet] as const] : [];
        }),
      ),
    );
    setListe(r.data);
  };

  /** Sayfa yeniden görününce (geri düğmesi) liste ve eksik adet o anki stoktan okunur; yarım seçim kalır */
  const gorundu = useRef(false);
  const geriDonuldu = useEffectEvent(() => {
    if (calisan.current || saklanan(anahtar) || (kaynak === undefined && !duzeltilen)) return;
    setHata(null);
    setKart(null);
    void getir(depo, kaynak, { sor: hedef === null && !simdi.current.secim.size });
  });
  useEffect(() => {
    if (!gorundu.current) {
      gorundu.current = true;
      return;
    }
    const t = setTimeout(() => geriDonuldu(), 0);
    return () => clearTimeout(t);
  }, []);

  const temizle = () => {
    setHata(null);
    setBilgi(null);
    setKart(null);
    setSon(null);
  };
  const kaynakSec = (y: Yer, d = depo) => {
    temizle();
    setKaynak(y);
    secimYaz(new Map());
    setKategori("");
    setSinir(SATIR_ADIMI);
    if (y !== undefined && y === hedef) setHedef(undefined);
    // Eski kaynağın listesi hemen kalkar: yenisi gelene kadar okutulan ürün eskisinde aranmaz
    simdi.current.liste = null;
    setListe(null);
    setListeHatasi(null);
    if (y === undefined) {
      istek.current++;
      setYukleniyor(false);
    } else void getir(d, y, { sec: y !== null && hedef === null });
  };
  const depoSec = (d: number) => {
    setDepo(d);
    setHedef(undefined);
    setYalniz(false);
    // Arşivdeki deponun Bölümsüz'ünden taşınacak yer yok: kaynağı kişi seçer
    kaynakSec(depolar.find((x) => x.id === d)?.arsiv ? undefined : null, d);
  };

  // ---- Gönderim
  const gonder = async (b: BekleyenTasima) => {
    if (calisan.current) return;
    calisan.current = true;
    setGonderiliyor(true);
    temizle();
    const r = await magazaBolumTasi(sube, b.girdi).catch(() => null);
    calisan.current = false;
    setGonderiliyor(false);
    if (!r || (!r.ok && !r.kesin)) {
      setBekleyen(b);
      return;
    }
    if (saklanan(anahtar)?.girdi.islemId === b.girdi.islemId) sakla(anahtar, null);
    setBekleyen(null);
    if (r.ok) {
      const { satirlar } = b.girdi;
      setBilgi({
        metin: m.tasindi(r.data.adet),
        ozet: m.ozet(b.kaynakAd ?? dm.bolumsuz, b.hedefAd ?? dm.bolumsuz, satirlar.length, r.data.adet),
        geri: geriAlma(b, depolar, crypto.randomUUID()),
      });
      setYalniz(false);
      secimYaz(new Map());
    } else setHata(depoBolumuHatasi(dil, r.error));
    if (kaynak !== undefined || duzeltilen) void getir(depo, kaynak, { sor: r.ok && hedef === null });
  };
  /** Liste önce cihaza yazılır, sonra gönderilir; başka sekmede yanıtı gelmemiş taşıma varsa önce o biter */
  const baslat = (b: BekleyenTasima) => {
    if (calisan.current) return;
    const onceki = saklanan(anahtar);
    if (onceki) {
      setBekleyen(onceki);
      return;
    }
    sakla(anahtar, b);
    void gonder(b);
  };
  const tasi = () => {
    if (kaynak === undefined || hedef === undefined || !secim.size) return;
    const duzeltme = hedef === null && depo === ilkDepo && onarim?.eksik && secim.has(onarim.id) ? { urunId: onarim.id, adet: Math.min(onarim.eksik, secim.get(onarim.id)!) } : null;
    baslat({
      girdi: { islemId: crypto.randomUUID(), depoId: depo, kaynakBolumId: kaynak, hedefBolumId: hedef, satirlar: [...secim].map(([urunId, adet]) => ({ urunId, adet })), ...(duzeltme ? { duzeltme } : {}) },
      kaynakAd: kaynak === null ? null : bolumAdi(kaynak),
      hedefAd: hedef === null ? null : bolumAdi(hedef),
    });
  };

  // ---- Seçim
  const adetYaz = (x: BolumdekiUrun, n: number) => {
    const yeni = new Map(simdi.current.secim);
    if (n > 0) yeni.set(x.id, Math.min(n, x.adet));
    else yeni.delete(x.id);
    secimYaz(yeni);
    setBilgi(null);
    setSon(null);
  };
  const okutulaniEkle = (x: BolumdekiUrun): OkutmaYaniti => {
    const ad = urunAdi(x);
    if (x.bekliyor) return { tur: "ret", metin: `${ad}: ${m.bekliyor}` };
    const n = simdi.current.secim.get(x.id) ?? 0;
    if (n >= x.adet) return { tur: "ret", metin: m.hepsiSecili(ad, x.adet) };
    adetYaz(x, n + 1);
    setSon(`${ad} · ${m.eklendi(n + 1)}`);
    if (urun && x.id !== urun.id) setYalniz(false);
    return { tur: "kabul", ad, ayrinti: m.eklendi(n + 1) };
  };
  /** Kaynakta olmayan ürün: nerede olduğu; satış alanındaysa depo transferine bağlantı */
  const burdaYok = (k: UrunKarti): OkutmaYaniti => {
    const ad = [k.urun.ad, niteliklerOzeti(k.urun.nitelikler)].filter(Boolean).join(" ");
    if (k.stok.durum === "gizli") return { tur: "ret", metin: `${ad}: ${um.stokGizli}` };
    const sayi = (n: number) => miktarMetni(n, yerel);
    const magaza = k.stok.durum === "adet" ? (k.stok.dagilim?.magaza ?? k.stok.miktar) : 0;
    const depodakiler = k.stok.durum === "adet" ? (k.stok.dagilim?.depolar ?? []) : [];
    const yerler = [
      ...(magaza !== 0 ? [`${icDepoMetinleri(dil).yer.magaza} ${sayi(magaza)}`] : []),
      ...depodakiler.map((d) => (d.bolumler ? `${d.ad}: ${bolumDagilimiMetni(d.bolumler, dm, sayi)}` : `${d.ad} ${sayi(d.miktar)}`)),
    ].join(" · ");
    setKart({ ad, yerler: yerler || null, transfer: magaza > 0 && !secilenDepo.arsiv });
    return { tur: "ret", metin: `${m.burdaYok(ad)}. ${yerler ? m.yerleri(yerler) : m.stokYok}` };
  };
  const okut = async (kod: string): Promise<OkutmaYaniti> => {
    const l = simdi.current.liste;
    const bitir = (y: OkutmaYaniti) => {
      setHata(y.tur === "ret" ? y.metin : null);
      return y;
    };
    setKart(null);
    setBilgi(null);
    setSon(null);
    if (calisan.current || bekleyen) return { tur: "ret", metin: calisan.current ? m.tasiniyor : m.yanitYok };
    if (!l) return bitir({ tur: "ret", metin: kaynak === undefined ? m.kaynakSec : (listeHatasi ?? m.yukleniyor) });
    if (l.sayimda) return bitir({ tur: "ret", metin: dm.hata.sayimda });
    if (!l.dagilim) return bitir({ tur: "ret", metin: dm.dagilimYok });
    const burada = l.urunler.find((x) => x.barkod === kod.trim());
    if (burada) return bitir(okutulaniEkle(burada));
    const r = await magazaUrunBul(sube, kod).catch(() => null);
    if (!r) return bitir({ tur: "ret", metin: um.bulHatasi });
    if (!r.ok) return bitir({ tur: "ret", metin: hataMetni(r.metin, dil) });
    if (!r.kart) return bitir({ tur: "ret", metin: um.bulunamadi });
    const x = simdi.current.liste?.urunler.find((y) => y.id === r.kart!.urun.id);
    if (x) return bitir(okutulaniEkle(x));
    const y = burdaYok(r.kart);
    // Yeri kartta yazıyorsa aynı cümle hata satırında yinelenmez
    setHata(r.kart.stok.durum === "gizli" && y.tur === "ret" ? y.metin : null);
    return y;
  };
  useBarkodOkuyucu({ etkin: okuyucu && !bekleyen, onOkut: (o) => void okut(o.kod), onHata: (h) => void okut(h.kod), tekrarSustur: false });

  // ---- Liste
  const urunler = useMemo(() => liste?.urunler ?? [], [liste]);
  const kategoriler = useMemo(() => kategoriSecenekleri(urunler), [urunler]);
  // Kategorinin malı bitince seçenek de kalkar: süzgeç kutuda yazandan (Bütün kategoriler) farklı kalmaz
  const etkinKategori = kategoriler.includes(kategori) ? kategori : "";
  const gorunen = useMemo(() => {
    const bulur = kaynaktaArama(ara);
    return urunler.filter((x) => (!yalniz || !urun || x.id === urun.id) && (!etkinKategori || kategoriOnekiTutar(x.kategoriYolu, etkinKategori)) && (!bulur || bulur(x)));
  }, [urunler, ara, etkinKategori, yalniz, urun]);
  const secilebilir = gorunen.filter((x) => !x.bekliyor);
  const hepsiniSec = () => {
    const yeni = new Map(simdi.current.secim);
    let kesildi = false;
    for (const x of secilebilir) {
      if (!yeni.has(x.id) && yeni.size >= TASIMA_SATIR_EN_COK) kesildi = true;
      else yeni.set(x.id, x.adet);
    }
    secimYaz(yeni);
    temizle();
    if (kesildi) setBilgi({ metin: m.ilkler(TASIMA_SATIR_EN_COK) });
  };

  if (bekleyen) {
    const g = bekleyen.girdi;
    return (
      <section className="flex flex-col gap-3 rounded-card bg-warn-soft px-4 py-4" role="status" data-bekleyen-tasima={g.islemId}>
        <p className="text-base font-semibold text-ink">{m.yanitYok}</p>
        <p className="text-sm text-ink [overflow-wrap:anywhere]">{m.ozet(bekleyen.kaynakAd ?? dm.bolumsuz, bekleyen.hedefAd ?? dm.bolumsuz, g.satirlar.length, tasimaToplami(g.satirlar))}</p>
        <p className="text-sm text-ink-soft">{m.yanitYokAciklama}</p>
        <div>
          <Button type="button" size="lg" disabled={gonderiliyor} onClick={() => void gonder(bekleyen)} data-tasimayi-yinele="">
            {gonderiliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <RotateCw size={18} aria-hidden="true" />}
            {gonderiliyor ? m.tasiniyor : m.yenidenDene}
          </Button>
        </div>
      </section>
    );
  }

  const kapali = !liste || liste.sayimda || !liste.dagilim;
  // Kaynak seçilmeden sorulur; kaynak seçilince yalnız eksik kalmadıysa (başkası düzeltti) söylenir
  const soru = onarim && hedef === null && depo === ilkDepo && !yukleniyor && (kaynak === undefined || (yalniz && onarim.eksik === 0)) ? onarim : null;
  return (
    <div className="flex flex-col gap-4" data-bolumler-arasi="" data-hazir={hazir ? "" : undefined}>
      <div className="flex flex-col gap-3 rounded-card bg-surface p-4 ring-1 ring-line">
        {depolar.length > 1 ? (
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-ink-soft">{m.depo}</span>
            <select value={String(depo)} disabled={gonderiliyor} onChange={(e) => depoSec(Number(e.target.value))} className={cn(fieldControl, "h-12")} data-tasima-deposu="">
              {depolar.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.arsiv ? `${d.ad} (${dm.arsivde})` : d.ad}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-sm font-medium text-ink">{secilenDepo.ad}</p>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <YerSecimi id="nereden" dil={dil} depo={secilenDepo} deger={kaynak} disabled={gonderiliyor} onSec={(y) => kaynakSec(y)} />
          <YerSecimi
            id="nereye"
            dil={dil}
            depo={secilenDepo}
            deger={hedef}
            haric={kaynak}
            disabled={gonderiliyor}
            onSec={(y) => {
              temizle();
              setHedef(y);
            }}
          />
        </div>
      </div>

      {soru?.eksik ? (
        <section className="flex flex-col gap-3 rounded-card bg-warn-soft px-4 py-4" data-onarim={soru.id}>
          <p className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{soru.bolumler.length ? m.onarim(soru.ad, soru.eksik) : m.onarimYok(soru.ad)}</p>
          <div className="flex flex-wrap gap-2">
            {soru.bolumler.map((b) => (
              <Button key={b.id} type="button" variant="secondary" size="lg" className="h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal" onClick={() => kaynakSec(b.id)} data-onarim-bolumu={b.id}>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {b.ad} · {miktarMetni(b.adet, yerel)}
                </span>
              </Button>
            ))}
          </div>
        </section>
      ) : soru ? (
        <p role="status" className="rounded-card bg-sunken px-4 py-3 text-sm text-ink [overflow-wrap:anywhere]" data-onarim={soru.id}>
          {soru.eksik === null ? dm.dagilimYok : m.onarimTamam(soru.ad)}
        </p>
      ) : null}

      {liste?.sayimda ? <Uyari ton="warn">{dm.hata.sayimda}</Uyari> : liste && !liste.dagilim ? <Uyari ton="warn">{dm.dagilimYok}</Uyari> : null}
      {liste && !liste.sayimda && liste.bekleyen ? (
        <div data-kasayi-bekleyen={liste.bekleyen}>
          <Uyari ton="warn">{m.bekleyen(liste.bekleyen)}</Uyari>
        </div>
      ) : null}
      {bilgi ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card bg-good-soft px-4 py-3 text-sm text-ink">
          <div className="min-w-0 flex-1 basis-52">
            <p className="font-medium" data-tasima-bilgisi="">
              {bilgi.metin}
            </p>
            {bilgi.ozet ? (
              <p className="[overflow-wrap:anywhere]" data-tasima-ozeti="">
                {bilgi.ozet}
              </p>
            ) : null}
          </div>
          {bilgi.geri ? (
            <Button type="button" variant="secondary" size="lg" disabled={yukleniyor} onClick={() => baslat(bilgi.geri!)} data-tasimayi-geri-al="">
              <Undo2 size={16} aria-hidden="true" />
              {m.geriAl}
            </Button>
          ) : null}
        </div>
      ) : null}
      {hata ? (
        <div data-tasima-hatasi="">
          <Uyari ton="bad" alert>
            {hata}
          </Uyari>
        </div>
      ) : null}
      {kart ? (
        <div role="alert" className="flex flex-col gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" data-burada-yok="">
          <p className="font-medium [overflow-wrap:anywhere]">{m.burdaYok(kart.ad)}</p>
          <p className="[overflow-wrap:anywhere]">{kart.yerler ? m.yerleri(kart.yerler) : m.stokYok}</p>
          {kart.transfer ? (
            <Link href={transferAcmaYolu(depo, hedef ?? undefined)} className="inline-flex min-h-11 items-center gap-1 font-medium text-accent-ink underline" data-transfer-ac="">
              {m.transferAc}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      ) : null}

      {kaynak !== undefined ? (
        <>
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-ink-soft">{um.okutEtiket}</span>
            <OkutmaKutusu
              dil={dil}
              onOkut={(o) => (o.kaynak === "kamera" ? okut(o.kod) : void okut(o.kod))}
              onHata={(h) => (h.kaynak !== "kamera" && h.kod.trim() ? void okut(h.kod) : undefined)}
              tekrarSustur={false}
              disabled={kapali || gonderiliyor}
              kamera={okuyucu}
              kameraGorunumu={{ kip: "surekli", durumSatiri: m.secilen(secim.size, tasimaToplami([...secim.values()].map((adet) => ({ adet })))) }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 basis-56">
              <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-mute" aria-hidden="true" />
              <input
                type="search"
                value={ara}
                onChange={(e) => {
                  setAra(e.target.value);
                  setSinir(SATIR_ADIMI);
                }}
                aria-label={m.ara}
                placeholder={m.ara}
                autoComplete="off"
                maxLength={200}
                className={cn(fieldControl, "h-11 pl-10")}
                data-tasima-ara=""
              />
            </div>
            {kategoriler.length ? (
              <select
                value={etkinKategori}
                onChange={(e) => {
                  setKategori(e.target.value);
                  setSinir(SATIR_ADIMI);
                }}
                aria-label={m.kategori}
                className={cn(fieldControl, "h-11 min-w-0 flex-1 basis-48")}
                data-tasima-kategori=""
              >
                <option value="">{m.butunKategoriler}</option>
                {kategoriler.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
          {yalniz && urun ? (
            <div>
              <Button type="button" variant="secondary" size="lg" className="h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal" onClick={() => setYalniz(false)} title={m.hepsiniGoster} data-yalniz-urun="">
                <X size={16} aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{m.yalniz(urun.ad)}</span>
                <span className="sr-only">{m.hepsiniGoster}</span>
              </Button>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" size="lg" disabled={kapali || gonderiliyor || yukleniyor || !secilebilir.length} onClick={hepsiniSec} data-hepsini-sec={secilebilir.length}>
              {m.hepsiniSec} ({miktarMetni(secilebilir.length, yerel)})
            </Button>
            {secim.size ? (
              <Button type="button" variant="ghost" size="lg" disabled={gonderiliyor} onClick={() => secimYaz(new Map())} data-secimi-kaldir="">
                {m.secimiKaldir}
              </Button>
            ) : null}
          </div>
          {liste?.gizli ? (
            <p className="text-sm text-ink-mute" data-gizli-urun={liste.gizli}>
              {m.gizli(liste.gizli)}
            </p>
          ) : null}
        </>
      ) : null}

      {listeHatasi ? (
        <div className="flex flex-col items-start gap-2" data-liste-hatasi="">
          <Uyari ton="bad" alert>
            {listeHatasi}
          </Uyari>
          {kaynak !== undefined ? (
            <Button type="button" variant="secondary" size="lg" onClick={() => void getir(depo, kaynak)}>
              <RotateCw size={16} aria-hidden="true" />
              {m.yenidenDene}
            </Button>
          ) : null}
        </div>
      ) : null}
      {yukleniyor ? (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-mute">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          {m.yukleniyor}
        </p>
      ) : null}
      {liste && !gorunen.length ? <EmptyState icon={<PackageOpen size={22} aria-hidden="true" />} title={urunler.length ? m.suzgecteYok : m.bosKaynak} /> : null}
      {liste && gorunen.length ? (
        <ul className={cn("divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line", yukleniyor && "opacity-60")} aria-busy={yukleniyor || undefined} data-tasima-listesi={gorunen.length}>
          {gorunen.slice(0, sinir).map((x) => (
            <Satir key={x.id} x={x} secili={secim.get(x.id) ?? 0} kapali={kapali || gonderiliyor || yukleniyor} dil={dil} onAdet={(n) => adetYaz(x, n)} />
          ))}
        </ul>
      ) : null}
      {liste && gorunen.length > sinir ? (
        <div>
          <Button type="button" variant="secondary" size="lg" onClick={() => setSinir((n) => n + SATIR_ADIMI)} data-daha-fazla="">
            {m.dahaFazla(gorunen.length - sinir)}
          </Button>
        </div>
      ) : null}

      {liste && urunler.length ? (
        <div className="sticky bottom-(--mobile-nav-h,0px) z-10 flex items-center justify-between gap-3 rounded-card bg-surface px-4 py-3 shadow-lg ring-1 ring-line" data-tasima-cubugu="">
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="text-sm font-medium text-ink tabular" data-secilen={secim.size}>
              {m.secilen(secim.size, tasimaToplami([...secim.values()].map((adet) => ({ adet }))))}
            </p>
            {son ? (
              <p className="text-xs text-ink-soft tabular [overflow-wrap:anywhere]" data-son-okutulan="">
                {son}
              </p>
            ) : null}
          </div>
          <Button type="button" size="lg" className="shrink-0" disabled={!hazir || kapali || gonderiliyor || yukleniyor || !secim.size || hedef === undefined} onClick={tasi} data-tasi="">
            {gonderiliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
            {gonderiliyor ? m.tasiniyor : m.tasi}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Nereden ya da Nereye: deponun bölümleri ve Bölümsüz. Nereye'de seçili kaynak (`haric`), arşivdeki bölüm ve arşivdeki deponun bölümü yok */
function YerSecimi({ id, dil, depo, deger, haric, disabled, onSec }: { id: "nereden" | "nereye"; dil: SubeDili; depo: TasimaDeposu; deger: Yer; haric?: Yer; disabled: boolean; onSec: (y: Yer) => void }) {
  const dm = depoBolumuMetinleri(dil);
  return (
    <label className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
      <span className="text-[13px] font-medium text-ink-soft">{dm.tasima[id]}</span>
      <select value={yerDegeri(deger)} disabled={disabled} onChange={(e) => onSec(yerOku(e.target.value))} className={cn(fieldControl, "h-12")} data-tasima-yeri={id}>
        <option value="">{dm.tasima.secin}</option>
        <option value="yok" disabled={haric === null || (id === "nereden" && depo.arsiv)}>
          {dm.bolumsuz}
        </option>
        {depo.bolumler
          .filter((b) => id === "nereden" || (!b.arsiv && !depo.arsiv))
          .map((b) => (
            <option key={b.id} value={String(b.id)} disabled={haric === b.id}>
              {bolumPayiAdi(b, dm)}
            </option>
          ))}
      </select>
    </label>
  );
}

/** Kaynaktaki ürün: adı, kodu, buradaki adedi; taşınacak adet ve "Tümü" */
function Satir({ x, secili, kapali, dil, onAdet }: { x: BolumdekiUrun; secili: number; kapali: boolean; dil: SubeDili; onAdet: (n: number) => void }) {
  const m = depoBolumuMetinleri(dil).tasima;
  const nitelik = niteliklerOzeti(x.nitelikler);
  const kapaliSatir = kapali || !!x.bekliyor;
  const id = `tasima-adet-${x.id}`;
  return (
    <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3", secili > 0 && "bg-accent-soft")} data-tasima-urunu={x.id} data-burada={x.adet} data-secili={secili || undefined} data-bekliyor={x.bekliyor ? "" : undefined}>
      <div className="flex min-w-0 flex-1 basis-44 flex-col gap-0.5">
        <span className="font-medium break-words text-ink">{x.ad}</span>
        {nitelik ? <span className="text-sm text-ink-soft [overflow-wrap:anywhere]">{nitelik}</span> : null}
        {x.barkod || x.sku ? <span className="text-xs break-all text-ink-mute">{x.barkod ?? skuGosterimi(x.sku ?? "")}</span> : null}
        <span className="text-sm text-ink-soft tabular">{m.burada(x.adet)}</span>
        {x.bekliyor ? <span className="text-xs text-warn">{m.bekliyor}</span> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2" data-barkod-yok="">
        <label htmlFor={id} className="sr-only">
          {m.adet(urunAdi(x))}
        </label>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={secili || ""}
          placeholder="0"
          disabled={kapaliSatir}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "");
            if (v.length <= ADET_HANESI) onAdet(Number(v));
          }}
          className={cn(fieldControl, "h-11 w-20 text-center tabular")}
          data-tasima-adedi=""
        />
        <Button type="button" variant="secondary" size="lg" disabled={kapaliSatir} aria-label={m.tumunuSec(urunAdi(x))} onClick={() => onAdet(x.adet)} data-tumu="">
          {m.tumu}
        </Button>
      </div>
    </li>
  );
}
