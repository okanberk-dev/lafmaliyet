"use client";

import { ArrowRight, Loader2, PackageOpen, RotateCw, Search, SlidersHorizontal, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { okutmaGeriBildirimi } from "@/components/barkod/geri-bildirim";
import { OkunamayanKod, OkutmaKutusu } from "@/components/barkod/okutma-kutusu";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { useSaatDilimi } from "@/components/dil/dil-saglayici";
import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import type { OkutmaHatasi } from "@/lib/barkod/okutma";
import type { OkutmaYaniti } from "@/lib/barkod/yanit";
import { notYeri, rafNotlari, secilecekAdet, taslakOku, yerdeMi, type SecimTaslagi, type YerSuzgeci } from "@/lib/perakende/bolum-yerlesim";
import { bekleyenTasimaOku, geriAlma, kategoriSecenekleri, kaynaktaArama, TASIMA_SATIR_EN_COK, tasimaToplami, yalnizDuzeltme, yerSayimda, type BekleyenTasima, type BolumPayi, type TasimaAdresi, type TasimaSayimi } from "@/lib/perakende/depo-bolumu";
import { bolumDagilimiMetni, bolumPayiAdi, depoBolumuHatasi, depoBolumuHataKodu, depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { kategoriOnekiTutar, niteliklerOzeti, skuGosterimi } from "@/lib/perakende/katalog";
import { belgeYolu, transferAcmaYolu } from "@/lib/perakende/magaza-ekranlari";
import { miktarMetni } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { magazaBolumdekiler, magazaBolumTasi, magazaTasimadaAra } from "@/server/actions/magaza-depo-bolumu";
import { magazaUrunBul } from "@/server/actions/magaza-urun";
import type { Bolumdekiler, BolumdekiUrun, TasimaDeposu, UrununBolumleri } from "@/server/perakende/depo-bolumu";
import type { UrunKarti } from "@/server/perakende/urun-bul";

import { GecmisTasimalar } from "./bolum-gecmisi";
import { CokYerliUrun } from "./cok-yerli-urun";
import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";

/*
 * Bölümler arası taşıma (docs/MAGAZA-STOK.md › Bölümler arası taşıma): Nereden ve Nereye seçilir, kaynaktaki ürünler adetleriyle
 * listelenir. Satırda adet ya da "Tümü"; arama ve süzgeçten geçenlerin hepsi tek düğmeyle seçilir. Okutma ürünün hepsini ya da bir
 * adedini seçer ("Her okutma"; Bölümsüz'den hepsi, bölümden bir, son seçim cihazda). Kasayı bekleyen belgenin ürünü seçilemez.
 * Kural sunucuda (src/server/perakende/depo-bolumu.ts › bolumTasi).
 *
 * Hızlı ayırma: Bölümsüz'de sayımın raf notuyla ya da sayımla süzülünce orada sayılanlar seçili gelir; birden çok yerde sayılan ürün
 * yerlerine ayrı ayrı yerleştirilir (cok-yerli-urun.tsx). Başka bölümde duran ürün okutulunca buraya alınabilir. Bunlar kendi
 * taşımalarıdır (`ek`), ekrandaki seçime dokunmaz. Seçim varken yer değişirse önce sorulur; gönderilmemiş seçim cihazda durur ve ekran
 * yeniden açılınca önerilir (`taslak`): sürdürmeden ya da silmeden başka seçim yapılmaz.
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

/** Aramada yazma bu kadar durunca eşanlamlılar sunucuya sorulur */
const ARAMA_BEKLEME_MS = 300;

type Yer = number | null | undefined;
/** `depoda`: ürünün bu depodaki payları; Nereden ve Nereye dışındakilerden buraya alınır */
type Kart = { id: number; ad: string; yerler: string | null; transfer: boolean; depoda: BolumPayi[] };
/** `ozet`: yapılan taşımaların nereden nereye olduğu; `geri`: geri alınabiliyorsa gönderilecek ters taşımalar */
type Bilgi = { metin: string; ozet?: string[]; geri?: BekleyenTasima[] };
/** Her okutmanın seçtiği: ürünün hepsi ya da bir adet */
type OkutmaKipi = "hepsi" | "bir";
type KipSecimi = { bolumsuz: OkutmaKipi; bolum: OkutmaKipi };
/** Seçim varken istenen yer değişikliği: `yer` null ise yalnız vazgeçilir ya da seçim silinir */
type Gecis = { yer: string | null; uygula: () => void };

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

/** Cihaza yazılan kayıt: taşıma, ardından gidecekleriyle */
const sirayla = (b: BekleyenTasima, kalan: BekleyenTasima[]): BekleyenTasima => (kalan.length ? { ...b, kalan } : b);

function saklanan(anahtar: string): BekleyenTasima | null {
  try {
    return bekleyenTasimaOku(localStorage.getItem(anahtar));
  } catch {
    return null;
  }
}

function okunan(anahtar: string): string | null {
  try {
    return localStorage.getItem(anahtar);
  } catch {
    return null;
  }
}

function yaz(anahtar: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(anahtar);
    else localStorage.setItem(anahtar, JSON.stringify(v));
  } catch {
    // depolama kapalı ya da dolu: seçim yalnız ekranda
  }
}

const KIP_ANAHTARI = "asilpos.bolum-okutma";
const ILK_KIP: KipSecimi = { bolumsuz: "hepsi", bolum: "bir" };
function kipOku(): KipSecimi {
  try {
    const v = JSON.parse(okunan(KIP_ANAHTARI) ?? "null") as Partial<KipSecimi> | null;
    const kip = (x: unknown, ilk: OkutmaKipi): OkutmaKipi => (x === "hepsi" || x === "bir" ? x : ilk);
    return { bolumsuz: kip(v?.bolumsuz, ILK_KIP.bolumsuz), bolum: kip(v?.bolum, ILK_KIP.bolum) };
  } catch {
    return ILK_KIP;
  }
}

const taslakYap = (t: Omit<SecimTaslagi, "an">): SecimTaslagi => ({ ...t, an: Date.now() });

/** Süzgecin sayımları: gün, sayan ve listedeki kaç ürünü okuttuğu */
function sayimSecenekleri(liste: Bolumdekiler, dil: SubeDili, yerel: string, timeZone: string | undefined): { id: number; ad: string }[] {
  const n = new Map<number, number>();
  for (const x of liste.urunler) for (const id of x.yerlesim?.sayimlar ?? []) n.set(id, (n.get(id) ?? 0) + 1);
  const m = depoBolumuMetinleri(dil).tasima.suz;
  return (liste.sayimlar ?? []).map((x) => ({ id: x.id, ad: m.sayimAdi(new Date(x.an).toLocaleDateString(yerel, { day: "numeric", month: "long", timeZone }), x.kisi, n.get(x.id) ?? 0, x.id) }));
}

/** Süzülen yerde kendiliğinden seçilecekler; `once` seçili olanlar durur */
function onerilenler(liste: Bolumdekiler | null, s: YerSuzgeci | null, once: ReadonlyMap<number, number> = new Map()): ReadonlyMap<number, number> {
  const yeni = new Map(once);
  if (s && liste && !liste.sayimda)
    for (const x of liste.urunler) {
      const n = x.bekliyor || yeni.has(x.id) || yeni.size >= TASIMA_SATIR_EN_COK ? 0 : secilecekAdet(x.yerlesim, s);
      if (n > 0) yeni.set(x.id, n);
    }
  return yeni;
}

/** Bölüm sayımı taşımanın iki yerinden birini kapattı mı (tam sayım ve sayan kişi ayrı: orada seçim durur) */
const sayimKapatti = (sayim: TasimaSayimi | null | undefined, ...yerler: Yer[]): boolean => !!sayim?.bolumler && yerler.some((y) => y !== undefined && yerSayimda(sayim, y));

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
  esanlamli = false,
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
  /** Aramada eşanlamlılar sunucuya sorulur (dili Türkçe olmayan mağaza) */
  esanlamli?: boolean;
}) {
  const dm = depoBolumuMetinleri(dil);
  const m = dm.tasima;
  const um = urunMetinleri(dil);
  const hataMetni = useHataMetni();
  const saatDilimi = useSaatDilimi();
  const anahtar = `asilpos.bolum-tasima:${sube}:${kisiId}`;
  const taslakAnahtari = `asilpos.bolum-secim:${sube}:${kisiId}`;
  /** Düzeltilen ürün: hedefi Bölümsüz olan, eksik adetli bağlantı */
  const duzeltilen = adres.hedef === null && adres.adet !== undefined ? urun : null;

  const [depo, setDepo] = useState(ilkDepo);
  const [kaynak, setKaynak] = useState<Yer>(adres.kaynak);
  const [hedef, setHedef] = useState<Yer>(adres.hedef);
  const [liste, setListe] = useState<Bolumdekiler | null>(ilk);
  /** Deponun son okunan açık sayımı: kaynak değişirken liste boşalsa da kapalı yerler kapalı kalır */
  const [sayim, setSayim] = useState<TasimaSayimi | null>(ilk?.sayim ?? null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [listeHatasi, setListeHatasi] = useState<string | null>(null);
  /** Raf notu ya da sayım süzgeci ve yazılışı */
  const [yer, setYer] = useState<{ s: YerSuzgeci; ad: string } | null>(() => {
    const not = adres.not === undefined ? null : notYeri(adres.not);
    return not === null ? null : { s: { not }, ad: ilk?.yerler?.find((y) => y.yer === not)?.ad ?? adres.not! };
  });
  const [secim, setSecim] = useState<ReadonlyMap<number, number>>(() => {
    if (yer) return onerilenler(ilk, yer.s);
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
  /** Cihazda yarım kalmış seçim: sürdürülür ya da silinir */
  const [taslak, setTaslak] = useState<SecimTaslagi | null>(null);
  const [gecis, setGecis] = useState<Gecis | null>(null);
  const [kipler, setKipler] = useState<KipSecimi>(ILK_KIP);
  const [suzAcik, setSuzAcik] = useState(false);
  /** Sunucunun eşanlamlıyla bulduğu ürünler ve arandıkları metin */
  const [bulunan, setBulunan] = useState<{ arama: string; ids: ReadonlySet<number> }>({ arama: "", ids: new Set() });
  /** Yapılan taşımayla artar: geçmiş yeniden okunur */
  const [surum, setSurum] = useState(0);
  /** Seçimi kişi mi yaptı: süzgecin kendiliğinden seçtiği süzgeçle değişir, kişinin seçimi değişmez ve cihazda saklanır */
  const kisiSecti = useRef(duzeltilen !== null || adres.adet !== undefined);
  /** Cihazdaki yarım seçimi bu ekran yazdı: boşalınca yalnız o zaman siler (başka sekmeninki durur) */
  const taslakYazildi = useRef(false);
  /** Ardından gönderilecek taşımalar, bu sırada yapılanlar ve bitince olacak yer değişikliği */
  const sirada = useRef<{ kalan: BekleyenTasima[]; yapilan: { b: BekleyenTasima; adet: number }[]; sonra: (() => void) | null }>({ kalan: [], yapilan: [], sonra: null });
  const istek = useRef(0);
  const calisan = useRef(false);
  /** Liste okunuyor (`yukleniyor`un çizimi beklemeyen hâli) */
  const okunuyor = useRef(false);
  /** Taşıma giderken okutulup eklenmeyen ürünün yazısı: sıradaki taşıma ya da yer değişikliği silmez; taşıma bitince, reddedilince ve yanıtı gelmeyen yinelenince de yazar */
  const kacan = useRef<string | null>(null);
  /** Seçimin başladığı listenin anı: o yer sonra sayılıp uygulandıysa sunucu taşımayı reddeder (`bolumTasiSemasi.okundu`) */
  const okundu = useRef<string | null>(secim.size ? (ilk?.an ?? null) : null);
  /** Artınca okutma kutusu odağı geri alır: kutu taşınırken ve liste gelirken açık kaldığı için kendiliğinden almaz */
  const [odakAni, setOdakAni] = useState(0);
  /** Okutmanın gördüğü güncel liste ve seçim (kamera ve sunucu yanıtı çizimden bağımsız gelir) */
  const simdi = useRef({ liste, secim, hedef });
  useEffect(() => {
    simdi.current.liste = liste;
    simdi.current.hedef = hedef;
  }, [liste, hedef]);

  const cihaziOku = useEffectEvent(() => {
    // Ekran görünür kalırken (geri düğmesi) yeniden okunmaz: seçim zaten ekranda
    if (hazir) return;
    setBekleyen(saklanan(anahtar));
    setKipler(kipOku());
    if (!duzeltilen) setTaslak(taslakOku(okunan(taslakAnahtari), depolar, Date.now()));
    setHazir(true);
  });
  useEffect(() => {
    const t = setTimeout(() => cihaziOku(), 0);
    return () => clearTimeout(t);
  }, [anahtar]);

  const secimYaz = useCallback((yeni: ReadonlyMap<number, number>) => {
    simdi.current.secim = yeni;
    setSecim(yeni);
    if (yeni.size) {
      okundu.current ??= simdi.current.liste?.an ?? null;
      return;
    }
    okundu.current = null;
    kisiSecti.current = false;
    setGecis(null);
  }, []);
  /** Kişinin yaptığı seçim */
  const elleSec = (yeni: ReadonlyMap<number, number>) => {
    kisiSecti.current = true;
    secimYaz(yeni);
  };

  // Gönderilmemiş seçim cihazda: sayfa kapanırsa yeniden açılınca önerilir. Düzeltmede seçim bağlantıdan yeniden kurulur
  useEffect(() => {
    if (!hazir || taslak || bekleyen || gonderiliyor || duzeltilen) return;
    const kayit: SecimTaslagi | null = kisiSecti.current && secim.size && kaynak !== undefined ? taslakYap({ depoId: depo, kaynak, ...(hedef === undefined ? {} : { hedef }), secim: [...secim], ...(okundu.current ? { okundu: okundu.current } : {}) }) : null;
    if (kayit || taslakYazildi.current) yaz(taslakAnahtari, kayit);
    taslakYazildi.current = kayit !== null;
  }, [hazir, taslak, bekleyen, gonderiliyor, duzeltilen, secim, depo, kaynak, hedef, taslakAnahtari]);

  // Eşanlamlılar: yazma durunca sorulur; yanıt gelmezse ekrandaki arama yine çalışır
  useEffect(() => {
    const arama = ara.trim();
    if (!esanlamli || !arama) return;
    let gecti = false;
    const t = setTimeout(() => {
      void magazaTasimadaAra(sube, arama)
        .catch(() => null)
        .then((r) => {
          if (!gecti) setBulunan({ arama, ids: new Set(r?.ok ? r.data : []) });
        });
    }, ARAMA_BEKLEME_MS);
    return () => {
      gecti = true;
      clearTimeout(t);
    };
  }, [ara, esanlamli, sube]);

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
    okunuyor.current = true;
    setYukleniyor(true);
    setListeHatasi(null);
    setOdakAni((n) => n + 1);
    const r = await magazaBolumdekiler(sube, d, k ?? null, o?.id).catch(() => null);
    if (no !== istek.current) return;
    okunuyor.current = false;
    setYukleniyor(false);
    // Liste gelirken odaktaki düğme kalktıysa; bu arada açılan seçici kapanmaz
    if (!document.activeElement || document.activeElement === document.body) setOdakAni((n) => n + 1);
    if (!r?.ok) {
      if (o) setOnarim(null);
      setListe(null);
      setListeHatasi(r ? depoBolumuHatasi(dil, r.error) : m.listeHatasi);
      return;
    }
    setSayim(r.data.sayim);
    const kalan = o ? (r.data.urun ?? null) : null;
    const oncekiEksik = sonEksik.current;
    const azaldi = !!o && (kalan?.eksik ?? 0) < oncekiEksik;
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
    simdi.current.liste = r.data;
    // Bölüm sayımı seçimin bir yerini kapattı: sayım o malı yeni yerinde sayacak, seçim sonra gönderilirse mal ikinci kez taşınırdı.
    // Düzeltilen ürünün eksik kadar seçimi durur: eksik adetten yeniden kurulur
    const duzeltme = !!o && simdi.current.hedef === null && [...simdi.current.secim].every(([id, n]) => id === o.id && n <= oncekiEksik);
    if (!duzeltme && simdi.current.secim.size && sayimKapatti(r.data.sayim, k, simdi.current.hedef)) {
      secimYaz(new Map());
      setHata(m.secimSilindi);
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
    return r.data;
  };

  /** Sayfa yeniden görününce (geri düğmesi) liste ve eksik adet o anki stoktan okunur; yarım seçim kalır */
  const gorundu = useRef(false);
  const geriDonuldu = useEffectEvent(() => {
    if (taslak || calisan.current || saklanan(anahtar) || (kaynak === undefined && !duzeltilen && !sayim)) return;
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
    setGecis(null);
  };
  const kaynakSec = (y: Yer, d = depo) => {
    temizle();
    setKaynak(y);
    secimYaz(new Map());
    setKategori("");
    setYer(null);
    setSinir(SATIR_ADIMI);
    if (y !== undefined && y === hedef) setHedef(undefined);
    // Eski kaynağın listesi hemen kalkar: yenisi gelene kadar okutulan ürün eskisinde aranmaz
    simdi.current.liste = null;
    setListe(null);
    setListeHatasi(null);
    if (y === undefined) {
      istek.current++;
      okunuyor.current = false;
      setYukleniyor(false);
    } else void getir(d, y, { sec: y !== null && hedef === null });
  };
  const depoSec = (d: number) => {
    setDepo(d);
    setSayim(null);
    setHedef(undefined);
    setYalniz(false);
    // Arşivdeki deponun Bölümsüz'ünden taşınacak yer yok: kaynağı kişi seçer
    kaynakSec(depolar.find((x) => x.id === d)?.arsiv ? undefined : null, d);
  };
  /** Seçim varken yer değişikliği önce sorulur: seçilenler ne eski yerde unutulur ne yeni yere gider */
  const sorarak = (yeniYer: string | null, uygula: () => void) => {
    // Düzeltmede seçim eksik adettir, kaynak seçilince yeniden kurulur
    if (!simdi.current.secim.size || (duzeltilen && depo === ilkDepo)) return uygula();
    temizle();
    setGecis({ yer: yeniYer, uygula });
  };
  const hedefSec = (y: Yer) => {
    const uygula = () => {
      setHata(null);
      setBilgi(null);
      setSon(null);
      setGecis(null);
      setHedef(y);
    };
    // Henüz hedef yokken ya da hedef kaldırılırken seçim olduğu yerde kalır
    if (hedef === undefined || y === undefined || y === hedef) uygula();
    else sorarak(bolumAdi(y), uygula);
  };
  const surdur = async (t: SecimTaslagi) => {
    setTaslak(null);
    temizle();
    setDepo(t.depoId);
    setSayim(null);
    setKaynak(t.kaynak);
    setHedef(t.hedef);
    setYalniz(false);
    setYer(null);
    setKategori("");
    setSinir(SATIR_ADIMI);
    simdi.current.liste = null;
    setListe(null);
    // Anı yazmayan sürümün kaydı: saklandığı an, yeni okunacak listeninkinden doğru
    okundu.current = t.okundu ?? new Date(t.an).toISOString();
    elleSec(new Map(t.secim));
    const gelen = await getir(t.depoId, t.kaynak);
    // Kör sayım ürünleri gizliyorsa seçim boşaldı ama kaybolmaz: sayım bitince yeniden önerilir
    if (gelen?.gizli && !simdi.current.secim.size) {
      yaz(taslakAnahtari, t);
      taslakYazildi.current = false;
    }
    const azalan = t.secim.length - simdi.current.secim.size;
    if (azalan > 0 && !sayimKapatti(gelen?.sayim, t.kaynak, t.hedef)) setBilgi({ metin: m.taslak.azaldi(azalan) });
  };

  // ---- Gönderim
  const gonder = async (b: BekleyenTasima) => {
    if (calisan.current) return;
    calisan.current = true;
    setGonderiliyor(true);
    temizle();
    // Sayfa yenilendiyse sıradakiler cihazdaki kayıttan gelir
    if (b.kalan && !sirada.current.kalan.length) sirada.current.kalan = [...b.kalan];
    const r = await magazaBolumTasi(sube, b.girdi).catch(() => null);
    calisan.current = false;
    setGonderiliyor(false);
    if (!r || (!r.ok && !r.kesin)) {
      setBekleyen(b);
      return;
    }
    if (saklanan(anahtar)?.girdi.islemId === b.girdi.islemId) sakla(anahtar, null);
    setBekleyen(null);
    const sira = sirada.current;
    if (r.ok) {
      sira.yapilan.push({ b, adet: r.data.adet });
      setSurum((n) => n + 1);
      if (!b.ek) {
        setYalniz(false);
        secimYaz(new Map());
      }
      const sonraki = sira.kalan.shift();
      if (sonraki) {
        sakla(anahtar, sirayla(sonraki, sira.kalan));
        return void gonder(sonraki);
      }
    }
    // Sıra bitti ya da ret geldi: kalanlar gönderilmez, yapılanlar yazar
    const { yapilan, sonra } = sira;
    sirada.current = { kalan: [], yapilan: [], sonra: null };
    const okuma = istek.current;
    if (r.ok) sonra?.();
    const eklenmeyen = kacan.current;
    kacan.current = null;
    if (eklenmeyen) setHata(eklenmeyen);
    if (yapilan.length)
      setBilgi({
        metin: m.tasindi(yapilan.reduce((t, x) => t + x.adet, 0)),
        ozet: yapilan.map(({ b: x, adet }) => m.ozet(x.kaynakAd ?? dm.bolumsuz, x.hedefAd ?? dm.bolumsuz, x.girdi.satirlar.length, adet)),
        geri: yapilan.flatMap(({ b: x }) => geriAlma(x, depolar, crypto.randomUUID()) ?? []),
      });
    if (!r.ok) {
      const g = b.girdi;
      const kod = depoBolumuHataKodu(r.error);
      const sayimda = !b.ek && !yalnizDuzeltme(g) && (kod === "bolum_sayimda" || kod === "bolum_sayildi");
      if (sayimda) secimYaz(new Map());
      const sonucu = b.geri ? m.geriAlinmadi : !sayimda ? null : kod === "bolum_sayildi" ? m.secimSayildi : m.secimSilindi;
      setHata([depoBolumuHatasi(dil, r.error), sonucu, eklenmeyen].filter(Boolean).join(". "));
      // Sayfa yenilendikten sonra yeniden denenip reddedildiyse seçim ekranda değil: yarım kalan seçim olarak önerilir
      if (!sayimda && !b.ek && !g.duzeltme && !simdi.current.secim.size)
        setTaslak(taslakYap({ depoId: g.depoId, kaynak: g.kaynakBolumId, hedef: g.hedefBolumId, secim: g.satirlar.map((x) => [x.urunId, x.adet]), ...(g.okundu ? { okundu: g.okundu } : {}) }));
    }
    // Kaynak değiştiyse yeni yerin listesi zaten okunuyor (kaynakSec)
    if (okuma === istek.current && (kaynak !== undefined || duzeltilen)) void getir(depo, kaynak, { sor: r.ok && hedef === null && !b.ek });
  };
  /**
   * Liste önce cihaza yazılır, sonra gönderilir; başka sekmede yanıtı gelmemiş taşıma varsa önce o biter. Birden çok taşıma sırayla
   * gider: birinin yanıtı gelmeden öbürü gönderilmez
   */
  const baslat = ([ilkTasima, ...kalan]: BekleyenTasima[], sonra: (() => void) | null = null) => {
    if (calisan.current) return;
    const onceki = saklanan(anahtar);
    if (onceki) {
      setBekleyen(onceki);
      return;
    }
    sirada.current = { kalan, yapilan: [], sonra };
    sakla(anahtar, sirayla(ilkTasima, kalan));
    if (!ilkTasima.ek) yaz(taslakAnahtari, null);
    void gonder(ilkTasima);
  };
  const yerAdi = (y: number | null) => (y === null ? null : bolumAdi(y));
  const tasi = (sonra: (() => void) | null = null) => {
    if (kaynak === undefined || hedef === undefined || !secim.size) return;
    const duzeltme = hedef === null && depo === ilkDepo && onarim?.eksik && secim.has(onarim.id) ? { urunId: onarim.id, adet: Math.min(onarim.eksik, secim.get(onarim.id)!) } : null;
    const girdi = { islemId: crypto.randomUUID(), depoId: depo, kaynakBolumId: kaynak, hedefBolumId: hedef, satirlar: [...secim].map(([urunId, adet]) => ({ urunId, adet })), ...(duzeltme ? { duzeltme } : {}), ...(okundu.current ? { okundu: okundu.current } : {}) };
    baslat([{ girdi, kaynakAd: yerAdi(kaynak), hedefAd: yerAdi(hedef) }], sonra);
  };
  /** Seçimden ayrı, tek ürünlük taşımalar: ekrandaki seçim durur */
  const ekTasi = (urunId: number, l: { kaynak: number | null; hedef: number | null; adet: number }[]) =>
    baslat(
      l.map((x) => ({
        girdi: { islemId: crypto.randomUUID(), depoId: depo, kaynakBolumId: x.kaynak, hedefBolumId: x.hedef, satirlar: [{ urunId, adet: x.adet }], ...(liste ? { okundu: liste.an } : {}) },
        kaynakAd: yerAdi(x.kaynak),
        hedefAd: yerAdi(x.hedef),
        ek: true as const,
      })),
    );

  // ---- Açık sayım
  const yerKapali = (y: Yer) => y !== undefined && yerSayimda(sayim, y);
  /** Bölüm sayımında yetkiliye öteki bölümler açıktır; tam ve kategori sayımında, sayan kişiye her sayımda deponun tamamı kapalı */
  const sayimMetni = sayim?.bolumler ? dm.hata.bolum_sayimda : dm.hata.sayimda;

  // ---- Seçim
  const kip = kaynak === null ? kipler.bolumsuz : kipler.bolum;
  const kipSec = (k: OkutmaKipi) => {
    const yeni = kaynak === null ? { ...kipler, bolumsuz: k } : { ...kipler, bolum: k };
    setKipler(yeni);
    yaz(KIP_ANAHTARI, yeni);
  };
  const adetYaz = (x: BolumdekiUrun, n: number) => {
    const yeni = new Map(simdi.current.secim);
    if (n > 0) yeni.set(x.id, Math.min(n, x.adet));
    else yeni.delete(x.id);
    elleSec(yeni);
    setBilgi(null);
    setSon(null);
  };
  const okutulaniEkle = (x: BolumdekiUrun): OkutmaYaniti => {
    const ad = urunAdi(x);
    if (x.bekliyor) return { tur: "ret", metin: `${ad}: ${m.bekliyor}` };
    const n = simdi.current.secim.get(x.id) ?? 0;
    if (kip === "hepsi") {
      // Yazılmış adet okutmayla değişmez
      const metin = n ? m.zatenSecili(ad) : `${ad} · ${m.eklendi(x.adet)}`;
      if (!n) adetYaz(x, x.adet);
      setSon(metin);
      if (urun && x.id !== urun.id) setYalniz(false);
      return { tur: "kabul", ad, ayrinti: n ? m.zatenSecili(ad) : m.eklendi(x.adet) };
    }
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
    const burasi = depodakiler.find((d) => d.id === depo);
    const depoda: BolumPayi[] = burasi ? (burasi.bolumler ?? [{ id: null, ad: "", arsiv: false, miktar: burasi.miktar }]) : [];
    setKart({ id: k.urun.id, ad, yerler: yerler || null, transfer: magaza > 0 && !secilenDepo.arsiv, depoda: depoda.filter((b) => b.miktar > 0) });
    return { tur: "ret", metin: `${m.burdaYok(ad)}. ${yerler ? m.yerleri(yerler) : m.stokYok}` };
  };
  /**
   * Okutma şu an yazılamıyorsa nedeni. Taşıma giderken ve liste yenilenirken okutulan ürün eski listede aranmaz: seçilmiş görünüp liste
   * gelince düşerdi
   */
  const okutmaEngeli = (): string | null => {
    if (taslak) return m.taslak.once;
    if (gecis) return gecisSorusu;
    if (calisan.current || okunuyor.current) return m.okutulamadi;
    if (bekleyen) return m.yanitYok;
    const l = simdi.current.liste;
    if (!l) return kaynak === undefined ? m.kaynakSec : (listeHatasi ?? m.okutulamadi);
    if (yerKapali(kaynak) || yerKapali(hedef)) return sayimMetni;
    return l.dagilim ? null : dm.dagilimYok;
  };
  const kaynaktaki = (kod: string) => simdi.current.liste?.urunler.find((x) => x.barkod === kod.trim());
  const okut = async (kod: string, kamera = false): Promise<OkutmaYaniti> => {
    const bitir = (y: OkutmaYaniti) => {
      setHata(y.tur === "ret" ? y.metin : null);
      // Taşıma giderken her okutma ret alır (okutmaEngeli)
      if (calisan.current && y.tur === "ret") kacan.current = y.metin;
      return y;
    };
    const engel = okutmaEngeli();
    if (engel !== null) return bitir({ tur: "ret", metin: engel });
    setKart(null);
    setBilgi(null);
    setSon(null);
    const burada = kaynaktaki(kod);
    if (burada) return bitir(okutulaniEkle(burada));
    const r = await magazaUrunBul(sube, kod).catch(() => null);
    // Yanıt beklenirken taşıma başladıysa ya da liste yenileniyorsa ürün yeniden okutulur; okutulurken "tamam" sesi çalmıştı
    if (calisan.current || okunuyor.current) {
      if (!kamera) okutmaGeriBildirimi("hata");
      return bitir({ tur: "ret", metin: m.okutulamadi });
    }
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
  const okuyucuYolu = { taniyor: (kod: string) => !!kaynaktaki(kod), almaz: () => okutmaEngeli() !== null, onHata: (h: OkutmaHatasi) => void okut(h.kod) };
  useBarkodOkuyucu({ ...okuyucuYolu, etkin: okuyucu, onOkut: (o) => void okut(o.kod), tekrarSustur: false });

  // ---- Liste
  const urunler = useMemo(() => liste?.urunler ?? [], [liste]);
  const kategoriler = useMemo(() => kategoriSecenekleri(urunler), [urunler]);
  // Kategorinin malı bitince seçenek de kalkar: süzgeç kutuda yazandan (Bütün kategoriler) farklı kalmaz
  const etkinKategori = kategoriler.includes(kategori) ? kategori : "";
  const araniyor = esanlamli && !!ara.trim() && bulunan.arama !== ara.trim();
  const suzulen = useMemo(() => {
    const bulur = kaynaktaArama(ara);
    const es = bulunan.arama === ara.trim() ? bulunan.ids : null;
    return urunler.filter(
      (x) =>
        (!yalniz || !urun || x.id === urun.id) &&
        (!etkinKategori || kategoriOnekiTutar(x.kategoriYolu, etkinKategori)) &&
        (!yer || yerdeMi(x.yerlesim, yer.s)) &&
        (!bulur || bulur(x) || !!es?.has(x.id)),
    );
  }, [urunler, ara, bulunan, etkinKategori, yer, yalniz, urun]);
  /** Yer süzülünce ürünler ayrılır: tek yerde sayılanlar listede, birden çok yerde sayılanlar ve kalanlar altında */
  const turde = (t: string) => (yer ? suzulen.filter((x) => x.yerlesim?.tur === t) : []);
  const gorunen = yer ? turde("tek") : suzulen;
  const cokYerli = turde("cok");
  const kalanlar = turde("kalan");
  const notlar = useMemo(() => (liste ? rafNotlari(liste, dil) : []), [liste, dil]);
  const sayimlar = useMemo(() => (liste ? sayimSecenekleri(liste, dil, yerel, saatDilimi) : []), [liste, dil, yerel, saatDilimi]);
  const okutulanYer = (y: string): string => liste?.yerler?.find((x) => x.yer === y)?.ad ?? m.suz.notsuz(Number(y.slice(2)));
  const yerSuz = (y: { s: YerSuzgeci; ad: string } | null) => {
    temizle();
    setYer(y);
    setSinir(SATIR_ADIMI);
    if (y) setYalniz(false);
    if (!kisiSecti.current) secimYaz(onerilenler(liste, y?.s ?? null));
  };
  const sayilanlar = yer ? onerilenler(liste, yer.s, secim).size - secim.size : 0;
  const secilebilir = gorunen.filter((x) => !x.bekliyor);
  const hepsiniSec = () => {
    const yeni = new Map(simdi.current.secim);
    let kesildi = false;
    for (const x of secilebilir) {
      if (!yeni.has(x.id) && yeni.size >= TASIMA_SATIR_EN_COK) kesildi = true;
      else yeni.set(x.id, x.adet);
    }
    elleSec(yeni);
    temizle();
    if (kesildi) setBilgi({ metin: m.ilkler(TASIMA_SATIR_EN_COK) });
  };

  const gecisSorusu = hedef === undefined || !gecis?.yer ? m.gecis.hedefsiz(secim.size) : m.gecis.soru(secim.size, bolumAdi(kaynak), bolumAdi(hedef));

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

  if (taslak) {
    const td = depolar.find((d) => d.id === taslak.depoId);
    const ad = (y: number | null) => {
      const b = y === null ? null : td?.bolumler.find((x) => x.id === y);
      return b ? bolumPayiAdi(b, dm) : dm.bolumsuz;
    };
    return (
      <section className="flex flex-col gap-3 rounded-card bg-sunken px-4 py-4" role="status" data-secim-taslagi={taslak.secim.length}>
        {hata ? (
          <div data-tasima-hatasi="">
            <Uyari ton="bad" alert>
              {hata}
            </Uyari>
          </div>
        ) : null}
        <p className="text-base font-semibold text-ink">{m.taslak.baslik}</p>
        <p className="text-sm text-ink [overflow-wrap:anywhere]">
          {depolar.length > 1 && td ? `${td.ad}: ` : ""}
          {m.taslak.ozet(ad(taslak.kaynak), taslak.hedef === undefined ? null : ad(taslak.hedef), taslak.secim.length)}
        </p>
        <p className="text-sm text-ink-soft">{m.taslak.aciklama}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="lg" onClick={() => void surdur(taslak)} data-taslagi-surdur="">
            <ArrowRight size={18} aria-hidden="true" />
            {m.taslak.surdur}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            onClick={() => {
              yaz(taslakAnahtari, null);
              setTaslak(null);
              setHata(null);
            }}
            data-taslagi-sil=""
          >
            {m.taslak.sil}
          </Button>
        </div>
      </section>
    );
  }

  const kapali = !liste || !liste.dagilim || yerKapali(kaynak) || yerKapali(hedef);
  // Kaynak seçilmeden sorulur; kaynak seçilince yalnız eksik kalmadıysa (başkası düzeltti) söylenir
  const soru = onarim && hedef === null && depo === ilkDepo && !yukleniyor && (kaynak === undefined || (yalniz && onarim.eksik === 0)) ? onarim : null;
  return (
    <div className="flex flex-col gap-4" data-bolumler-arasi="" data-hazir={hazir ? "" : undefined}>
      <div className="flex flex-col gap-3 rounded-card bg-surface p-4 ring-1 ring-line">
        {depolar.length > 1 ? (
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-ink-soft">{m.depo}</span>
            <select value={String(depo)} disabled={gonderiliyor} onChange={(e) => {
                const d = depolar.find((x) => x.id === Number(e.target.value));
                if (d) sorarak(d.ad, () => depoSec(d.id));
              }} className={cn(fieldControl, "h-12")} data-tasima-deposu="">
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
          <YerSecimi id="nereden" dil={dil} depo={secilenDepo} sayim={sayim} deger={kaynak} disabled={gonderiliyor} onSec={(y) => sorarak(y === undefined ? null : bolumAdi(y), () => kaynakSec(y))} />
          <YerSecimi id="nereye" dil={dil} depo={secilenDepo} sayim={sayim} deger={hedef} haric={kaynak} disabled={gonderiliyor} onSec={hedefSec} />
        </div>
        {gecis ? (
          <div role="alert" className="flex flex-col gap-3 rounded-card bg-warn-soft px-4 py-3" data-gecis-sorusu="">
            <p className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{gecisSorusu}</p>
            <div className="flex flex-wrap gap-2">
              {hedef !== undefined && gecis.yer !== null ? (
                <Button type="button" size="lg" className="h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal" disabled={!hazir || kapali || gonderiliyor || yukleniyor} onClick={() => tasi(gecis.uygula)} data-tasi-ve-gec="">
                  <ArrowRight size={18} aria-hidden="true" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{m.gecis.tasi(gecis.yer)}</span>
                </Button>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={gonderiliyor}
                onClick={() => {
                  secimYaz(new Map());
                  gecis.uygula();
                }}
                data-secimi-sil=""
              >
                {m.gecis.sil}
              </Button>
              <Button type="button" variant="ghost" size="lg" disabled={gonderiliyor} onClick={() => setGecis(null)} data-gecisten-vazgec="">
                {m.gecis.vazgec}
              </Button>
            </div>
          </div>
        ) : null}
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

      {sayim ? (
        <div className="flex flex-col items-start gap-1" data-acik-sayim={sayim.id}>
          <Uyari ton="warn">{sayimMetni}</Uyari>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link href={belgeYolu("sayim", sayim.id)} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent-ink underline" data-acik-sayima-git="">
              {m.acikSayimaGit}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={gonderiliyor || yukleniyor}
              onClick={() => {
                setHata(null);
                void getir(depo, kaynak);
              }}
              data-sayimi-yenile=""
            >
              <RotateCw size={16} aria-hidden="true" />
              {m.sayimiYenile}
            </Button>
          </div>
        </div>
      ) : liste && !liste.dagilim ? (
        <Uyari ton="warn">{dm.dagilimYok}</Uyari>
      ) : null}
      {liste && (!sayim || sayim.bolumler) && liste.bekleyen ? (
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
            {bilgi.ozet?.map((x) => (
              <p key={x} className="[overflow-wrap:anywhere]" data-tasima-ozeti="">
                {x}
              </p>
            ))}
          </div>
          {bilgi.geri?.length ? (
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
          {secilenDepo.arsiv
            ? null
            : kart.depoda
                .filter((b) => b.id !== kaynak && b.id !== hedef && !yerSayimda(sayim, b.id))
                .map((b) => (
                  <BurayaAl
                    key={`${kart.id}-${b.id}-${kip}`}
                    urunAdi={kart.ad}
                    bolum={bolumPayiAdi(b, dm)}
                    enCok={b.miktar}
                    ilkAdet={kip === "hepsi" ? b.miktar : 1}
                    kapali={kapali || gonderiliyor || yukleniyor || !hazir || !!gecis}
                    hedefsiz={hedef === undefined}
                    dil={dil}
                    onAl={(adet) => ekTasi(kart.id, [{ kaynak: b.id, hedef: hedef!, adet }])}
                  />
                ))}
        </div>
      ) : null}

      {kaynak !== undefined ? (
        <>
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-ink-soft">{um.okutEtiket}</span>
            <OkunamayanKod.Provider value={okuyucuYolu}>
              <OkutmaKutusu
                dil={dil}
                onOkut={(o) => (o.kaynak === "kamera" ? okut(o.kod, true) : void okut(o.kod))}
                onHata={(h) => (h.kaynak !== "kamera" && h.kod.trim() ? void okut(h.kod) : undefined)}
                tekrarSustur={false}
                odakAni={odakAni}
                // Taşınırken, liste gelirken ve bölüm sayımında açık kalır: odaktaki kutuya yazan okuyucunun okutması da hata sesi verir
                disabled={liste ? (!!sayim && !sayim.bolumler) || !liste.dagilim : !yukleniyor}
                kamera={okuyucu}
                kameraGorunumu={{ kip: "surekli", durumSatiri: m.secilen(secim.size, tasimaToplami([...secim.values()].map((adet) => ({ adet })))) }}
              />
            </OkunamayanKod.Provider>
            <div role="group" aria-label={m.okutma.baslik} className="mt-1 flex flex-wrap items-center gap-2" data-okutma-kipi={kip}>
              <span className="w-full text-[13px] text-ink-soft sm:w-auto sm:text-sm">{m.okutma.baslik}</span>
              {(["hepsi", "bir"] as const).map((k) => (
                <Button key={k} type="button" variant={kip === k ? "dark" : "secondary"} size="lg" aria-pressed={kip === k} onClick={() => kipSec(k)} data-kip-sec={k}>
                  {m.okutma[k]}
                </Button>
              ))}
            </div>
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
            {kategoriler.length || notlar.length || sayimlar.length ? (
              <Button type="button" variant="secondary" size="lg" aria-expanded={suzAcik} onClick={() => setSuzAcik((x) => !x)} data-suz="">
                <SlidersHorizontal size={16} aria-hidden="true" />
                {suzAcik ? m.suz.kapat : m.suz.ac}
              </Button>
            ) : null}
          </div>
          {suzAcik ? (
            <div className="flex flex-wrap gap-3 rounded-card bg-surface p-4 ring-1 ring-line" data-suzgecler="">
              {kategoriler.length ? (
                <SuzgecSecimi
                  etiket={m.kategori}
                  bos={m.butunKategoriler}
                  deger={etkinKategori}
                  secenekler={kategoriler.map((k) => ({ deger: k, ad: k }))}
                  onSec={(v) => {
                    setKategori(v);
                    setSinir(SATIR_ADIMI);
                  }}
                  data-tasima-kategori=""
                />
              ) : null}
              {notlar.length ? (
                <SuzgecSecimi
                  etiket={m.suz.not}
                  bos={m.suz.sec}
                  deger={yer && "not" in yer.s && notlar.some((n) => n.yer === (yer.s as { not: string }).not) ? yer.s.not : ""}
                  secenekler={notlar.map((n) => ({ deger: n.yer, ad: m.suz.notAdi(n.ad, n.urun) }))}
                  onSec={(v) => yerSuz(v ? { s: { not: v }, ad: notlar.find((n) => n.yer === v)!.ad } : null)}
                  data-raf-suzgeci=""
                />
              ) : null}
              {sayimlar.length ? (
                <SuzgecSecimi
                  etiket={m.suz.sayim}
                  bos={m.suz.sec}
                  deger={yer && "sayim" in yer.s ? String(yer.s.sayim) : ""}
                  secenekler={sayimlar.map((x) => ({ deger: String(x.id), ad: x.ad }))}
                  onSec={(v) => yerSuz(v ? { s: { sayim: Number(v) }, ad: sayimlar.find((x) => String(x.id) === v)!.ad } : null)}
                  data-sayim-suzgeci=""
                />
              ) : null}
            </div>
          ) : null}
          {etkinKategori || yer ? (
            <div className="flex flex-wrap gap-2" data-etkin-suzgecler="">
              {etkinKategori ? <SuzgecPulu ad={etkinKategori} kaldir={m.suz.kaldir(etkinKategori)} onKaldir={() => setKategori("")} /> : null}
              {yer ? <SuzgecPulu ad={yer.ad} kaldir={m.suz.kaldir(yer.ad)} onKaldir={() => yerSuz(null)} data-yer-pulu="" /> : null}
            </div>
          ) : null}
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
            {sayilanlar > 0 ? (
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={kapali || gonderiliyor || yukleniyor}
                onClick={() => {
                  temizle();
                  elleSec(onerilenler(liste, yer!.s, simdi.current.secim));
                }}
                data-sayilani-sec={sayilanlar}
              >
                {m.suz.sayilaniSec(sayilanlar)}
              </Button>
            ) : null}
            {secim.size ? (
              <Button type="button" variant="ghost" size="lg" disabled={gonderiliyor} onClick={() => secimYaz(new Map())} data-secimi-kaldir="">
                {m.secimiKaldir}
              </Button>
            ) : null}
          </div>
          {liste?.gizli ? (
            <p className="text-sm text-ink-mute" data-gizli-urun="">
              {m.gizli}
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
      {liste && !suzulen.length && araniyor ? (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-mute">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          {m.yukleniyor}
        </p>
      ) : liste && !suzulen.length ? <EmptyState icon={<PackageOpen size={22} aria-hidden="true" />} title={urunler.length ? m.suzgecteYok : m.bosKaynak} /> : null}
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
      {liste && cokYerli.length ? (
        <section className="flex flex-col gap-2" data-cok-yerli-urunler={cokYerli.length}>
          <h2 className="text-base font-semibold text-ink">{m.suz.cok}</h2>
          <p className="text-sm text-ink-mute">{m.suz.cokAciklama}</p>
          <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line">
            {cokYerli.slice(0, sinir).map((x) => (
              <CokYerliUrun
                key={x.id}
                x={x}
                yerAdi={okutulanYer}
                bolumler={secilenDepo.bolumler}
                kapali={kapali || gonderiliyor || yukleniyor || !hazir || !!gecis}
                dil={dil}
                onYerlestir={(l) => ekTasi(x.id, l.map((y) => ({ kaynak: null, hedef: y.bolumId, adet: y.adet })))}
              />
            ))}
          </ul>
          {cokYerli.length > sinir ? (
            <div>
              <Button type="button" variant="secondary" size="lg" onClick={() => setSinir((n) => n + SATIR_ADIMI)}>
                {m.dahaFazla(cokYerli.length - sinir)}
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
      {liste && kalanlar.length ? (
        <section className="flex flex-col gap-2" data-kalan-urunler={kalanlar.length}>
          <h2 className="text-base font-semibold text-ink">{m.suz.kalan}</h2>
          <p className="text-sm text-ink-mute">{m.suz.kalanAciklama}</p>
          <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line">
            {kalanlar.slice(0, sinir).map((x) => (
              <Satir key={x.id} x={x} secili={secim.get(x.id) ?? 0} kapali={kapali || gonderiliyor || yukleniyor} dil={dil} onAdet={(n) => adetYaz(x, n)} />
            ))}
          </ul>
          {kalanlar.length > sinir ? (
            <div>
              <Button type="button" variant="secondary" size="lg" onClick={() => setSinir((n) => n + SATIR_ADIMI)}>
                {m.dahaFazla(kalanlar.length - sinir)}
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
      <GecmisTasimalar key={depo} sube={sube} depo={depo} dil={dil} yerel={yerel} surum={surum} />

      {liste && urunler.length ? (
        <div data-bottom-bar className="sticky bottom-(--mobile-nav-h,0px) z-10 flex items-center justify-between gap-3 rounded-card bg-surface px-4 py-3 shadow-lg ring-1 ring-line" data-tasima-cubugu="">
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
          <Button type="button" size="lg" className="shrink-0" disabled={!hazir || kapali || gonderiliyor || yukleniyor || !secim.size || hedef === undefined} onClick={() => tasi()} data-tasi="">
            {gonderiliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
            {gonderiliyor ? m.tasiniyor : m.tasi}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Nereden ya da Nereye: deponun bölümleri ve Bölümsüz. Bölüm sayımının kapattığı yer seçilemez. Nereye'de seçili kaynak (`haric`), arşivdeki bölüm ve arşivdeki deponun bölümü yok */
function YerSecimi({ id, dil, depo, sayim, deger, haric, disabled, onSec }: { id: "nereden" | "nereye"; dil: SubeDili; depo: TasimaDeposu; sayim: TasimaSayimi | null; deger: Yer; haric?: Yer; disabled: boolean; onSec: (y: Yer) => void }) {
  const dm = depoBolumuMetinleri(dil);
  // Deponun tamamı kapalıysa yerler seçilebilir kalır: listeler okunur, taşınmaz
  const kapali = (y: number | null) => !!sayim?.bolumler && yerSayimda(sayim, y);
  return (
    <label className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
      <span className="text-[13px] font-medium text-ink-soft">{dm.tasima[id]}</span>
      <select value={yerDegeri(deger)} disabled={disabled} onChange={(e) => onSec(yerOku(e.target.value))} className={cn(fieldControl, "h-12")} data-tasima-yeri={id}>
        <option value="">{dm.tasima.secin}</option>
        <option value="yok" disabled={haric === null || kapali(null) || (id === "nereden" && depo.arsiv)}>
          {dm.bolumsuz}
        </option>
        {depo.bolumler
          .filter((b) => id === "nereden" || (!b.arsiv && !depo.arsiv))
          .map((b) => (
            <option key={b.id} value={String(b.id)} disabled={haric === b.id || kapali(b.id)}>
              {kapali(b.id) ? `${bolumPayiAdi(b, dm)} (${dm.tasima.sayimda})` : bolumPayiAdi(b, dm)}
            </option>
          ))}
      </select>
    </label>
  );
}

/** Okutulan ürünün bu depoda durduğu başka yer: adediyle seçili Nereye'ye alınır */
function BurayaAl({ urunAdi: ad, bolum, enCok, ilkAdet, kapali, hedefsiz, dil, onAl }: { urunAdi: string; bolum: string; enCok: number; ilkAdet: number; kapali: boolean; hedefsiz: boolean; dil: SubeDili; onAl: (adet: number) => void }) {
  const m = depoBolumuMetinleri(dil).tasima;
  const [adet, setAdet] = useState(ilkAdet);
  return (
    <div className="flex flex-col gap-1" data-buraya-al={enCok}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={adet || ""}
          placeholder="0"
          disabled={kapali || hedefsiz}
          aria-label={m.buraya.adet(ad, bolum)}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "");
            if (v.length <= ADET_HANESI) setAdet(Math.min(Number(v), enCok));
          }}
          className={cn(fieldControl, "h-11 w-20 text-center tabular")}
          data-buraya-adedi=""
        />
        <Button type="button" variant="secondary" size="lg" className="h-auto min-h-11 min-w-0 py-1.5 text-left whitespace-normal" disabled={kapali || hedefsiz || !adet} onClick={() => onAl(adet)} data-buraya-tasi="">
          <span className="min-w-0 [overflow-wrap:anywhere]">{m.buraya.al(bolum)}</span>
        </Button>
      </div>
      {hedefsiz ? <p className="text-xs text-ink-soft">{m.buraya.hedefSec}</p> : null}
    </div>
  );
}

function SuzgecSecimi({ etiket, bos, deger, secenekler, onSec, ...veri }: { etiket: string; bos: string; deger: string; secenekler: { deger: string; ad: string }[]; onSec: (v: string) => void } & Record<`data-${string}`, string>) {
  return (
    <label className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
      <span className="text-[13px] font-medium text-ink-soft">{etiket}</span>
      <select value={deger} onChange={(e) => onSec(e.target.value)} className={cn(fieldControl, "h-11 min-w-0")} {...veri}>
        <option value="">{bos}</option>
        {secenekler.map((x) => (
          <option key={x.deger} value={x.deger}>
            {x.ad}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Etkin süzgeç: dokununca kalkar */
function SuzgecPulu({ ad, kaldir, onKaldir, ...veri }: { ad: string; kaldir: string; onKaldir: () => void } & Record<`data-${string}`, string>) {
  return (
    <Button type="button" variant="secondary" size="lg" className="h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal" onClick={onKaldir} aria-label={kaldir} data-suzgec-pulu="" {...veri}>
      <X size={16} aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{ad}</span>
    </Button>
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
      <div className="flex shrink-0 items-center gap-2">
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
