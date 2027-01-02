"use client";

import { AlertTriangle, CloudOff, FileSpreadsheet, Loader2, RotateCcw, ScanBarcode, Send, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, startTransition, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";

import { sonucuBildir } from "@/components/barkod/geri-bildirim";
import type { KameraGorunumu, KameraSatiri } from "@/components/barkod/kamera-okutma";
import { OkunamayanKod, OkutmaKutusu } from "@/components/barkod/okutma-kutusu";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { Badge } from "@/components/ui/badge";
import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { KAMERA_YENILE_ANAHTARI, kameraYeriOku } from "@/lib/barkod/kamera-anahtar";
import { barkodMetinleri, okunamadiMetni } from "@/lib/barkod/metin";
import type { IslemSonucu, Okutma, OkutmaHatasi } from "@/lib/barkod/okutma";
import { adetPlani, okutmaTurlari, satiraYerlestir } from "@/lib/barkod/okutma-listesi";
import type { OkutmaYaniti } from "@/lib/barkod/yanit";
import { barkodDuzeltmeMetinleri, yanitsizDuzeltme } from "@/lib/perakende/barkod-duzeltme-metin";
import { yerinKonusu, type DuzeltmeKonusu } from "@/lib/perakende/duzeltme-konusu";
import type { FisTuru } from "@/lib/perakende/mal-kabul";
import { bolumAdiMetinleri } from "@/lib/perakende/bolum-adi-metin";
import { HAZIR_BOLUM, numaraliBolum, siradakiNumaralar, taninanNumaralar, type BolumNumaralari } from "@/lib/perakende/bolum-numarasi";
import { depoBolumuMetinleri, depoBolumuHatasi } from "@/lib/perakende/depo-bolumu-metin";
import { fisMetinleri, kuyrukRedMetni } from "@/lib/perakende/mal-kabul-metin";
import { adAnahtari, adiylaBul } from "@/lib/perakende/ic-depo";
import { bolumSayimiMetni } from "@/lib/perakende/magaza-bolum-sayimi-metin";
import { malKabulDosyaYolu, sayimDosyaYolu } from "@/lib/perakende/magaza-ekranlari";
import { kabukKaydiOf, type EkranBolumleri, type SayimEkraniBelgesi } from "@/lib/perakende/okutma-kabugu";
import { okutmaKabuguMetin } from "@/lib/perakende/okutma-kabugu-metin";
import { sayimDosyaMetinleri } from "@/lib/perakende/sayim-dosya-metin";
import { RAF_NOTU_ARASI_MS, rafDugmeleri, rafDugmesiEkle, rafKutusuAcilisi } from "@/lib/perakende/raf-notu";
import { rafAnahtari } from "@/lib/perakende/raf-yeri";
import { cihazAdiOf } from "@/lib/perakende/sayim-onay";
import { redMetni, sayimMetinleri, type SayimMetinleri } from "@/lib/perakende/sayim-metin";
import {
  baskaSekmeIsledi,
  bekleyenEtkisi,
  geriCekilme,
  hataKarari,
  kuyrugaEkle,
  donusYenilemesi,
  kuyrukAnahtari,
  kuyrukEtiketle,
  kuyrukOku,
  LISTE_YENILEME_MS,
  partiKimlikleri,
  partidenSonraKalan,
  partiyiReddet,
  reddedilenleriTemizle,
  sayimIlerlemesi,
  siradakiParti,
  tekGonderim,
  toplamlarEskiMi,
  yanitiIsle,
  type KuyrukKaydi,
  type KuyrukOgesi,
  type Parti,
} from "@/lib/perakende/sayim-kuyruk";
import { SayimSozlugu, seyreltici, sozlukEskidiMi, sozlukToplamlaraGoreEskiMi, type SozlukYaniti } from "@/lib/perakende/sayim-sozluk";
import { SAYIM_BELGE_UCU, SAYIM_OLAY_UCU, SAYIM_SOZLESME_SURUMU, SAYIM_SOZLUK_UCU, type SayimOlayi, type SayimOlayYaniti, type SayimOzeti } from "@/lib/perakende/sayim-ucu";
import { BOLUM_EN_COK, OLAY_ADET_EN_COK, okutmaBarkodu, type BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import { olayBolumuOf, yeniAdKat, yeniAdlariCoz, yeniAdlariOku, yeniAdliMi, type YeniAd } from "@/lib/perakende/yeni-bolumler";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, denemeOldu, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { bolumSayimiBolumleri, bolumSayimiHicbirindeYok } from "@/server/actions/bolum-sayimi";
import { magazaBarkodDuzeltmesiniGeriAl } from "@/server/actions/magaza-barkod-duzeltme";
import { magazaBolumuEkle, magazaOkutmaBolumuDegistir } from "@/server/actions/magaza-depo-bolumu";
import type { DuzeltmeSatiri } from "@/server/perakende/barkod-duzeltme";

import { AdetFormu } from "./adet-formu";
import { BarkodDuzeltPenceresi } from "./barkod-duzelt-penceresi";
import { BirlikteSayanlar, bolumuSayan, useSayanlar } from "./birlikte-sayanlar";
import { BolumEklePenceresi, BolumSorusu, SayilanBolumlerKarti, YenidenSayilacaklar } from "./bolum-sayimi-okut";
import { BolumListesi, BolumSecici, BolumTasi, kapatan, sonBolumleriOku, sonBolumuYaz, type YeniBolumler } from "./bolum-secici";
import { DuzeltilenBarkodlar } from "./duzeltilen-barkodlar";
import { FisEylemleri } from "./fis-eylemleri";
import { FisTamamla } from "./fis-tamamla";
import { useHataMetni } from "./hata-metni";
import { SayimBitir, Uyari } from "./sayim-bitir";
import { cihazKimligi, depoAc, type Depo } from "./sayim-depo";
import { SayimEylemleri } from "./sayim-eylemleri";
import { sayimIstegi as istek } from "./sayim-gonder";
import { TelefondakiKuyruklar } from "./telefondaki-kuyruklar";
import { UrunEkleBaglantisi } from "./urun-ekle-baglantisi";
import { useOkutmaKabugu } from "./use-okutma-kabugu";

/*
 * Mağazanın sayım ekranı (KP-48a; docs/MAGAZA-STOK.md › Telefonun sayım ekranları), telefon önce. Okutma (Zebra DataWedge
 * okutma kutusu ve klavye gibi okuyucu, KP-47a) sözlükten hemen satıra çizilir, önce telefonun deposuna (IndexedDB) yazılır,
 * sonra sabit sözleşmeli uca gönderilir (src/lib/perakende/sayim-kuyruk.ts). Her okutma bir olaydır: aynı ürün art arda
 * okutulunca adet artar. Elle adet "geri al + yeni olay" (tek gönderim), son okutma geri alınabilir. Kör sayım: ekran yalnız
 * sayılanı bilir. Metinler şubenin dilinde.
 *
 * Mal kabul ve stok çıkışı (KP-49) aynı ekranla okutulur (`tur`): bölüm etiketi yok; Bitir yerine Tamamla (mal kabulde
 * sayan, çıkışta yalnız yetkili), yetkiliye İptal. Bilinmeyen barkod ve arşivdeki ürün ayrı işaretlenir ve Tamamla'yı neden
 * durdurduğu yazılır (sunucu da aynı kuralla durdurur).
 *
 * Telefonla okutma (docs/BARKOD.md › Kamerayla okutma): kamera penceresi sürekli okutur, altında bu telefonun son
 * okutmalarını satır satır gösterir (art arda aynı ürün bir satır; src/lib/barkod/okutma-listesi.ts). Liste ve adetler bu
 * ekranın durumu; pencere yalnız çizer. Adedin artısı, eksisi ve tuş takımı düz okutma olaylarıdır (artı adetli yeni olay,
 * geri alınanın tam eksisi), tek kuyruk yazımında ve bugünkü sözleşmeyle gider. Ekran okutmaya yanıtını döndürür:
 * katalogda olmayan barkod ve fişte arşivdeki ürün yazılır ama pencerede uyarı sesiyle ve ne yapılacağıyla görünür.
 *
 * Depo bölümleri (`bolumler`; docs/MAGAZA-STOK.md › Depo bölümleri): okutmaların anlattığı deponun bölümü varsa serbest metnin
 * yerine bölüm seçici (sayfada ve kamera penceresinde), her yeni olayda `bolumId` (Bölümsüz seçildiyse null). Satırlar bölümün
 * kimliğiyle gruplanır, bugünkü adını yazar. "Bölümü değiştir" tek okutmayı, "Başka bölüme al" belgede bir bölümde okutulanların
 * hepsini (bütün cihazlar) sunucuda değiştirir; önce bu telefonun bekleyenleri gider. Bölümün yanındaki adet bu belgenindir
 *
 * Bölüm sayımı (`belge.bolumSayimi`; docs/MAGAZA-STOK.md › Bölüm sayımı): yalnız sayılan bölümler seçilir, Bölümsüz seçilmez.
 * Birden çok bölümde hiçbiri seçili gelmez ve bu telefonun son okutmasından yarım saat sonra yeniden sorulur; seçilmeden okutulan
 * barkod yazılmaz, hata sesi çalar. "Bitti" ve "Hiçbirinde yok" bağlantı ister
 *
 * Yeni bölüm (docs/MAGAZA-STOK.md › Bölüm adları): her sayımda (Mağaza'da da, yerin hiç bölümü yokken de) sayarken listeden seçilir;
 * adını sistem verir (bolum-numarasi.ts), burada ad yazılmaz ve değiştirilmez. Hemen seçilir; kimliği gelene kadar okutmalar adla
 * gider (yeni-bolumler.ts), bağlantı beklenmez
 *
 * Barkodu düzelt (docs/MAGAZA-STOK.md › Barkodu düzeltme): bilinmeyen barkodun okutmaları (bütün cihazların) sunucuda seçilen ürüne
 * geçer; önce bu telefonun bekleyenleri gider. Pencere açıkken okuyucuyu pencere dinler: okutulan barkod belgeye yazılmaz.
 * Düzeltilmiş okutmanın ürünü koddan değil sunucunun yazdığı üründen bulunur (`Satir.urunId`); okutulan kod satırda durur
 *
 * Bağlantı yokken açılış (`kabuk`; docs/MAGAZA-STOK.md › Bağlantı yokken açılış): sayfa sunucudan gelmedi, belge telefondaki
 * bilgiden kuruldu (kabuk-ekrani.tsx). Sunucu okunana kadar belgenin toplamları bilinmez ve yazmaz; bağlantı gelince okutmalar
 * gider, Bitir ve Tamamla için tam sayfa kişinin düğmesiyle açılır (okuturken sayfa kendiliğinden yenilenmez)
 */

type SatirDurumu = "bekliyor" | "yazildi" | "bilinmeyen" | "reddedildi";

interface Satir {
  id: string;
  barkod: string | null;
  adet: number;
  bolum: string | null;
  /** Yerin bölümü (null: Bölümsüz; yok: söylenmedi, belgenin varsayılanı) */
  bolumId?: number | null;
  /** Bu telefonda numarası gelmemiş adla okutuldu: bölümü `bolum`'daki addır */
  yeniAd?: true;
  geriAlindi: boolean;
  durum: SatirDurumu;
  kod?: string;
  /** Barkodu elle düzeltilmiş okutmanın ürünü (`barkod` ilk okutulan kod) */
  urunId?: number;
}

interface SunucuOkutmasi {
  id: string;
  urunId: number | null;
  barkod: string | null;
  adet: number;
  geriAlinan: string | null;
  geriAlindi: boolean;
  bolum: string | null;
  bolumId?: number | null;
  duzeltildi?: true;
}

interface BelgeYaniti extends Partial<EkranBolumleri> {
  belge: SayimEkraniBelgesi;
  ozet: SayimOzeti;
  urunler: { urunId: number; sayilan: number }[];
  bilinmeyenler: { barkod: string; sayilan: number }[];
  kapsamUrun: number | null;
  son: SunucuOkutmasi[];
  /** Belgenin barkodsuz ürünlerinin adları */
  adlar?: { urunId: number; ad: string }[];
  /** Mal kabulde: dosyadan eklenmiş satırı var */
  dosyadan?: boolean;
  duzeltmeler?: DuzeltmeSatiri[];
}

/** Telefondaki sözlük kopyası (`etag`: koşullu istek) */
type SozlukKopyasi = Partial<Pick<SozlukYaniti, "urunler" | "kodlar" | "kapaliKodlar">> & { etag?: string | null };

const SON_EN_COK = 40;
const LISTE_ILK = 50;
/** Sözlüğün eskidiği için yeniden doğrulanması (sunucu sözlükte olmayan bir ürün söyleyince) en sık bu arayla */
const SOZLUK_DOGRULAMA_MS = 30_000;
const sozlukAnahtari = (sube: string) => `asilpos.sayim.sozluk:${sube}`;
const bolumAnahtari = (belge: number) => `asilpos.sayim.bolum:${belge}`;
const bolumKimligiAnahtari = (belge: number) => `asilpos.sayim.bolum-id:${belge}`;
/** Numarası gelmemiş yeni bölüm adları */
const yeniAdAnahtari = (belge: number) => `asilpos.sayim.yeni-bolum:${belge}`;
/** Yeni ad kaydedilemediyse bu arayla yeniden denenir (okutmalar adı zaten taşır) */
const YENI_AD_ARASI_MS = 15_000;
/** Sayfa hazır olmadan okutulan, okunamayan kod sözlüğü en çok bu kadar bekler */
const SOZLUK_BEKLEME_MS = 3_000;
/** Raf notlu sayımda bu telefonun son okutmasının anı ve mağazada en son kullandığı raflar (raf-notu.ts) */
const sonOkutmaAnahtari = (belge: number) => `asilpos.sayim.son-okutma:${belge}`;
const sonRaflarAnahtari = (sube: string) => `asilpos.sayim.son-raflar:${sube}`;
/** Okuturken "Bu belgede bölümler" en sık bu arayla sunucudan yenilenir */
const BOLUM_YENILEME_MS = 4_000;
/** Bağlantı yokken açılan sayfada sunucu okunana kadar denemelerin arası */
const KABUK_DENEME_MS = 15_000;

const RAF_ONERISI_YOK: readonly string[] = [];
const DUZELTME_YOK: readonly DuzeltmeSatiri[] = [];
const SAYILAN_YOK: SayilanSatir[] = [];
const YERIN_BOLUMU_YOK: EkranBolumleri = { bolumler: [], bolumsuz: { urun: 0, adet: 0 }, varsayilanBolum: null };

/** Bu telefonda mağazada en son kullanılan raflar, en yenisi önce */
function sonRaflariOku(sube: string): string[] {
  try {
    const l: unknown = JSON.parse(localStorage.getItem(sonRaflarAnahtari(sube)) ?? "[]");
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

declare global {
  interface Window {
    /** Ölçüm (scripts/magaza-sayim-e2e.mjs): okutmanın satıra çizildiği an */
    __sayimCizim?: { kod: string; an: number }[];
  }
}

export function SayimEkrani({
  sube,
  kisiId,
  belge: ilkBelge,
  dil,
  okuyucu,
  yetkili = false,
  kapsamUrun: ilkKapsam,
  tur = "sayim",
  tamamlayabilir = false,
  dosyadan = false,
  urunEkle = false,
  bolumler: ilkBolumler,
  raflar: rafOnerileri = RAF_ONERISI_YOK,
  yer,
  dosyaVar: ilkDosyaVar = false,
  kabuk = false,
}: {
  sube: string;
  kisiId: number;
  belge: SayimEkraniBelgesi;
  dil: SubeDili;
  okuyucu: boolean;
  /** `stok.onay`: sayılırken İptal de görünür (sunucu da denetler) */
  yetkili?: boolean;
  kapsamUrun?: number | null;
  /** Belgenin türü (KP-49): mal kabul ve stok çıkışı aynı ekranla okutulur */
  tur?: "sayim" | FisTuru;
  /** Fişte Tamamla'yı görür mü (mal kabulde `stok.say`, çıkışta `stok.onay`; sunucu da denetler) */
  tamamlayabilir?: boolean;
  /**
   * "Load counts from a file" bağlantısı (KP-48c): yalnız açılış sayımında ve `stok.onay` sahibinde; sayfa tek bir bayrak
   * verir (kör sayım), bağlantı yalnız sayım sürerken görünür. Sayfa ve eylemleri ayrıca denetler
   */
  dosyadan?: boolean;
  /** `katalog.yonet`: bilinmeyen barkodun satırında "Ürün ekle" (barkodu dolu yeni ürün formu) */
  urunEkle?: boolean;
  /** Yalnız okutmaların anlattığı yerin bölümü varken */
  bolumler?: EkranBolumleri;
  /** Raf notu düğmelerini tamamlayan adlar: bu sayımın ve son sayımların rafları */
  raflar?: readonly string[];
  /** Yeni bölüm açılabilen belgenin (sayım, iç depoya mal kabul) yeri (`depoId` null: Mağaza) ve onun verilmiş, ayrılmış bölüm numaraları */
  yer?: { depoId: number | null; numaralar: BolumNumaralari };
  /** Mal kabulde dosyadan eklenmiş satır var (belge okununca tazelenir) */
  dosyaVar?: boolean;
  /** Bağlantı yokken telefondaki bilgiden açıldı */
  kabuk?: boolean;
}) {
  const fis: FisTuru | null = tur !== "sayim" ? tur : null;
  const m: SayimMetinleri = useMemo(() => (fis ? { ...sayimMetinleri(dil), ...fisMetinleri(dil).tur[fis].okutma } : sayimMetinleri(dil)), [dil, fis]);
  const fm = fisMetinleri(dil);
  const bm = barkodMetinleri(dil);
  const router = useRouter();
  const [belge, setBelge] = useState(ilkBelge);
  const [sozluk, setSozluk] = useState<SayimSozlugu | null>(null);
  const [sozlukDurumu, setSozlukDurumu] = useState<"yukleniyor" | "hazir" | "yok">("yukleniyor");
  const [toplamlar, setToplamlar] = useState<Map<string, number>>(new Map());
  /** Sunucunun sayım özeti (bütün cihazlar): ilerleme bundan ve bu telefonda bekleyenlerden hesaplanır */
  const [ozet, setOzet] = useState<SayimOzeti | null>(null);
  /** Sözlükte olmayan ürünlerin sunucudan gelen adları */
  const [adlar, setAdlar] = useState<ReadonlyMap<number, string>>(() => new Map());
  const [kapsamUrun, setKapsamUrun] = useState<number | null>(ilkKapsam ?? null);
  const [son, setSon] = useState<Satir[]>([]);
  /** Mal kabulde dosyadan eklenmiş satır var: aynı ürünler yeniden okutulmasın */
  const [dosyaVar, setDosyaVar] = useState(ilkDosyaVar);
  const [kuyruk, setKuyruk] = useState<KuyrukKaydi>(() => kuyrukOku(null, kisiId, ilkBelge.id));
  const [gonderim, setGonderim] = useState<{ calisiyor: boolean; hata: string | null; deneme: number; sonraki: number }>({ calisiyor: false, hata: null, deneme: 0, sonraki: 0 });
  const [cevrimici, setCevrimici] = useState(true);
  /** Sunucudan yanıt geliyor (oturum kapanmış olsa da) */
  const [bagli, setBagli] = useState(!kabuk);
  /** Belge sunucudan okunmadı: toplamlar yalnız bu telefonunki */
  const [kismi, setKismi] = useState(kabuk);
  const [bolum, setBolum] = useState("");
  /** Raf notu kutusunun altındaki düğmeler */
  const [raflar, setRaflar] = useState<readonly string[]>([]);
  const [kayitliBolumler, setKayitliBolumler] = useState<EkranBolumleri | null>(ilkBolumler ?? null);
  const [yeniAdlar, setYeniAdlar] = useState<readonly YeniAd[]>([]);
  const yeniAdlarRef = useRef<readonly YeniAd[]>([]);
  /** Yeni ad yazılınca bölümü olmayan yerde de bölümler görünür */
  const bolumluk = useMemo(
    () => (yeniAdlar.length ? { ...(kayitliBolumler ?? YERIN_BOLUMU_YOK), bolumler: [...(kayitliBolumler?.bolumler ?? []), ...yeniAdlar.map((x) => ({ ...x, arsiv: false, urun: 0, adet: 0 }))] } : kayitliBolumler),
    [kayitliBolumler, yeniAdlar],
  );
  /** Seçili bölüm (null: Bölümsüz) */
  const [bolumId, setBolumId] = useState<number | null>(ilkBolumler?.varsayilanBolum ?? null);
  const [sonBolumler, setSonBolumler] = useState<number[]>([]);
  /** Bölümü değişecek okutmalar: tek satır ya da bir bölümde okutulanların hepsi */
  const [tasinan, setTasinan] = useState<{ kaynak: number | null; okutmaId?: string } | null>(null);
  const [tasimaHatasi, setTasimaHatasi] = useState<string | null>(null);
  const [tasiniyor, tasi] = useActionTransition();
  const [uyari, setUyari] = useState<string | null>(null);
  const [duyuru, setDuyuru] = useState("");
  const [duzeltilen, setDuzeltilen] = useState<string | null>(null);
  /** "Barkodu düzelt" penceresinin konusu (kod ya da yanlış okutulan ürün) ve belgenin geri alınabilecek düzeltmeleri */
  const [duzeltmeKonusu, setDuzeltmeKonusu] = useState<DuzeltmeKonusu | null>(null);
  const [duzeltmeler, setDuzeltmeler] = useState<readonly DuzeltmeSatiri[]>(DUZELTME_YOK);
  const [tumListe, setTumListe] = useState(false);
  /** Kamera listesinde eski satıra eklenen okutma → satırın anahtarı (okutma-listesi.ts › satiraYerlestir; yalnız görünüm) */
  const [baglar, setBaglar] = useState<ReadonlyMap<string, string>>(() => new Map());

  const depoRef = useRef<Depo | null>(null);
  /** Saklanan bölüm ve raf geri geldi: sayfa hazır olmadan okutulan (`bekletilen`) ondan sonra yazılır, yanlış yere gitmesin */
  const [acildi, setAcildi] = useState(false);
  const bekletilen = useRef<IslemSonucu[] | null>([]);
  const cihaz = useRef<string>("");
  const anahtar = kuyrukAnahtari(kisiId, ilkBelge.id);
  const [tek] = useState(tekGonderim);
  const sozlukRef = useRef<SayimSozlugu | null>(null);
  const cizilecek = useRef<string | null>(null);
  const bolumRef = useRef("");
  const okutmaAlani = useRef<HTMLElement | null>(null);
  /** Bu sekmenin depoya en son yazdığı ya da depodan okuduğu kuyruk (başka sekmenin boşalttığını anlamak için) */
  const kuyrukRef = useRef<KuyrukKaydi>(kuyruk);
  /** Toplamların eşzamanlı kopyası: art arda gelen yanıtlar birbirinin üstüne işlenir, geçişin çizimini beklemez */
  const toplamlarRef = useRef<Map<string, number>>(new Map());
  const sonYenile = useRef(0);
  useEffect(() => {
    sozlukRef.current = sozluk;
  }, [sozluk]);
  useEffect(() => {
    bolumRef.current = bolum;
  }, [bolum]);

  const dbm = depoBolumuMetinleri(dil);
  const sm = bolumSayimiMetni(dil, yer?.depoId === null).okut;
  const adm = bolumAdiMetinleri(dil);
  const sayim = belge.bolumSayimi ?? null;
  const etkinBolumler = useMemo(
    (): readonly { id: number; ad: string }[] => (sayim ? [...sayim.bolumler.filter((b) => b.durum !== "sayilmadi"), ...yeniAdlar] : (bolumluk?.bolumler ?? []).filter((b) => !b.arsiv)),
    [bolumluk, sayim, yeniAdlar],
  );
  /**
   * Bölüm sayımında yalnız tek bölümle açılmış sayımın bölümü (belgenin varsayılanı) kendiliğinden seçilidir. Çok bölümden biri
   * kaldıysa da sorulur: telefonu tutan kişi başka rafın önünde olabilir
   */
  const tekBolum = sayim && !yeniAdlar.length ? (bolumluk?.varsayilanBolum ?? null) : null;
  const cokBolum = sayim !== null && tekBolum === null;
  const bolumAdiOf = useCallback((id: number | null) => (id === null ? dbm.bolumsuz : (bolumluk?.bolumler.find((b) => b.id === id)?.ad ?? dbm.bolumsuz)), [bolumluk, dbm]);
  /** Artık listede olmayan bölüm (arşivlendi, sayımdan çıktı) seçili kalmaz */
  const secilen = bolumId ?? tekBolum;
  const seciliBolum = secilen !== null && etkinBolumler.some((b) => b.id === secilen) ? secilen : null;
  const bolumSorulur = sayim !== null && seciliBolum === null;
  /** Bu telefonun bu sayımdaki son okutması ya da bölüm seçimi */
  const bolumAni = useRef<number | null>(null);
  const [aradan, setAradan] = useState(false);
  const bolumKullanildi = useCallback(() => {
    bolumAni.current = Date.now();
    try {
      localStorage.setItem(sonOkutmaAnahtari(ilkBelge.id), String(bolumAni.current));
    } catch {
      // depo yok
    }
  }, [ilkBelge.id]);
  const bolumEskidi = useCallback(() => cokBolum && (bolumAni.current === null || Date.now() - bolumAni.current > RAF_NOTU_ARASI_MS), [cokBolum]);
  /** Açık bölüm listesi sayısı (sayfada, kamera penceresinde, Bölüm ekle'de): başka rafa geçiliyor, okutma eski bölüme yazılmasın */
  const acikListe = useRef(0);
  /** Sözlüğü bekleyen okutmaları hemen yazar: kişi bölümden ya da sayfadan ayrılmadan, okutulduğu bölüme */
  const sirayiBosalt = useRef<() => void>(() => {});
  /** Ekran okutma yazmıyor: bölüm sorusu yanıtlanmadı ya da eskidi, liste açık */
  const almaz = useCallback(() => acikListe.current > 0 || bolumSorulur || bolumEskidi(), [bolumSorulur, bolumEskidi]);
  const listeAcildi = useCallback((a: boolean) => {
    if (a) sirayiBosalt.current();
    acikListe.current += a ? 1 : -1;
    setUyari(null);
  }, []);
  /** Seçilen bölümün altındaki kısa bilgi: eklendi, zaten vardı, bağlantı bekleniyor */
  const [bolumNotu, setBolumNotu] = useState<string | null>(null);
  /** Son seçim yeni bir adsa o ad: bilgisi yalnız o hâlâ seçiliyken yazılır */
  const notAdi = useRef<string | null>(null);
  /** Kaçıncı seçim: geç gelen yanıt sonradan yapılan seçimi değiştirmesin */
  const secimSirasi = useRef(0);
  /** Seçili bölüm bırakılır (Bitti dendi, uzun ara geçti, sayımdan çıktı): sayfa yenilenince de kendiliğinden gelmez */
  const secimiBirak = useCallback(
    (uzunAra = false) => {
      sirayiBosalt.current();
      secimSirasi.current++;
      setBolumId(null);
      setBolumNotu(null);
      notAdi.current = null;
      setAradan(uzunAra);
      try {
        localStorage.removeItem(bolumKimligiAnahtari(ilkBelge.id));
      } catch {
        // depo yok
      }
    },
    [ilkBelge.id],
  );
  /** Seçili bölüm başka telefonda sayımdan çıktı: kalan bölüme geçilmez, geri gelirse de kendiliğinden seçilmez */
  const oncekiBolumler = useRef(etkinBolumler);
  useEffect(() => {
    const once = oncekiBolumler.current;
    oncekiBolumler.current = etkinBolumler;
    if (cokBolum && bolumId !== null && once.some((b) => b.id === bolumId) && !etkinBolumler.some((b) => b.id === bolumId)) secimiBirak();
  }, [cokBolum, bolumId, etkinBolumler, secimiBirak]);
  /** Yeni olayın bölümü: bölümü olmayan yerde serbest metin (raf notu) */
  const olayBolumu = useRef<Pick<SayimOlayi, "bolum" | "bolumId" | "sayimaKat"> | null>(null);
  useEffect(() => {
    const katilacak = seciliBolum !== null && seciliBolum < 0 ? yeniAdlar.find((x) => x.id === seciliBolum)?.kayitli : undefined;
    const kimlik = seciliBolum !== null && seciliBolum < 0 ? (katilacak ?? null) : seciliBolum;
    olayBolumu.current = bolumluk ? { bolum: seciliBolum === null ? null : bolumAdiOf(seciliBolum), bolumId: kimlik, ...(katilacak === undefined ? {} : { sayimaKat: true }) } : null;
  }, [bolumluk, yeniAdlar, seciliBolum, bolumAdiOf]);
  /** Okutmanın bölümü: söylenmediyse belgenin varsayılanı, yeni adla ya da sayıma daha katılmamış bölümde okutulduysa ekrandaki kimliği */
  const satirBolumu = useCallback(
    (x: Pick<Satir, "bolumId" | "bolum" | "yeniAd">) => (x.yeniAd ? (adiylaBul(bolumluk?.bolumler ?? [], x.bolum ?? "")?.id ?? null) : x.bolumId === undefined ? (bolumluk?.varsayilanBolum ?? null) : (yeniAdlar.find((y) => y.kayitli !== undefined && y.kayitli === x.bolumId)?.id ?? x.bolumId)),
    [bolumluk, yeniAdlar],
  );
  const bolumAlani = useCallback((x: Satir) => olayBolumuOf(x, bolumluk?.bolumler.find((b) => b.id === satirBolumu(x)) ?? null, bolumluk?.varsayilanBolum ?? null), [bolumluk, satirBolumu]);
  const sayimMi = sayim !== null;
  const bolumSec = useCallback(
    (id: number | null) => {
      sirayiBosalt.current();
      secimSirasi.current++;
      setBolumId(id);
      setBolumNotu(null);
      notAdi.current = null;
      setAradan(false);
      if (sayimMi) {
        bolumKullanildi();
        setUyari(null);
        okutmaAlani.current?.querySelector<HTMLInputElement>("[data-barkod-kutusu]")?.focus({ preventScroll: true });
      }
      if (id !== null && id > 0) setSonBolumler(sonBolumuYaz(sube, id));
      try {
        localStorage.setItem(bolumKimligiAnahtari(ilkBelge.id), id === null ? "yok" : String(id));
      } catch {
        // depo yok
      }
    },
    [sube, ilkBelge.id, sayimMi, bolumKullanildi],
  );

  const yeniAdlariYaz = useCallback(
    (l: readonly YeniAd[]) => {
      yeniAdlarRef.current = l;
      setYeniAdlar(l);
      try {
        if (l.length) localStorage.setItem(yeniAdAnahtari(ilkBelge.id), JSON.stringify(l));
        else localStorage.removeItem(yeniAdAnahtari(ilkBelge.id));
      } catch {
        // depo yok
      }
    },
    [ilkBelge.id],
  );
  /** Sunucunun bekleyen ada verdiği bölüm (ad → bölüm) */
  const adYanitlari = useRef<Map<string, number>>(new Map());
  /** Sunucunun kimliğini verdiği adlar: seçim aynı bölümde kalır */
  const adlariCoz = useCallback(
    (kayitli: readonly { id: number; ad: string }[]) => {
      const { kalan, numaralar } = yeniAdlariCoz(yeniAdlarRef.current, kayitli, adYanitlari.current);
      if (!numaralar.size) return;
      const secilen = yeniAdlarRef.current.find((x) => numaralar.has(x.id) && x.ad === notAdi.current);
      const adlar = new Map(yeniAdlarRef.current.flatMap((x) => (numaralar.has(x.id) ? [[numaralar.get(x.id)!, x.ad] as const] : [])));
      setBolumId((x) => (x === null ? null : (numaralar.get(x) ?? x)));
      yeniAdlariYaz(kalan);
      if (secilen) {
        const ad = kayitli.find((b) => b.id === numaralar.get(secilen.id))!.ad;
        setBolumNotu(adAnahtari(ad) === adAnahtari(secilen.ad) ? adm.eklendi(ad) : adm.zatenVar(ad));
      }
      // Satırlar da numarayı alır: ad sonradan düzeltilirse eski adla olay yazılmaz
      setSon((s) =>
        s.map(({ yeniAd, ...x }) => {
          const id = yeniAd && adiylaBul(Array.from(adlar, ([id, ad]) => ({ id, ad })), x.bolum ?? "")?.id;
          return id ? { ...x, bolumId: id } : { ...x, ...(yeniAd ? { yeniAd } : {}) };
        }),
      );
      try {
        const secili = numaralar.get(Number(localStorage.getItem(bolumKimligiAnahtari(ilkBelge.id))));
        if (secili === undefined) return;
        localStorage.setItem(bolumKimligiAnahtari(ilkBelge.id), String(secili));
        setSonBolumler(sonBolumuYaz(sube, secili));
      } catch {
        // depo yok
      }
    },
    [ilkBelge.id, sube, yeniAdlariYaz, adm],
  );

  /** Raf notu: `sec` düğmeden (yaz ya da sil), odak okutma kutusuna döner ki hemen ardından gelen okutma kutuya düşsün */
  const rafYaz = (metin: string, sec = false) => {
    bolumRef.current = metin;
    setBolum(metin);
    try {
      localStorage.setItem(bolumAnahtari(ilkBelge.id), metin);
      // Yeni yazılan raf, okutmadan yenilenen sayfada eskimiş sayılmaz
      localStorage.setItem(sonOkutmaAnahtari(ilkBelge.id), String(Date.now()));
    } catch {
      // depo yok
    }
    if (sec) okutmaAlani.current?.querySelector<HTMLInputElement>("[data-barkod-kutusu]")?.focus({ preventScroll: true });
  };
  /** Okutma bu notla yazıldı: anı (uzun aradan sonra kutu boş açılır), kutunun metni ve son raflar telefonda durur */
  const rafKullanildi = useCallback(
    (raf: string) => {
      try {
        localStorage.setItem(sonOkutmaAnahtari(ilkBelge.id), String(Date.now()));
        localStorage.setItem(bolumAnahtari(ilkBelge.id), raf);
        if (raf) localStorage.setItem(sonRaflarAnahtari(sube), JSON.stringify(rafDugmeleri([raf, ...sonRaflariOku(sube)])));
      } catch {
        // depo yok
      }
      if (raf) setRaflar((l) => rafDugmesiEkle(l, raf));
    },
    [sube, ilkBelge.id],
  );

  /** Ürün ya da barkod anahtarı (toplamlar ve bekleyen etkisi aynı anahtarla) */
  const anahtarOf = useCallback(
    (barkod: string | null, urunId?: number) => {
      if (urunId !== undefined) return `u${urunId}`;
      const u = sozluk?.bul(barkod);
      return u ? `u${u.id}` : `b${okutmaBarkodu(barkod) ?? barkod ?? ""}`;
    },
    [sozluk],
  );
  /** Satırın ürünü: barkodu düzeltilmişse sunucunun yazdığı, değilse kodunun ürünü */
  const urunuOf = useCallback((x: Pick<Satir, "barkod" | "urunId">) => (x.urunId === undefined ? (sozluk?.bul(x.barkod) ?? null) : sozluk?.urun(x.urunId)) ?? null, [sozluk]);

  // ---------------------------------------------------------------- Sunucudan durum

  /** Sözlük: telefondaki kopya ve ETag ile koşullu istek (değişmediyse 304) */
  const sozlukDogrula = useCallback(
    async (kopya?: SozlukKopyasi) => {
      const depo = depoRef.current ?? (depoRef.current = await depoAc());
      kopya ??= (await depo.oku(sozlukAnahtari(sube))) as SozlukKopyasi | undefined;
      try {
        const r = await istek(`${SAYIM_SOZLUK_UCU}?${new URLSearchParams({ sube })}`, { headers: kopya?.etag ? { "If-None-Match": kopya.etag } : {} });
        if (r.status === 200) {
          const d = (await r.json()) as Pick<SozlukYaniti, "urunler" | "kodlar" | "kapaliKodlar">;
          const etag = r.headers.get("ETag");
          setSozluk(new SayimSozlugu(d.urunler, d.kodlar, d.kapaliKodlar));
          setSozlukDurumu("hazir");
          await depo.yaz(sozlukAnahtari(sube), { etag, urunler: d.urunler, kodlar: d.kodlar, kapaliKodlar: d.kapaliKodlar } satisfies SozlukKopyasi);
        } else if (r.status !== 304 && !kopya?.urunler) setSozlukDurumu("yok");
      } catch {
        if (!kopya?.urunler) setSozlukDurumu("yok");
      }
    },
    [sube],
  );

  /** Sunucu sözlüğün bilmediğini söyledi: sözlük yeniden istenir, en sık SOZLUK_DOGRULAMA_MS arayla (erken gelen istek ertelenir) */
  const [sozlukSirasi] = useState(() => seyreltici(SOZLUK_DOGRULAMA_MS));
  const sozlukEskidi = useCallback(() => sozlukSirasi.iste(() => void sozlukDogrula()), [sozlukSirasi, sozlukDogrula]);
  useEffect(() => sozlukSirasi.birak, [sozlukSirasi]);

  /** `donus`: ekrana dönüldü; bağlanan ürünün adı sözlüğün 30 saniyelik aralığını beklemez (art arda eklenen ürünler) */
  const yenile = useCallback(async (donus = false): Promise<BelgeYaniti | undefined> => {
    sonYenile.current = Date.now();
    try {
      const q = new URLSearchParams({ sube, belge: String(ilkBelge.id), cihaz: cihaz.current });
      const r = await istek(`${SAYIM_BELGE_UCU}?${q}`);
      setBagli(true);
      if (!r.ok) return;
      const d = (await r.json()) as BelgeYaniti;
      startTransition(() => {
        setBelge(d.belge);
        setKismi(false);
        setKapsamUrun(d.kapsamUrun);
        setDosyaVar(d.dosyadan === true);
        setKayitliBolumler(d.bolumler && d.bolumsuz ? { bolumler: d.bolumler, bolumsuz: d.bolumsuz, varsayilanBolum: d.varsayilanBolum ?? null } : null);
        // Bölüm sayımında ad, sayıma katılınca çözülür: yalnız yerde kayıtlı bölümde okutma sayım dışı kalırdı
        adlariCoz(d.belge.bolumSayimi ? d.belge.bolumSayimi.bolumler.filter((b) => b.durum !== "sayilmadi") : (d.bolumler ?? []).filter((b) => !b.arsiv));
        const t = new Map<string, number>();
        for (const x of d.urunler) t.set(`u${x.urunId}`, x.sayilan);
        for (const x of d.bilinmeyenler) t.set(`b${x.barkod}`, x.sayilan);
        toplamlarRef.current = t;
        setToplamlar(t);
        // Ürün sonradan tanıtıldı, bekleyen okutma ona bağlandı: satır ürünün adını göstersin
        if (sozlukToplamlaraGoreEskiMi(sozlukRef.current, d.urunler, d.bilinmeyenler)) {
          if (donus) void sozlukDogrula();
          else sozlukEskidi();
        }
        setOzet(d.ozet);
        setDuzeltmeler(d.duzeltmeler ?? DUZELTME_YOK);
        if (d.adlar) setAdlar(new Map(d.adlar.map((x) => [x.urunId, x.ad])));
        setSon((eski) => {
          const sunucu = d.son
            .filter((x) => !x.geriAlinan)
            .map((x): Satir => ({ id: x.id, barkod: x.barkod, adet: x.adet, bolum: x.bolum, ...(x.bolumId === undefined ? {} : { bolumId: x.bolumId }), geriAlindi: x.geriAlindi, durum: x.urunId == null ? "bilinmeyen" : "yazildi", ...(x.duzeltildi && x.urunId != null ? { urunId: x.urunId } : {}) }));
          const ids = new Set(sunucu.map((x) => x.id));
          // Telefonda bekleyenler ve reddedilenler önde kalır (sunucu henüz bilmiyor)
          const yerel = eski.filter((x) => !ids.has(x.id) && (x.durum === "bekliyor" || x.durum === "reddedildi"));
          return [...yerel, ...sunucu].slice(0, SON_EN_COK);
        });
      });
      return d;
    } catch {
      // çevrimdışı: ekran telefondakiyle sürer
      setBagli(false);
    }
  }, [sube, ilkBelge.id, sozlukDogrula, sozlukEskidi, adlariCoz]);

  /** Bölümlü belgede okutmalar gidince "Bu belgede bölümler" yenilenir (seyrek) */
  const [bolumSirasi] = useState(() => seyreltici(BOLUM_YENILEME_MS));
  useEffect(() => bolumSirasi.birak, [bolumSirasi]);
  const bolumVar = bolumluk !== null;

  // ---------------------------------------------------------------- Kuyruk

  const kuyrukDegistir = useCallback(
    async (fn: (k: KuyrukKaydi) => KuyrukKaydi) => {
      const depo = depoRef.current ?? (depoRef.current = await depoAc());
      // Kayıt belgenin şubesini ve dilini de taşır: başka ekranda gösterilir, arka planda gönderilir (telefondaki-kuyruklar.tsx)
      const yeni = await depo.degistir(anahtar, (ham) => kuyrukEtiketle(fn(kuyrukOku(ham, kisiId, ilkBelge.id)), sube, dil, tur));
      kuyrukRef.current = yeni;
      // Arka plan güncellemesi kesilebilir (geçiş): okuyucunun tuşları ve yeni satırın çizimi beklemez
      startTransition(() => setKuyruk(yeni));
      return yeni;
    },
    [anahtar, kisiId, ilkBelge.id, sube, dil, tur],
  );

  const satirlariIsle = useCallback((sonuclar: Map<string, { durum: SatirDurumu; kod?: string }>, geriAlinanlar: Map<string, string>) => {
    setSon((eski) =>
      eski.map((x) => {
        const r = sonuclar.get(x.id);
        let y = r ? { ...x, durum: r.durum, kod: r.kod } : x;
        // Reddedilen geri almanın hedefi yeniden sayılır
        const ret = [...geriAlinanlar.entries()].find(([, hedef]) => hedef === x.id);
        if (ret && sonuclar.get(ret[0])?.durum === "reddedildi") y = { ...y, geriAlindi: false };
        return y;
      }),
    );
  }, []);

  /** Kuyruğu sırayla gönderir; boşaldıysa true, ağ ya da geçici hata yüzünden kaldıysa false */
  const gonder = useCallback(
    async (zorla: boolean): Promise<boolean> => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setCevrimici(false);
        return false;
      }
      setGonderim((g) => ({ ...g, calisiyor: true, ...(zorla ? { deneme: 0 } : {}) }));
      try {
        for (let tur = 0; tur < 1000; tur++) {
          const depo = depoRef.current ?? (depoRef.current = await depoAc());
          const k = kuyrukOku(await depo.oku(anahtar), kisiId, ilkBelge.id);
          // Aynı kuyruğu başka sekme boşalttıysa bu sekmenin toplamları eskidir: ekran sunucudan yeniden okunur
          if (tur === 0 && baskaSekmeIsledi(kuyrukRef.current, k)) void yenile();
          kuyrukRef.current = k;
          startTransition(() => setKuyruk(k));
          const parti: Parti | null = siradakiParti(k);
          if (!parti) {
            setGonderim({ calisiyor: false, hata: null, deneme: 0, sonraki: 0 });
            return true;
          }
          const geriAlinanlar = new Map<string, string>();
          for (const o of k.bekleyen) {
            if (o.tur === "okutma" && o.olay.geriAlinan) geriAlinanlar.set(o.olay.id, o.olay.geriAlinan);
            if (o.tur === "duzeltme") geriAlinanlar.set(o.duzeltme.geriAlmaId, o.duzeltme.olayId);
          }
          const govde = {
            v: SAYIM_SOZLESME_SURUMU,
            sube,
            belge: ilkBelge.id,
            kisi: kisiId,
            cihaz: cihaz.current,
            cihazAdi: cihazAdiOf(navigator.userAgent),
            kuyrukta: partidenSonraKalan(k, parti),
            gonderim: new Date().toISOString(),
            ...(parti.tur === "okutma" ? { olaylar: parti.olaylar } : { duzeltme: parti.duzeltme }),
          };
          let r: Response;
          try {
            r = await istek(SAYIM_OLAY_UCU, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) });
          } catch {
            setBagli(false);
            setCevrimici(typeof navigator === "undefined" ? true : navigator.onLine);
            setGonderim((g) => ({ calisiyor: false, hata: "ag", deneme: g.deneme + 1, sonraki: Date.now() + geriCekilme(g.deneme + 1, Math.random()) }));
            return false;
          }
          setBagli(true);
          if (r.ok) {
            const y = (await r.json()) as SayimOlayYaniti;
            await kuyrukDegistir((kk) => yanitiIsle(kk, y, Date.now()));
            // Sunucu sözlükte olmayan bir ürün söyledi (sayım sürerken barkod ürüne bağlandı): sözlük koşullu yeniden istenir
            const barkodlar = new Map(
              parti.tur === "okutma" ? parti.olaylar.map((o) => [o.id, o.barkod] as const) : partiKimlikleri(parti).map((id) => [id, k.bekleyen[0]?.tur === "duzeltme" ? k.bekleyen[0].yerel.barkod : null] as const),
            );
            if (sozlukEskidiMi(sozlukRef.current, y.sonuclar, (id) => barkodlar.get(id))) sozlukEskidi();
            const t = new Map(toplamlarRef.current);
            // Partinin barkodları yanıttakiyle değişir: ürüne bağlanan kodun eski bilinmeyen toplamı ürününkiyle iki kez sayılmaz
            for (const barkod of barkodlar.values()) t.delete(`b${okutmaBarkodu(barkod) ?? barkod ?? ""}`);
            for (const x of y.urunler) t.set(`u${x.urunId}`, x.sayilan);
            for (const x of y.bilinmeyenler) t.set(`b${x.barkod}`, x.sayilan);
            toplamlarRef.current = t;
            startTransition(() => {
              setToplamlar(t);
              setOzet(y.ozet);
              setBelge((b) => ({ ...b, durum: y.belge.durum as BelgeDurumu, okutmayaAcik: y.belge.okutmayaAcik }));
              satirlariIsle(
                new Map(y.sonuclar.map((x) => [x.id, { durum: x.durum === "reddedildi" ? "reddedildi" : x.durum === "bilinmeyen" ? "bilinmeyen" : "yazildi", kod: x.kod }])),
                geriAlinanlar,
              );
            });
            // Başka cihaz bu telefonun görmediği ürünü saydıysa sayılanlar listesi sunucudan tamamlanır (ilerleme zaten özetten)
            if (bolumVar) bolumSirasi.iste(() => void yenile());
            if (parti.tur === "duzeltme" || (toplamlarEskiMi(y.ozet, t) && Date.now() - sonYenile.current > LISTE_YENILEME_MS)) void yenile();
            setCevrimici(true);
            setGonderim((g) => ({ ...g, hata: null, deneme: 0, sonraki: 0 }));
            continue;
          }
          const hata = ((await r.json().catch(() => null)) as { hata?: string; metin?: string } | null) ?? {};
          const karar = hataKarari(r.status);
          if (karar === "reddet") {
            const kod = hata.hata ?? `http_${r.status}`;
            await kuyrukDegistir((kk) => partiyiReddet(kk, parti, kod, hata.metin, Date.now()));
            satirlariIsle(new Map(partiKimlikleri(parti).map((id) => [id, { durum: "reddedildi" as const, kod }])), geriAlinanlar);
            continue;
          }
          const kod = r.status === 401 ? "oturum_yok" : r.status >= 500 ? "sunucu" : (hata.hata ?? "sunucu");
          setGonderim((g) => ({ calisiyor: false, hata: kod, deneme: g.deneme + 1, sonraki: Date.now() + geriCekilme(g.deneme + 1, Math.random()) }));
          return false;
        }
        return false;
      } finally {
        setGonderim((g) => ({ ...g, calisiyor: false }));
      }
    },
    [anahtar, kisiId, ilkBelge.id, sube, kuyrukDegistir, satirlariIsle, yenile, sozlukEskidi, bolumVar, bolumSirasi],
  );
  /** Gönderim sürüyorsa yenisi başlamaz, süren beklenir (tekGonderim) */
  const bosalt = useCallback((zorla = false) => tek(() => gonder(zorla)), [tek, gonder]);

  const ekle = useCallback(
    async (oge: KuyrukOgesi) => {
      await kuyrukDegistir((k) => kuyrugaEkle(k, oge));
      void bosalt();
    },
    [kuyrukDegistir, bosalt],
  );

  // ---------------------------------------------------------------- Açılış

  useEffect(() => {
    cihaz.current = cihazKimligi();
    let iptal = false;
    void (async () => {
      // Raf kutusu kuyruktan önce okunur: kuyruk açılmadan gelen okutma da nota yazılır ve saklanan notu boşaltmaz
      try {
        const sonAn = Number(localStorage.getItem(sonOkutmaAnahtari(ilkBelge.id)));
        const acilis = rafKutusuAcilisi({ metin: localStorage.getItem(bolumAnahtari(ilkBelge.id)) ?? "", sonOkutma: sonAn > 0 ? sonAn : null, simdi: Date.now() });
        bolumRef.current = acilis.kutu;
        setBolum(acilis.kutu);
        setRaflar(rafDugmeleri([acilis.eski, ...sonRaflariOku(sube), ...rafOnerileri]));
        const secilen = localStorage.getItem(bolumKimligiAnahtari(ilkBelge.id));
        // Bölüm sayımında saklanan seçim yalnız son okutmanın üzerinden uzun ara geçmediyse geçer
        bolumAni.current = sonAn > 0 ? sonAn : null;
        const eskidi = ilkBelge.bolumSayimi !== undefined && (bolumAni.current === null || Date.now() - bolumAni.current > RAF_NOTU_ARASI_MS);
        const kimlik = secilen !== null && /^-?\d+$/.test(secilen) ? Number(secilen) : null;
        const yeniler = yer ? yeniAdlariOku(localStorage.getItem(yeniAdAnahtari(ilkBelge.id))) : [];
        yeniAdlarRef.current = yeniler;
        setYeniAdlar(yeniler);
        // Bu arada sayımdan çıkmış bölüm de geçmez: geri gelirse kendiliğinden seçilmesin
        const cikti =
          kimlik !== null && kimlik < 0 ? !yeniler.some((x) => x.id === kimlik) : ilkBelge.bolumSayimi !== undefined && !ilkBelge.bolumSayimi.bolumler.some((b) => b.id === kimlik && b.durum !== "sayilmadi");
        if (eskidi && secilen !== null) setAradan(bolumAni.current !== null);
        else if (secilen !== null && !cikti) setBolumId(kimlik);
        setSonBolumler(sonBolumleriOku(sube));
      } catch {
        // depo yok
        setRaflar(rafDugmeleri(rafOnerileri));
      }
      setAcildi(true);
      const depo = (depoRef.current = await depoAc());
      const k = kuyrukOku(await depo.oku(anahtar), kisiId, ilkBelge.id);
      if (iptal) return;
      setCevrimici(navigator.onLine);
      kuyrukRef.current = k;
      setKuyruk(k);
      // Telefonda bekleyen ve reddedilen okutmalar listede (yeniden yükleme, yeni sürüm)
      const saklanan = [
        ...k.bekleyen.filter((o): o is Extract<KuyrukOgesi, { tur: "okutma" }> => o.tur === "okutma" && !o.olay.geriAlinan).map((o) => satirOf(o.olay, "bekliyor")),
        ...k.reddedilen.flatMap((r) => (r.oge.tur === "okutma" && !r.oge.olay.geriAlinan ? [{ ...satirOf(r.oge.olay, "reddedildi"), kod: r.kod }] : [])),
      ].reverse();
      // Kuyruk açılmadan yapılan okutma listenin başında kalır ("Son okutmayı geri al" onu hedefler)
      setSon((s) => [...s.filter((x) => !saklanan.some((y) => y.id === x.id)), ...saklanan].slice(0, SON_EN_COK));
      // Sözlük: telefondaki kopya hemen, sonra ETag ile koşullu istek (değişmediyse 304)
      const kopya = (await depo.oku(sozlukAnahtari(sube))) as SozlukKopyasi | undefined;
      if (kopya?.urunler && !iptal) {
        setSozluk(new SayimSozlugu(kopya.urunler, kopya.kodlar, kopya.kapaliKodlar));
        setSozlukDurumu("hazir");
      }
      if (iptal) return;
      await sozlukDogrula(kopya ?? {});
      await yenile();
      if (!iptal) void bosalt(true);
    })();
    return () => {
      iptal = true;
    };
    // Açılışta bir kez
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ağ gelince, sayfa görünür olunca ve geri çekilme dolunca boşalt
  useEffect(() => {
    const ac = () => {
      setCevrimici(true);
      void bosalt(true);
    };
    const kapa = () => {
      setCevrimici(false);
      setBagli(false);
    };
    let bekle: ReturnType<typeof setTimeout> | undefined;
    const gorunur = () => {
      clearTimeout(bekle);
      if (document.visibilityState !== "visible") return;
      void bosalt(true);
      // Ekrandan ayrılıp ürünü ekleyen kişi dönünce bilinmeyen satır ürünün adıyla görünür: ürününü bekleyen okutma varken
      // hemen, yoksa aralık dolunca okunur (hızlı dönüş okumayı düşürmez, erteler)
      const kalan = donusYenilemesi(Date.now() - sonYenile.current, [...toplamlarRef.current].some(([k, n]) => k.startsWith("b") && n > 0));
      if (kalan === 0) void yenile(true);
      else bekle = setTimeout(() => void yenile(true), kalan);
    };
    window.addEventListener("online", ac);
    window.addEventListener("offline", kapa);
    document.addEventListener("visibilitychange", gorunur);
    return () => {
      clearTimeout(bekle);
      window.removeEventListener("online", ac);
      window.removeEventListener("offline", kapa);
      document.removeEventListener("visibilitychange", gorunur);
    };
  }, [bosalt, yenile]);
  useEffect(() => {
    if (!gonderim.sonraki || gonderim.calisiyor) return;
    const t = setTimeout(() => void bosalt(), Math.max(0, gonderim.sonraki - Date.now()));
    return () => clearTimeout(t);
  }, [gonderim.sonraki, gonderim.calisiyor, bosalt]);

  // Bağlantı yokken açılan sayfa: sunucu okunana kadar denenir (`online` her telefonda gelmez). Önce bekleyenler gider
  useEffect(() => {
    if (!kismi) return;
    const dene = () => void bosalt(true).then(() => yenile());
    const t = setInterval(dene, KABUK_DENEME_MS);
    window.addEventListener("online", dene);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", dene);
    };
  }, [kismi, bosalt, yenile]);
  // Gönderim geçti, sunucu yanıt veriyor: belgenin tamamı hemen okunur
  useEffect(() => {
    if (!kismi || !ozet) return;
    const t = setTimeout(() => void yenile(), 0);
    return () => clearTimeout(t);
  }, [kismi, ozet, yenile]);

  // ---------------------------------------------------------------- Okutma

  // Bitince (bu telefonda Bitir, başka telefonda Bitir ya da yetkilinin iptali) okutma kutusu kapanır ve sayfa durumu gösterir
  // (KP-48b). Telefonda kalan okutma durum ekranında arka planda gönderilir (geç gelen: TelefondakiKuyruklar)
  const acik = belge.okutmayaAcik;
  useEffect(() => {
    if (belge.durum === ilkBelge.durum || belge.durum === "sayiliyor" || belge.durum === "taslak") return;
    // Kabuk sunucunun sayfası değildir, yenilenince yine kendisi gelir
    if (kabuk) location.reload();
    else router.refresh();
  }, [belge.durum, ilkBelge.durum, router, kabuk]);
  const sayanlar = useSayanlar({ sube, belge: ilkBelge.id, durum: belge.durum, acik: acik && tur === "sayim", hareket: son[0]?.id, onKapandi: () => void yenile() });
  const secilirBolumler = useMemo(
    () => (sayanlar.length ? etkinBolumler.map((b) => ({ id: b.id, ad: b.ad, not: bolumuSayan(sayanlar, b.id, dil) })) : etkinBolumler),
    [sayanlar, etkinBolumler, dil],
  );
  useOkutmaKabugu(kabukKaydiOf({ kisi: kisiId, sube, dil, tur, okuyucu, belge, bolumler: kayitliBolumler, yer, dosyaVar }), { acik, kabuk });

  // Yanıt döner (src/lib/barkod/yanit.ts): kamera penceresi onu gösterir (ekranın uyarısı pencerenin arkasında kalır; KP-47b).
  // Ret cümlesi: yazılmadı. Katalogda olmayan barkod ve fişte arşivdeki ürün bugünkü gibi yazılır, pencerede uyarı sesiyle
  // görünür. El terminali ve okuyucu yolu dönüşü kullanmaz
  const okut = useCallback(
    (o: Okutma): OkutmaYaniti | string => {
      if (!acik) {
        setUyari(m.okutmayaKapali);
        return m.okutmayaKapali;
      }
      if (acikListe.current > 0) {
        setUyari(adm.onceSec);
        return adm.onceSec;
      }
      if (almaz()) {
        if (!bolumSorulur) secimiBirak(true);
        setUyari(sm.once);
        return sm.once;
      }
      const sozlukNesnesi = sozlukRef.current;
      const u = sozlukNesnesi?.bul(o.kod) ?? null;
      if (u && !u.adetli) {
        const uyari = m.kesirli(u.ad);
        setUyari(uyari);
        return uyari;
      }
      const olay: SayimOlayi = { id: crypto.randomUUID(), barkod: o.kod, adet: 1, geriAlinan: null, ...(olayBolumu.current ?? { bolum: bolumRef.current.trim().slice(0, BOLUM_EN_COK) || null }), zaman: new Date().toISOString() };
      cizilecek.current = o.kod;
      if (!fis && !olayBolumu.current) rafKullanildi(olay.bolum ?? "");
      if (sayimMi) bolumKullanildi();
      setUyari(null);
      setSon((s) => [satirOf(olay, "bekliyor"), ...s].slice(0, SON_EN_COK));
      setDuyuru(m.sayildi(u?.ad ?? o.kod));
      void ekle({ tur: "okutma", olay, eklendi: Date.now() });
      // Sözlük henüz inmedi: ürün bilinmiyor, barkodla kabul (sözlük gelince satırda ad)
      if (!sozlukNesnesi) return { tur: "kabul", ad: o.kod };
      if (!u) return { tur: "uyari", metin: fis ? bm.kameraBilinmeyenFis(o.kod) : bm.kameraBilinmeyenSayim(o.kod) };
      if (fis && u.arsiv) return { tur: "uyari", metin: bm.kameraArsivFis(u.ad), ad: u.ad };
      return { tur: "kabul", ad: u.ad, ...(u.nitelik ? { ayrinti: u.nitelik } : {}) };
    },
    [acik, ekle, m, bm, fis, rafKullanildi, almaz, bolumSorulur, secimiBirak, bolumKullanildi, sayimMi, sm, adm],
  );

  // Ölçüm: satırın DOM'a girdiği an (çizimden hemen önce)
  useLayoutEffect(() => {
    if (!cizilecek.current) return;
    (window.__sayimCizim ??= []).push({ kod: cizilecek.current, an: performance.now() });
    cizilecek.current = null;
  }, [son]);

  // Klavye gibi okuyucu (USB, Bluetooth, DataWedge tuş olayları): yalnız okuyucusu açık mağazada
  // Okunamayan kod belgeye yazılmaz: kataloğun tanıdığı kod (sağlaması tutmayan barkod, stok kodu) okutma sayılır, öbüründe hata sesi
  // çalar ve nedeni yazılır
  const taniyor = useCallback((kod: string) => sozlukRef.current?.bul(kod) != null, []);
  const okunamadi = useCallback(
    (h: OkutmaHatasi) => {
      const metin = h.kod.trim() ? okunamadiMetni(h.neden, dil) : null;
      setUyari(metin);
      return metin;
    },
    [dil],
  );
  const okunamayan = useMemo(() => ({ taniyor, onHata: okunamadi, almaz, bekletilen }), [taniyor, okunamadi, almaz]);
  // "Barkodu düzelt" açıkken okuyucuyu pencere dinler
  const duzeltmeAcik = duzeltmeKonusu !== null && acik;
  useBarkodOkuyucu({ etkin: okuyucu && acik && !duzeltmeAcik, bekletilen, onOkut: okut, onHata: okunamadi, taniyor, almaz, tekrarSustur: false });

  // Bekletilenler geldikleri sırayla verilir. Okunamayan kod katalogda olabilir: sözlüğü bekler, arkasındakiler de sırasını. Ret
  // nedeni arkasından yazılan okutmayla silinmez
  const bekletileniVer = useEffectEvent((hepsi: boolean) => {
    const sira = bekletilen.current ?? [];
    bekletilen.current = null;
    let ret = null as string | null;
    const bak = (y: OkutmaYaniti | string | null) => void (ret = typeof y === "string" ? y : ret);
    while (sira.length && (hepsi || sira[0].tur !== "okunamadi")) sonucuBildir(sira.shift()!, { onOkut: (o) => bak(okut(o)), onHata: (h) => bak(okunamadi(h)), taniyor, almaz });
    if (ret) setUyari(ret);
    if (sira.length) bekletilen.current = sira;
  });
  const sozlukBelli = sozlukDurumu !== "yukleniyor";
  useEffect(() => {
    if (!acildi) return;
    queueMicrotask(() => bekletileniVer(sozlukBelli));
    const t = setTimeout(() => bekletileniVer(true), SOZLUK_BEKLEME_MS);
    return () => clearTimeout(t);
  }, [acildi, sozlukBelli]);
  useEffect(() => {
    if (!acildi) return;
    sirayiBosalt.current = () => bekletileniVer(true);
    return () => sirayiBosalt.current();
  }, [acildi]);

  // Uzun aradan sonra ekrana dönüldü: bölüm okutmadan önce sorulur
  useEffect(() => {
    if (!cokBolum || bolumSorulur) return;
    const bak = () => {
      if (document.visibilityState === "visible" && bolumEskidi()) secimiBirak(true);
    };
    document.addEventListener("visibilitychange", bak);
    return () => document.removeEventListener("visibilitychange", bak);
  }, [cokBolum, bolumSorulur, bolumEskidi, secimiBirak]);

  const geriAl = (x: Satir) => {
    if (x.geriAlindi || x.durum === "reddedildi") return;
    const olay: SayimOlayi = { id: crypto.randomUUID(), barkod: x.barkod, adet: -x.adet, geriAlinan: x.id, ...bolumAlani(x), zaman: new Date().toISOString() };
    setSon((s) => s.map((y) => (y.id === x.id ? { ...y, geriAlindi: true } : y)));
    void ekle({ tur: "okutma", olay, eklendi: Date.now(), ...urunAlani(x) });
  };

  const duzelt = (x: Satir, yeniAdet: number) => {
    const oge = duzeltmeOgesi(x, yeniAdet);
    const yeniOlayId = oge.duzeltme.yeniOlayId;
    setSon((s) =>
      s.flatMap((y) => (y.id === x.id ? [...(yeniOlayId ? [{ ...y, id: yeniOlayId, adet: yeniAdet, durum: "bekliyor" as const, geriAlindi: false }] : []), { ...y, geriAlindi: true }] : [y])),
    );
    setDuzeltilen(null);
    void ekle(oge);
  };

  /** Bu telefonda bekleyen okutma kalmayana kadar gönderir (süren gönderim beklenir); kalırsa false */
  const hepsiniGonder = async (): Promise<boolean> => {
    if (await bosalt(true)) return true;
    const depo = depoRef.current ?? (depoRef.current = await depoAc());
    return !kuyrukOku(await depo.oku(anahtar), kisiId, ilkBelge.id).bekleyen.length;
  };

  const tasimaAc = (t: NonNullable<typeof tasinan>) => {
    setTasimaHatasi(null);
    setTasinan(t);
    // Onay cümlesinin ürün sayısı güncel olsun: bekleyenler gider, belgedeki bölümler yeniden okunur
    if (!t.okutmaId) void hepsiniGonder().then(() => yenile(), () => undefined);
  };
  /** Tek okutmanın bölümü satırın şimdiki hâlinden: az önce değişen bölüm, liste yenilenince pencerede de güncellenir */
  const tasinanSatir = tasinan?.okutmaId ? son.find((x) => x.id === tasinan.okutmaId) : undefined;
  /** Taşınacak ürün: seyrek yenilenen listenin bugünkü sayısı */
  const tasinanUrun = tasinan ? ((tasinan.kaynak === null ? bolumluk?.bolumsuz : bolumluk?.bolumler.find((b) => b.id === tasinan.kaynak))?.urun ?? 0) : 0;
  /** Okutmaların bölümü sunucuda değişir (`magazaOkutmaBolumuDegistir`): önce bekleyenler gider */
  const bolumuDegistir = (hedef: number | null) => {
    if (!tasinan) return;
    setTasimaHatasi(yeniDeneme);
    tasi(async () => {
      if (!(await hepsiniGonder().catch(() => false))) {
        setTasimaHatasi(denemeHatasi(dbm.belge.bekleyen, true));
        return;
      }
      const r = await eylemSonucu(() => magazaOkutmaBolumuDegistir(ilkBelge.id, tasinan.okutmaId ? { okutmaId: tasinan.okutmaId } : { kaynakBolumId: tasinan.kaynak }, hedef), "kayit");
      if (!r.ok) {
        setTasimaHatasi(denemeHatasi(depoBolumuHatasi(dil, r.error)));
        return;
      }
      setTasinan(null);
      setDuyuru(dbm.belge.degisti(r.data.okutma));
      await yenile();
    });
  };

  // ---------------------------------------------------------------- Barkod düzeltme

  const redCumlesi = useHataMetni();
  const dm = barkodDuzeltmeMetinleri(dil);
  /** `is`: hangi düzeltmenin geri alması */
  const [duzeltmeHatasi, setDuzeltmeHatasi] = useState<{ metin: string; is: string } | null>(null);
  const [duzeltmeNotu, setDuzeltmeNotu] = useState<string | null>(null);
  const [geriAliniyor, duzeltmeyiAl] = useActionTransition();
  /** Yanıtı gelmeyen geri alma aynı kimlikle yinelenir (düzeltme → istek) */
  const geriAlmaKimlikleri = useRef(new Map<string, string>());
  /** Sonucu belirsiz satır, düzeltmesi listede durdukça: kalktıysa geri alınmıştır, yeniden denenecek bir şey yok */
  const gorunenDuzeltmeHatasi = duzeltmeHatasi && yeniDeneme(duzeltmeHatasi) && !duzeltmeler.some((x) => x.id === duzeltmeHatasi.is) ? null : duzeltmeHatasi;
  const duzeltmeAc = useCallback((konu: DuzeltmeKonusu) => {
    setDuzeltmeHatasi(null);
    setDuzeltmeNotu(null);
    setDuzeltmeKonusu(konu);
  }, []);
  // Pencerenin kamerası sayfayı yeniden yükledi (kamera-anahtar.ts): pencere aynı konuyla geri gelir, kamerasını kendisi açar
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const yer = kameraYeriOku(sessionStorage.getItem(KAMERA_YENILE_ANAHTARI), location.pathname);
        const konu = yer === null ? null : yerinKonusu(yer);
        if (!konu) return;
        if (acik) duzeltmeAc(konu);
        else sessionStorage.removeItem(KAMERA_YENILE_ANAHTARI);
      } catch {
        // depo kapalı: pencere düğmesiyle yeniden açılır
      }
    }, 0);
    return () => clearTimeout(t);
  }, [acik, duzeltmeAc]);
  /** Pencere kapandı: sonucu bilinmeyen düzeltme de yazılmış olabilir, ekran sunucudan okunur */
  const duzeltmeKapandi = (not: string | null = null) => {
    setDuzeltmeKonusu(null);
    setDuzeltmeNotu(not);
    void yenile();
  };
  const duzeltmeyiGeriAl = (d: DuzeltmeSatiri) => {
    setDuzeltmeHatasi(yeniDeneme);
    setDuzeltmeNotu(null);
    duzeltmeyiAl(async () => {
      if (!(await hepsiniGonder().catch(() => false))) {
        setDuzeltmeHatasi(denemeHatasi({ metin: dm.bekleyen, is: d.id }, true));
        return;
      }
      const id = geriAlmaKimlikleri.current.get(d.id) ?? crypto.randomUUID();
      geriAlmaKimlikleri.current.set(d.id, id);
      const r = await eylemSonucu(() => magazaBarkodDuzeltmesiniGeriAl(ilkBelge.id, { duzeltmeId: d.id, id }), "kayit");
      const kesin = "kesin" in r && r.kesin === true;
      const taze = await yenile();
      // Yanıt kayboldu ama düzeltme listeden kalktı: geri alınmış, yeniden denenecek bir şey yok
      const yazilmis = !kesin && taze !== undefined && !taze.duzeltmeler?.some((x) => x.id === d.id);
      if (r.ok || yazilmis) setDuzeltmeHatasi(denemeOldu(d.id));
      if (r.ok && r.data.kaynak !== undefined) setDuzeltmeNotu(dm.liste.urunGeriAlindi(r.data.kaynak, r.data.adet));
      else if (yazilmis && d.kaynak !== undefined) setDuzeltmeNotu(dm.liste.urunGeriAlindi(d.kaynak, d.adet));
      else if (r.ok) setDuzeltmeNotu(r.data.eslesen ? dm.liste.eslesti(r.data.kod, r.data.adet) : dm.liste.geriAlindi(r.data.kod, r.data.adet));
      else if (yazilmis) setDuzeltmeNotu((taze.bilinmeyenler.some((x) => x.barkod === d.kod) ? dm.liste.geriAlindi : dm.liste.eslesti)(d.kod, d.adet));
      else setDuzeltmeHatasi(denemeHatasi({ metin: yanitsizDuzeltme(r.error, dil) ?? redCumlesi(r.error, dil), is: d.id }));
      if (r.ok || kesin || yazilmis) geriAlmaKimlikleri.current.delete(d.id);
    });
  };

  // ---------------------------------------------------------------- Bölüm sayımı

  const [bolumEkleAcik, setBolumEkleAcik] = useState(false);
  /** `is`: hangi yazımın hatası; satır hepsine ortak */
  const [sayimHatasi, setSayimHatasi] = useState<{ metin: string; is: string } | null>(null);
  const [sayimYaziliyor, sayimYaz] = useActionTransition();
  /** Sayıma eklenebilir: deponun sayımda olmayan bölümleri ve "sayılmadı" denenler */
  const eklenebilir = useMemo(
    () => (sayim ? [...sayim.eklenebilir, ...sayim.bolumler.filter((b) => b.durum === "sayilmadi")].map(({ id, ad }) => ({ id, ad })).sort((a, b) => a.ad.localeCompare(b.ad, dil, { numeric: true })) : []),
    [sayim, dil],
  );
  /** Bölüm yazımları sırayla gider: "Bitti" yoldayken yeniden seçilen bölüm sonunda "sayılıyor" kalır */
  const sayimYazimi = useRef<Promise<unknown>>(Promise.resolve());
  /** Bu telefonun "Bitti" dediği, yanıtı daha ekrana gelmemiş bölümler */
  const bitenler = useRef<Set<number>>(new Set());
  const sayimEylemi = (is: string, yaz: () => Promise<{ ok: true } | { ok: false; error: string; gitmedi?: true }>, sonra?: () => void) => {
    setSayimHatasi(yeniDeneme);
    const sira = sayimYazimi.current.then(() => eylemSonucu(yaz, "kayit"));
    sayimYazimi.current = sira;
    sayimYaz(async () => {
      const r = await sira;
      if (!r.ok) {
        setSayimHatasi(denemeHatasi({ metin: depoBolumuHatasi(dil, r.error), is }, "gitmedi" in r || undefined));
        return;
      }
      setSayimHatasi(denemeOldu(is));
      await yenile();
      sonra?.();
    });
  };
  // ---------------------------------------------------------------- Yeni bölüm

  const yerId = yer?.depoId;
  /** Bekleyen adlar sunucuya gider; numarası `yenile` ile gelir. Ret kesinse ad bırakılır, sonuç bilinmiyorsa okutmalar taşır */
  const adGidiyor = useRef(false);
  const adlariGonder = useCallback(async () => {
    if (yerId === undefined || adGidiyor.current || !yeniAdlarRef.current.length || !navigator.onLine) return;
    adGidiyor.current = true;
    try {
      let yazildi = false;
      for (const { id, ad, kayitli } of yeniAdlarRef.current) {
        const yaz = async () => (kayitli === undefined ? magazaBolumuEkle(sube, yerId, ad, ilkBelge.id) : bolumSayimiBolumleri(ilkBelge.id, { ekle: [kayitli] }));
        const sira = sayimYazimi.current.then(yaz).catch(() => null);
        sayimYazimi.current = sira;
        const r = await sira;
        if (r?.ok) {
          if (r.data) adYanitlari.current.set(ad, r.data.id);
          yazildi = true;
        } else if (r?.kesin) {
          yeniAdlariYaz(yeniAdlarRef.current.filter((x) => x.id !== id));
          setBolumId((x) => (x === id ? null : x));
          setBolumNotu(null);
          setSayimHatasi({ metin: depoBolumuHatasi(dil, r.error), is: "ad" });
        } else if (notAdi.current === ad) setBolumNotu(adm.sonraGider(ad));
      }
      if (yazildi) await yenile();
    } finally {
      adGidiyor.current = false;
    }
  }, [yerId, sube, ilkBelge.id, dil, adm, yenile, yeniAdlariYaz]);
  useEffect(() => {
    if (!yeniAdlar.length || !acik) return;
    const dene = () => void adlariGonder();
    const t = setInterval(dene, YENI_AD_ARASI_MS);
    window.addEventListener("online", dene);
    const ilk = setTimeout(dene, 0);
    return () => {
      clearInterval(t);
      clearTimeout(ilk);
      window.removeEventListener("online", dene);
    };
  }, [yeniAdlar, acik, adlariGonder]);
  /** Bölüm (yeni ad ya da yerin sayımda olmayan kayıtlı bölümü) hemen seçilir; ardından gelen okutma ona yazılır */
  const adlaSec = useCallback(
    (ad: string, kayitli?: number) => {
      const { liste, id } = yeniAdKat(yeniAdlarRef.current, ad, kayitli);
      yeniAdlariYaz(liste);
      bolumSec(id);
      setSayimHatasi(yeniDeneme);
      setBolumNotu(navigator.onLine ? null : adm.sonraGider(ad));
      notAdi.current = ad;
    },
    [adm, bolumSec, yeniAdlariYaz],
  );
  /** Yeni bölüm: bölümü olmayan yerde ilk üçü hazır, varsa sıradaki numara; adı sistem verir */
  const oneriler = useMemo((): Omit<YeniBolumler, "onSec"> | undefined => {
    if (!yer) return undefined;
    // Başka telefonun eklediği bölümler sayfanın numaralarından sonra gelir
    const dolu = [...yer.numaralar.dolu, ...taninanNumaralar([...(sayim?.bolumler ?? []), ...(sayim?.eklenebilir ?? []), ...(bolumluk?.bolumler ?? [])])];
    const { ayrilan } = yer.numaralar;
    return {
      adlar: siradakiNumaralar(etkinBolumler.length || eklenebilir.length ? 1 : HAZIR_BOLUM, dolu, ayrilan).map((n) => numaraliBolum(dil, n)),
      ...(ayrilan.length ? { not: adm.ayrilan(...ayrilan) } : {}),
    };
  }, [yer, sayim, bolumluk, etkinBolumler, eklenebilir, dil, adm]);
  const yeniBolumler = useMemo((): YeniBolumler | undefined => oneriler && { ...oneriler, onSec: (ad) => adlaSec(ad) }, [oneriler, adlaSec]);
  /** Eklenen bölüm seçilir; yanıt gelene kadar başka bölüm seçildiyse o kalır */
  const sayimaEkle = (id: number) => {
    const secim = secimSirasi.current;
    sayimEylemi(
      `ekle-${id}`,
      () => bolumSayimiBolumleri(ilkBelge.id, { ekle: [id] }),
      () => {
        setBolumEkleAcik(false);
        if (secimSirasi.current === secim) bolumSec(id);
      },
    );
  };
  /** Seçim yanıtı beklemez. Biten bölüm yeniden seçildi: herkes sayıldığını görsün (yazılamazsa okutma yine yazılır) */
  const sayilacakBolumuSec = (id: number | null) => {
    bolumSec(id);
    if (id === null || !(bitenler.current.has(id) || sayim?.bolumler.some((b) => b.id === id && b.durum === "bitti"))) return;
    bitenler.current.delete(id);
    sayimEylemi(`durum-${id}`, () => bolumSayimiBolumleri(ilkBelge.id, { durumlar: [{ id, durum: "sayiliyor" }] }));
  };
  /** Listeden seçim: sayımda olmayan kayıtlı bölüm kimliğiyle sayıma katılır */
  const listedenSec = (id: number | null) => {
    const b = id === null ? undefined : eklenebilir.find((x) => x.id === id);
    if (b && !etkinBolumler.some((x) => x.id === id)) adlaSec(b.ad, b.id);
    else if (sayimMi) sayilacakBolumuSec(id);
    else bolumSec(id);
  };
  /** Biten bölüm hemen bırakılır, sıradaki sorulur. Telefonda bekleyen okutması kalmasın: önce kuyruk gider */
  const bolumDurumu = (id: number, durum: "bitti" | "sayiliyor") => {
    if (durum === "sayiliyor") return sayilacakBolumuSec(id);
    if (id === seciliBolum && cokBolum) secimiBirak();
    bitenler.current.add(id);
    sayimEylemi(`durum-${id}`, async () => {
      if (!(await hepsiniGonder().catch(() => false))) return { ok: false, error: dbm.belge.bekleyen, gitmedi: true };
      return bolumSayimiBolumleri(ilkBelge.id, { durumlar: [{ id, durum }] });
    });
  };
  /** Sayımda olmayan bölümde okutulanlar (eski sayfadan, kasadan) */
  const disBolumler = sayim ? (bolumluk?.bolumler ?? []).filter((b) => b.adet > 0 && !etkinBolumler.some((x) => x.id === b.id) && !yeniAdlar.some((x) => x.kayitli === b.id)) : [];

  // ---------------------------------------------------------------- Görünüm

  const etki = useMemo(() => bekleyenEtkisi(kuyruk.bekleyen, anahtarOf), [kuyruk.bekleyen, anahtarOf]);
  const birlesik = useMemo(() => {
    const t = new Map(toplamlar);
    for (const [k, n] of etki) t.set(k, (t.get(k) ?? 0) + n);
    return t;
  }, [toplamlar, etki]);
  /** Barkodun toplamı; sözlük ürünü tanıyor ama sunucuda okutma hâlâ ürününü bekliyorsa bekleyeninki */
  const toplamOf = useCallback(
    (barkod: string | null, urunId?: number) => Math.max(0, birlesik.get(anahtarOf(barkod, urunId)) ?? birlesik.get(`b${okutmaBarkodu(barkod) ?? barkod ?? ""}`) ?? 0),
    [birlesik, anahtarOf],
  );
  // İlerleme sunucunun özetinden (bütün cihazlar) ve bu telefonda bekleyenlerden; özet yoksa telefonun bildiğinden
  const ilerleme = useMemo(() => sayimIlerlemesi(ozet, toplamlar, etki), [ozet, toplamlar, etki]);
  const sayilanlar = useMemo(
    () =>
      [...birlesik]
        .filter(([, n]) => n > 0)
        .map(([k, n]) => {
          const u = k.startsWith("u") ? (sozluk?.urun(Number(k.slice(1))) ?? null) : null;
          return { k, n, ad: u?.ad ?? (k.startsWith("u") ? (adlar.get(Number(k.slice(1))) ?? m.urunAdsiz(Number(k.slice(1)))) : k.slice(1)), nitelik: u?.nitelik ?? "", bilinmeyen: k.startsWith("b"), arsiv: !!u?.arsiv };
        })
        .sort((a, b) => a.ad.localeCompare(b.ad, dil)),
    [birlesik, sozluk, dil, adlar, m],
  );

  // Fişte Tamamla'yı durduranlar (KP-49): bilinmeyen barkodlu okutma ve arşivdeki ürün (sunucunun kuralı: tamamlamaEngelleri)
  const engel = useMemo(() => {
    let bilinmeyen = 0;
    const arsiv: string[] = [];
    for (const x of sayilanlar) {
      if (x.bilinmeyen) bilinmeyen++;
      else if (x.arsiv) arsiv.push(x.ad);
    }
    return { bilinmeyen, arsiv };
  }, [sayilanlar]);

  const tumunuGoster = useCallback(() => setTumListe(true), []);
  const bekleyenSayi = kuyruk.bekleyen.length;
  const hataMetni = gonderim.hata ? redMetni(gonderim.hata, dil) : null;
  const sonGeriAlinabilir = son.find((x) => !x.geriAlindi && x.durum !== "reddedildi");

  // ---------------------------------------------------------------- Kamera penceresinin listesi (telefonla okutma)

  /** Satırın bölüm yazısı: deponun bölümünün bugünkü adı (Bölümsüz de: seçmeyi unutan görür), yoksa serbest metin */
  const bolumYazisi = useCallback(
    (x: Satir) => {
      if (!bolumluk) return x.bolum;
      const id = satirBolumu(x);
      // Bölümler açılmadan yazılmış raf notu okunur kalır
      return id === null && x.bolum ? x.bolum : bolumAdiOf(id);
    },
    [bolumluk, satirBolumu, bolumAdiOf],
  );

  /** Satırlar: art arda aynı ürünün (aynı bölümde) okutmaları; eski satıra kameradan eklenen okutma o satırda */
  const turlar = useMemo(
    () =>
      okutmaTurlari(
        satiraYerlestir(son, baglar).map((x) => ({
          id: x.id,
          anahtar: `${anahtarOf(x.barkod, x.urunId)}\u0000${bolumluk ? (satirBolumu(x) ?? "") : (x.bolum ?? "")}`,
          adet: x.adet,
          geriAlindi: x.geriAlindi,
          reddedildi: x.durum === "reddedildi",
        })),
      ),
    [son, baglar, anahtarOf, bolumluk, satirBolumu],
  );

  const km = useMemo(() => okutmaKabuguMetin(dil), [dil]);
  /** Gönderimin yanıtı belgenin bütününü söyler, bu telefonunki artık bilinmez: belge okunana kadar satırlarda toplam yazmaz */
  const toplamYazisi = useMemo(() => (!kismi ? m.toplam : ozet ? () => "" : km.buTelefonda), [kismi, ozet, km, m]);
  const kameraSatirlari = useMemo((): KameraSatiri[] => {
    const satirlar = new Map(son.map((x) => [x.id, x]));
    return turlar.flatMap((t) => {
      // Satırın barkodu ve bölümü en yeni yazılan üyesinden (reddedilen okutma satır açmaz, yazılan üye hep var)
      const x = satirlar.get((t.olaylar.find((o) => !o.reddedildi) ?? t.olaylar[0]).id);
      if (!x) return [];
      const u = urunuOf(x);
      const bekliyor = t.olaylar.some((o) => !o.geriAlindi && !o.reddedildi && satirlar.get(o.id)?.durum === "bekliyor");
      // Tek işaret: Tamamla'yı durduran (bilinmeyen, arşivde) bekleyenden önce
      const isaret: Pick<KameraSatiri, "isaret" | "isaretMetni"> =
        !u && x.urunId === undefined && sozlukDurumu === "hazir" ? { isaret: "bilinmeyen" } : fis && u?.arsiv ? { isaret: "arsiv", isaretMetni: fm.arsivde } : bekliyor ? { isaret: "bekliyor", isaretMetni: m.bekliyor } : {};
      const yer = bolumYazisi(x);
      const ayrinti = [u?.nitelik, bolumluk ? null : yer].filter(Boolean).join(" · ");
      return [
        {
          anahtar: t.anahtar,
          ad: u?.ad ?? x.barkod ?? "",
          ...(ayrinti ? { ayrinti } : {}),
          ...(bolumluk && yer ? { yer } : {}),
          adet: t.adet,
          toplam: toplamYazisi(toplamOf(x.barkod, x.urunId)),
          ...isaret,
          // Barkodu düzeltilmiş satıra eklenen adet ürünün kendi barkoduyla yazılır; barkodsuz üründe Son okutmalar'dan düzeltilir
          duzenlenebilir: acik && (x.urunId === undefined || !!u?.barkod),
        },
      ];
    });
  }, [turlar, son, urunuOf, sozlukDurumu, fis, fm, m, toplamOf, toplamYazisi, acik, bolumYazisi, bolumluk]);

  /**
   * Pencerede adet değişti (artı, eksi, tuş takımı, Geri al): satırın planı (okutma-listesi.ts › adetPlani) düz okutma
   * olaylarına çevrilir, tek kuyruk yazımında önce geri almalar, sonra ekleme; ekran bugünkü gibi hemen güncellenir. Eski
   * satıra eklenen olay o satıra bağlanır (listenin başında yeni satır açmaz)
   */
  const adetAyarla = useCallback(
    (anahtar: string, hedef: number) => {
      if (!acik) return;
      const sira = turlar.findIndex((t) => t.anahtar === anahtar);
      const tur = turlar[sira];
      const plan = tur ? adetPlani(tur, hedef, OLAY_ADET_EN_COK) : null;
      if (!tur || !plan || (!plan.geriAl.length && !plan.ekle)) return;
      const satirlar = new Map(son.map((x) => [x.id, x]));
      const enYeni = satirlar.get((tur.olaylar.find((o) => !o.reddedildi) ?? tur.olaylar[0]).id);
      if (!enYeni) return;
      const urun = urunuOf(enYeni);
      // İlk okutulan yanlış kodla eklenen adet yeniden bilinmeyen barkod olurdu
      const barkod = enYeni.urunId === undefined ? enYeni.barkod : (urun?.barkod ?? "");
      if (enYeni.urunId !== undefined && !barkod) return;
      // Geri alma ve ekleme aynı anı taşır: sunucu adet değişikliğini bundan tanır (okutma o arada bölündüyse ikisi birlikte reddedilir)
      const zaman = new Date().toISOString();
      const eklendi = Date.now();
      const ogeler: KuyrukOgesi[] = plan.geriAl.flatMap((id) => {
        const x = satirlar.get(id);
        return x ? [{ tur: "okutma" as const, olay: { id: crypto.randomUUID(), barkod: x.barkod, adet: -x.adet, geriAlinan: x.id, ...bolumAlani(x), zaman }, eklendi, ...urunAlani(x) }] : [];
      });
      const yeni: SayimOlayi | null = plan.ekle > 0 ? { id: crypto.randomUUID(), barkod, adet: plan.ekle, geriAlinan: null, ...bolumAlani(enYeni), zaman } : null;
      if (yeni) ogeler.push({ tur: "okutma", olay: yeni, eklendi });
      const geri = new Set(plan.geriAl);
      if (yeni && sira > 0) setBaglar((b) => new Map(b).set(yeni.id, tur.anahtar));
      setSon((s) => [...(yeni ? [satirOf(yeni, "bekliyor")] : []), ...s.map((y) => (geri.has(y.id) ? { ...y, geriAlindi: true } : y))].slice(0, SON_EN_COK));
      setUyari(null);
      setDuyuru(bm.kameraSonuc(urun?.ad ?? enYeni.barkod ?? "", hedef));
      void (async () => {
        await kuyrukDegistir((k) => ogeler.reduce(kuyrugaEkle, k));
        void bosalt();
      })();
    },
    [acik, turlar, son, urunuOf, bm, kuyrukDegistir, bosalt, bolumAlani],
  );

  const durumSatiri = kismi && !ozet ? km.buTelefonda(ilerleme.adet) : m.durumSatiri(ilerleme.urun, ilerleme.adet);
  const uyariSatiri = [bekleyenSayi ? m.bekleyen(bekleyenSayi) : null, !cevrimici ? m.cevrimdisi : gonderim.hata === "oturum_yok" ? m.oturumKapandi : null].filter(Boolean).join(" · ");
  /** Kamera penceresinin listesi hafızalı görünümde: işlevin son hâlini çağırır */
  const listedenRef = useRef(listedenSec);
  useEffect(() => {
    listedenRef.current = listedenSec;
  });
  const kameraGorunumu = useMemo(
    (): KameraGorunumu => ({
      kip: "surekli",
      satirlar: kameraSatirlari,
      durumSatiri,
      ...(uyariSatiri ? { uyariSatiri } : {}),
      onAdet: adetAyarla,
      adetEnCok: OLAY_ADET_EN_COK,
      ...(bolumVar || oneriler
        ? {
            secim: {
              etiket: dbm.bolum,
              secili: bolumSorulur ? sm.soru : bolumAdiOf(seciliBolum),
              baslik: dbm.secici.sec,
              kapat: dbm.secici.kapat,
              liste: (kapat: () => void) => (
                <BolumListesi
                  dil={dil}
                  bolumler={secilirBolumler}
                  sonlar={sonBolumler}
                  secili={bolumSorulur ? undefined : seciliBolum}
                  koyu
                  bolumsuzYok={sayimMi}
                  uyari={uyari}
                  onAcik={listeAcildi}
                  {...(yeniBolumler ? { yeni: kapatan(yeniBolumler, kapat), eklenebilir } : {})}
                  onSec={(id) => {
                    listedenRef.current(id);
                    kapat();
                  }}
                />
              ),
            },
          }
        : {}),
    }),
    [kameraSatirlari, durumSatiri, uyariSatiri, adetAyarla, bolumVar, dbm, dil, bolumAdiOf, seciliBolum, secilirBolumler, sonBolumler, bolumSorulur, sayimMi, sm, oneriler, yeniBolumler, eklenebilir, uyari, listeAcildi],
  );

  return (
    <div lang={dil} className="flex flex-col gap-4" data-sayim-ekrani="" data-okuyucu={okuyucu && acik ? "" : undefined} data-sozluk={sozlukDurumu}>
      {kabuk ? (
        <section className={cn("flex flex-wrap items-center gap-3 rounded-card px-4 py-3 text-sm text-ink", bagli ? "bg-good-soft" : "bg-warn-soft")} role="status" data-kabuk-notu={bagli ? "geldi" : "yok"}>
          <CloudOff size={18} className={cn("shrink-0", bagli && "hidden")} aria-hidden="true" />
          <span className="min-w-0 flex-1 basis-52">
            <span className="block font-medium">{bagli ? km.geldi : km.cevrimdisi}</span>
            <span className="block">{bagli ? km.geldiAciklama : km.oncekiler}</span>
          </span>
          {bagli ? (
            <Button variant="secondary" size="lg" onClick={() => location.reload()}>
              {km.ac}
            </Button>
          ) : null}
        </section>
      ) : null}
      <TelefondakiKuyruklar kisiId={kisiId} sube={sube} dil={dil} haric={ilkBelge.id} />
      {!belge.okutmayaAcik ? (
        <p role="status" className="flex items-start gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          {m.okutmayaKapali}
        </p>
      ) : null}

      {/* Şimdiki bölüm sayfa kaydırılınca da üstte: el terminali aşağıdayken de okutur */}
      {bolumluk && !bolumSorulur ? (
        <div className={cn("-mx-1 rounded-card bg-background/95 px-1 py-1", acik && "sticky top-(--mobile-top-h) z-20")} data-bolum-alani="">
          <BolumSecici dil={dil} bolumler={secilirBolumler} sonlar={sonBolumler} secili={seciliBolum} ad={bolumAdiOf(seciliBolum)} disabled={!acik} bolumsuzYok={sayimMi} {...(oneriler ? { yeni: yeniBolumler, eklenebilir } : {})} uyari={uyari} onAcik={listeAcildi} onSec={listedenSec} />
        </div>
      ) : null}
      {bolumNotu ? (
        <p role="status" className="-mt-2 px-1 text-sm text-ink-soft [overflow-wrap:anywhere]" data-bolum-notu="">
          {bolumNotu}
        </p>
      ) : null}
      {sayim && acik ? <YenidenSayilacaklar dil={dil} liste={sayim.yeniden} acik={acik} bekliyor={sayimYaziliyor} onYok={(urunId, yok) => sayimEylemi(`yok-${urunId}`, () => bolumSayimiHicbirindeYok(ilkBelge.id, urunId, yok))} /> : null}
      {sayim && acik && bolumSorulur ? (
        <BolumSorusu dil={dil} bolumler={secilirBolumler} sonlar={sonBolumler} aradan={aradan} {...(oneriler ? { yeni: yeniBolumler, eklenebilir } : {})} onSec={listedenSec} />
      ) : null}
      <BirlikteSayanlar dil={dil} sayanlar={sayanlar} secili={bolumSorulur ? undefined : bolumluk ? seciliBolum : null} bolumlu={!!bolumluk} bolumAdi={bolumAdiOf} />
      {sayimHatasi && !bolumEkleAcik ? (
        <Uyari ton="bad" alert>
          {sayimHatasi.metin}
        </Uyari>
      ) : null}

      <section ref={okutmaAlani} className="flex flex-col gap-3 rounded-card bg-surface p-3 ring-1 ring-line sm:p-4">
        {bolumluk && !fis && !sayim ? (
          <p className="text-xs text-ink-mute" data-bolum-sayim-uyarisi="">
            {dbm.sayim.uyari}
          </p>
        ) : null}
        <OkunamayanKod.Provider value={okunamayan}>
          <OkutmaKutusu dil={dil} onOkut={okut} tekrarSustur={false} disabled={!acik} kamera={okuyucu} kameraBekler={bolumSorulur} kameraOtomatik kameraGorunumu={kameraGorunumu} />
        </OkunamayanKod.Provider>
        {!okuyucu ? <p className="text-xs text-ink-mute">{m.okuyucuKapali}</p> : null}
        <p className="text-xs text-ink-mute" data-stok-kodu-ipucu="">
          {m.stokKoduIpucu}
        </p>
        <div className={cn("flex flex-wrap items-end gap-3", (fis || bolumluk) && "justify-end")}>
          {fis || bolumluk ? null : (
          <div className="flex min-w-0 flex-1 basis-40 flex-col gap-1">
            <label htmlFor="raf-notu" className="self-start text-[13px] font-medium text-ink-soft">
              {m.bolumEtiket}
            </label>
            <div className="relative">
              <input
                id="raf-notu"
                type="text"
                value={bolum}
                maxLength={BOLUM_EN_COK}
                placeholder={m.bolumYerTutucu}
                data-bolum=""
                aria-describedby="raf-notu-ipucu"
                autoComplete="off"
                onChange={(e) => rafYaz(e.target.value)}
                className={cn(fieldControl, "h-11 w-full", bolum && "pr-12")}
              />
              {bolum ? (
                <button
                  type="button"
                  onClick={() => rafYaz("", true)}
                  aria-label={m.rafSil}
                  title={m.rafSil}
                  data-raf-sil=""
                  className="absolute top-0 right-0 flex size-11 cursor-pointer touch-manipulation items-center justify-center rounded-full text-ink-mute hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
          )}
          {/* Son raflar: bir dokunuşla kutuya yazılır. Dar ekranda kutunun hemen altında, düğme kutunun yanına sığınca ikisinin altında */}
          {fis || bolumluk || !raflar.length ? null : (
            <div role="group" aria-label={m.sonRaflar} className="-mt-1 flex basis-full flex-wrap gap-2 min-[440px]:order-last" data-son-raflar="">
              {raflar.map((raf) => {
                const secilen = rafAnahtari(raf) === rafAnahtari(bolum);
                return (
                  <button
                    key={raf}
                    type="button"
                    disabled={!acik}
                    aria-pressed={secilen}
                    onClick={() => rafYaz(raf, true)}
                    data-raf-dugmesi=""
                    className={cn(
                      "min-h-11 min-w-11 cursor-pointer touch-manipulation rounded-card px-3.5 py-2 text-left text-sm font-medium text-ink ring-1 ring-inset [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
                      secilen ? "bg-accent-soft ring-accent" : "bg-surface ring-line hover:bg-sunken",
                    )}
                  >
                    {raf}
                  </button>
                );
              })}
            </div>
          )}
          {/* Dar ekranda kutunun ve son rafların hemen altında, düğmeden önce; düğme kutunun yanına sığınca ikisinin altında */}
          {fis || bolumluk ? null : (
            <p id="raf-notu-ipucu" className="-mt-2 basis-full text-xs text-ink-mute min-[440px]:order-last" data-bolum-ipucu="">
              {m.bolumIpucu}
            </p>
          )}
          {bolumluk || !oneriler ? null : (
            <BolumSecici kucuk dil={dil} bolumler={secilirBolumler} sonlar={sonBolumler} secili={seciliBolum} ad={bolumAdiOf(seciliBolum)} disabled={!acik} yeni={yeniBolumler} uyari={uyari} onAcik={listeAcildi} onSec={listedenSec} />
          )}
          <Button variant="secondary" size="lg" disabled={!sonGeriAlinabilir || !acik} onClick={() => sonGeriAlinabilir && geriAl(sonGeriAlinabilir)}>
            <Undo2 size={18} aria-hidden="true" />
            {m.sonuGeriAl}
          </Button>
        </div>
        {uyari ? (
          <p role="alert" className="flex items-start gap-2 rounded-card bg-bad-soft px-3 py-2 text-sm text-ink" data-sayim-uyari="">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" />
            {uyari}
          </p>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {duyuru}
        </p>
      </section>

      {sayim && acik && bolumluk && bolumluk.bolumsuz.adet > 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" role="status" data-bolumsuz-okutma={bolumluk.bolumsuz.adet}>
          <p>{sm.bolumsuzOkutma(bolumluk.bolumsuz.adet)}</p>
          <Button variant="secondary" size="lg" onClick={() => tasimaAc({ kaynak: null })}>
            {sm.bolumunuSec}
          </Button>
        </div>
      ) : null}
      {acik
        ? disBolumler.map((b) => (
            <div key={b.id} className="flex flex-col items-start gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" role="status" data-dis-okutma={b.id}>
              <p className="[overflow-wrap:anywhere]">{sm.disOkutma(b.ad, b.adet)}</p>
              <div className="flex flex-wrap gap-2">
                {b.arsiv ? null : (
                  <Button variant="secondary" size="lg" disabled={sayimYaziliyor} onClick={() => sayimEylemi(`ekle-${b.id}`, () => bolumSayimiBolumleri(ilkBelge.id, { ekle: [b.id] }))}>
                    {sm.sayimaEkle}
                  </Button>
                )}
                <Button variant="secondary" size="lg" onClick={() => tasimaAc({ kaynak: b.id })}>
                  {dbm.belge.hepsini}
                </Button>
              </div>
            </div>
          ))
        : null}

      {fis === "mal_kabul" && acik && dosyaVar ? (
        <section data-mal-kabul-dosya-uyarisi="">
          <Uyari ton="warn">{sayimDosyaMetinleri(dil, "mal_kabul").ekran.okutmaUyarisi}</Uyari>
        </section>
      ) : null}

      {fis && acik && !kismi && engel.bilinmeyen + engel.arsiv.length > 0 ? (
        <section className="flex flex-col gap-1" data-fis-engelleri="">
          <Uyari ton="warn">
            <span className="font-medium">{fm.engelBaslik}: </span>
            {[engel.bilinmeyen ? fm.engelBarkod(engel.bilinmeyen) : null, engel.arsiv.length ? fm.engel({ kod: "arsiv", ad: engel.arsiv.join(", "), sayi: engel.arsiv.length }) : null].filter(Boolean).join(". ")}
          </Uyari>
        </section>
      ) : null}

      {fis && acik && ilkBelge.surum != null ? (
        <section className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-fis-eylemleri-ekran="">
          {tamamlayabilir ? (
            <FisTamamla
              tur={fis}
              belgeId={ilkBelge.id}
              surum={ilkBelge.surum}
              sube={sube}
              kisiId={kisiId}
              dil={dil}
              yetkili={yetkili}
              onAcilis={() => bosalt(true)}
              onBitti={() => setBelge((b) => ({ ...b, durum: "onaylandi", okutmayaAcik: false }))}
              onBolum={() => void yenile()}
            />
          ) : (
            <p className="text-sm text-ink-mute" data-yetkili-tamamlar="">
              {fm.yetkiliTamamlar}
            </p>
          )}
          {yetkili ? <FisEylemleri tur={fis} belgeId={ilkBelge.id} surum={ilkBelge.surum} durum={belge.durum} dil={dil} /> : null}
          {fis === "mal_kabul" && belge.durum === "taslak" ? (
            <Link
              href={malKabulDosyaYolu(ilkBelge.id)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken max-sm:justify-center"
              data-mal-kabul-dosya-baglantisi=""
            >
              <FileSpreadsheet size={18} aria-hidden="true" />
              {sayimDosyaMetinleri(dil, "mal_kabul").ekran.baglanti}
            </Link>
          ) : null}
        </section>
      ) : null}

      {!fis && acik && ilkBelge.surum != null ? (
        <section className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-sayim-eylemleri-ekran="">
          <SayimBitir
            belgeId={ilkBelge.id}
            surum={ilkBelge.surum}
            sube={sube}
            kisiId={kisiId}
            dil={dil}
            onAcilis={() => bosalt(true)}
            onBitti={() => setBelge((b) => ({ ...b, durum: "kasada", okutmayaAcik: false }))}
          />
          {yetkili ? <SayimEylemleri belgeId={ilkBelge.id} surum={ilkBelge.surum} durum={belge.durum} dil={dil} /> : null}
          {dosyadan && belge.durum === "sayiliyor" ? (
            <Link
              href={sayimDosyaYolu(ilkBelge.id)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken"
              data-sayim-dosya-baglantisi=""
            >
              <FileSpreadsheet size={18} aria-hidden="true" />
              {sayimDosyaMetinleri(dil).ekran.baglanti}
            </Link>
          ) : null}
        </section>
      ) : null}

      {sayim && !kismi ? <SayilanBolumlerKarti dil={dil} magaza={yer?.depoId === null} veri={sayim} acik={acik} bekliyor={sayimYaziliyor} onDurum={bolumDurumu} {...(eklenebilir.length ? { onEkle: () => setBolumEkleAcik(true) } : {})} /> : null}
      {bolumEkleAcik ? <BolumEklePenceresi dil={dil} bolumler={eklenebilir} bekliyor={sayimYaziliyor} hata={sayimHatasi?.metin ?? null} uyari={uyari} onAcik={listeAcildi} onKapat={() => setBolumEkleAcik(false)} onSec={sayimaEkle} /> : null}

      {kismi ? null : (
        <section className="grid grid-cols-2 gap-3" aria-label={m.sayilanlar}>
          <div className="rounded-card bg-surface px-4 py-3 ring-1 ring-line">
            <p className="text-2xl font-semibold text-ink tabular-nums" data-ilerleme-urun="">
              {ilerleme.urun.toLocaleString(dil === "en" ? "en-GB" : "tr-TR")}
            </p>
            <p className="text-sm text-ink-mute">{m.farkliUrun(ilerleme.urun)}</p>
          </div>
          <div className="rounded-card bg-surface px-4 py-3 ring-1 ring-line">
            <p className="text-2xl font-semibold text-ink tabular-nums" data-ilerleme-adet="">
              {ilerleme.adet.toLocaleString(dil === "en" ? "en-GB" : "tr-TR")}
            </p>
            <p className="text-sm text-ink-mute">{m.sayacAdedi(ilerleme.adet)}</p>
          </div>
          {belge.kapsam === "bolum" && kapsamUrun != null ? <p className="col-span-2 text-sm text-ink-mute">{m.kapsamUrun(kapsamUrun)}</p> : null}
        </section>
      )}

      <section
        className={cn("flex flex-wrap items-center gap-3 rounded-card px-4 py-3 text-sm", gonderim.hata || !cevrimici ? "bg-warn-soft" : "bg-sunken")}
        data-kuyruk=""
        data-bekleyen={bekleyenSayi}
        aria-live="polite"
      >
        {!cevrimici ? <CloudOff size={18} className="shrink-0" aria-hidden="true" /> : gonderim.calisiyor ? <Loader2 size={18} className="shrink-0 animate-spin" aria-hidden="true" /> : null}
        <span className="min-w-0 flex-1">
          {bekleyenSayi ? m.bekleyen(bekleyenSayi) : m.hepsiGitti}
          {!cevrimici ? ` · ${m.cevrimdisi}` : gonderim.hata === "oturum_yok" ? ` · ${m.oturumKapandi}` : hataMetni && bekleyenSayi ? ` · ${m.gonderilemedi(hataMetni)}. ${m.yenidenDenenecek}` : ""}
        </span>
        {bekleyenSayi ? (
          <Button variant="secondary" size="sm" disabled={gonderim.calisiyor} onClick={() => void bosalt(true)}>
            <Send size={16} aria-hidden="true" />
            {gonderim.calisiyor ? m.gonderiliyor : m.simdiGonder}
          </Button>
        ) : null}
      </section>

      {kuyruk.reddedilen.length ? (
        <section className="flex flex-col gap-2 rounded-card bg-bad-soft px-4 py-3" data-reddedilenler="">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">{m.reddedilenler}</h2>
            <Button variant="ghost" size="sm" onClick={() => void kuyrukDegistir(reddedilenleriTemizle)}>
              {m.listedenKaldir}
            </Button>
          </div>
          <ul className="flex flex-col gap-1 text-sm">
            {kuyruk.reddedilen.slice(-20).map((r) => {
              const barkod = r.oge.tur === "okutma" ? r.oge.olay.barkod : r.oge.yerel.barkod;
              return (
                <li key={r.id} className="flex flex-wrap gap-x-2 break-all">
                  <span className="font-medium text-ink">{sozluk?.bul(barkod)?.ad ?? barkod}</span>
                  <span className="text-ink-mute">{kuyrukRedMetni(r.kod, dil, tur)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold text-ink">{m.sonOkutmalar}</h2>
        {sozlukDurumu === "yukleniyor" ? <p className="text-xs text-ink-mute">{m.sozlukYukleniyor}</p> : sozlukDurumu === "yok" ? <p className="text-xs text-ink-mute">{m.sozlukYok}</p> : null}
        {son.length === 0 ? (
          <p className="text-sm text-ink-mute">{m.bosOkutma}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-son-okutmalar="">
            {son.map((x) => {
              const u = urunuOf(x);
              const duzeltilmis = x.urunId !== undefined;
              const bilinmeyen = !u && !duzeltilmis && sozlukDurumu === "hazir";
              const ad = u?.ad ?? (duzeltilmis ? (duzeltmeler.find((d) => d.urunId === x.urunId)?.urun ?? m.urunAdsiz(x.urunId!)) : bilinmeyen ? m.bilinmeyen : x.barkod);
              return (
                <li key={x.id} data-okutma-satiri={x.barkod ?? ""} data-durum={x.durum} className={cn("px-4 py-2.5", x.geriAlindi && "opacity-60")}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate font-medium text-ink", x.geriAlindi && "line-through")}>{ad}</p>
                      <p className={cn("text-xs text-ink-mute", bilinmeyen || duzeltilmis ? "[overflow-wrap:anywhere]" : "truncate")}>
                        {[u?.nitelik, duzeltilmis && x.barkod ? dm.okutulanKod(x.barkod) : null, bilinmeyen ? `${x.barkod} · ${m.bilinmeyenAciklama}` : null, bolumluk ? null : bolumYazisi(x)].filter(Boolean).join(" · ")}
                      </p>
                      {/* Bölümler çoğu kez adın sonunda ayrılır: kendi satırında, kesilmeden */}
                      {bolumluk ? (
                        <p className="text-xs text-ink-soft [overflow-wrap:anywhere]" data-okutma-bolumu="">
                          {bolumYazisi(x)}
                        </p>
                      ) : null}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {x.durum === "bekliyor" ? <Badge tone="gray">{m.bekliyor}</Badge> : null}
                        {bilinmeyen ? <Badge tone="amber">{m.bilinmeyen}</Badge> : null}
                        {duzeltilmis ? <Badge tone="gray">{dm.rozet}</Badge> : null}
                        {fis && u?.arsiv ? <Badge tone="amber">{fm.arsivde}</Badge> : null}
                        {x.durum === "reddedildi" ? <Badge tone="red">{kuyrukRedMetni(x.kod, dil, tur)}</Badge> : null}
                        {x.geriAlindi ? <Badge tone="gray">{m.geriAlindi}</Badge> : null}
                        {!x.geriAlindi && x.durum !== "reddedildi" ? <span className="text-xs text-ink-mute tabular-nums">{toplamYazisi(toplamOf(x.barkod, x.urunId))}</span> : null}
                      </div>
                    </div>
                    <span className="shrink-0 text-lg font-semibold text-ink tabular-nums" aria-label={`${m.adet}: ${x.adet}`}>
                      ×{x.adet}
                    </span>
                  </div>
                  {!x.geriAlindi && x.durum !== "reddedildi" && acik ? (
                    duzeltilen === x.id ? (
                      <AdetFormu m={m} adet={x.adet} onKaydet={(n) => duzelt(x, n)} onVazgec={() => setDuzeltilen(null)} ad={u?.ad ?? x.barkod ?? ""} />
                    ) : (
                      <div className="mt-1 flex flex-wrap gap-1">
                        <Button variant="ghost" size="sm" onClick={() => setDuzeltilen(x.id)}>
                          {m.adetDuzelt}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => geriAl(x)}>
                          <RotateCcw size={14} aria-hidden="true" />
                          {m.geriAlma}
                        </Button>
                        {bolumluk ? (
                          <Button variant="ghost" size="sm" onClick={() => tasimaAc({ kaynak: satirBolumu(x), okutmaId: x.id })} data-bolumu-degistir="">
                            {dbm.belge.birini}
                          </Button>
                        ) : null}
                        {!kismi && bilinmeyen && x.barkod ? <BarkodDuzeltDugmesi kod={x.barkod} dil={dil} duzelt={duzeltmeAc} /> : null}
                        {!kismi && u && !duzeltilmis ? <UrunDuzeltDugmesi konu={{ urunId: u.id, adet: x.adet, ...(bolumluk ? { bolumId: satirBolumu(x) } : {}) }} ad={u.ad} dil={dil} duzelt={duzeltmeAc} /> : null}
                        {urunEkle && bilinmeyen && x.barkod ? <UrunEkleBaglantisi barkod={x.barkod} dil={dil} /> : null}
                      </div>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {bolumluk && acik ? (
        <BelgeBolumListesi
          dil={dil}
          satirlar={[...bolumluk.bolumler, { id: null, ad: dbm.bolumsuz, arsiv: false, ...bolumluk.bolumsuz }].filter((b) => b.adet !== 0)}
          onTasi={(kaynak) => tasimaAc({ kaynak })}
        />
      ) : null}
      {tasinan ? (
        <BolumTasi
          dil={dil}
          baslik={tasinan.okutmaId ? dbm.belge.birini : dbm.belge.hepsini}
          bolumler={etkinBolumler.filter((b) => b.id > 0)}
          sonlar={sonBolumler}
          haric={tasinanSatir ? satirBolumu(tasinanSatir) : tasinan.kaynak}
          bolumsuzYok={sayimMi}
          bekliyor={tasiniyor}
          hata={tasimaHatasi}
          {...(tasinan.okutmaId ? {} : { onay: (hedef: string) => dbm.belge.onay(bolumAdiOf(tasinan.kaynak), tasinanUrun, hedef) })}
          onKapat={() => setTasinan(null)}
          onSec={bolumuDegistir}
        />
      ) : null}

      {duzeltmeKonusu !== null && acik ? (
        <BarkodDuzeltPenceresi
          dil={dil}
          belgeId={ilkBelge.id}
          konu={duzeltmeKonusu}
          konuAdi={"kod" in duzeltmeKonusu ? duzeltmeKonusu.kod : (sozluk?.urun(duzeltmeKonusu.urunId)?.ad ?? adlar.get(duzeltmeKonusu.urunId) ?? m.urunAdsiz(duzeltmeKonusu.urunId))}
          okuyucu={okuyucu}
          bekleyenleriGonder={hepsiniGonder}
          onKapat={() => duzeltmeKapandi()}
          onDuzeldi={(s, u) => duzeltmeKapandi(s.geriAlindi === null ? dm.duzeldi(s.adet, u.ad) : dm.geriAlinmis(s.geriAlindi))}
        />
      ) : null}

      {gorunenDuzeltmeHatasi ? (
        <Uyari ton="bad" alert>
          <span data-barkod-duzeltme-hatasi="">
            <KodluSatir metin={gorunenDuzeltmeHatasi.metin} />
          </span>
        </Uyari>
      ) : null}
      {duzeltmeNotu ? (
        <p role="status" className="rounded-card bg-sunken px-4 py-3 text-sm text-ink [overflow-wrap:anywhere]" data-barkod-duzeltme-notu="">
          {duzeltmeNotu}
        </p>
      ) : null}
      {acik ? (
        <DuzeltilenBarkodlar
          duzeltmeler={duzeltmeler}
          dil={dil}
          eylem={(d) => (
            <Button variant="ghost" size="sm" disabled={geriAliniyor} onClick={() => duzeltmeyiGeriAl(d)} aria-label={dm.liste.geriAlAdi(d.kaynak ?? d.kod)}>
              <RotateCcw size={14} aria-hidden="true" />
              {geriAliniyor ? dm.liste.geriAliniyor : dm.liste.geriAl}
            </Button>
          )}
        />
      ) : null}

      <SayilanlarListesi sayilanlar={kismi ? SAYILAN_YOK : sayilanlar} tumListe={tumListe} dil={dil} m={m} onTumu={tumunuGoster} arsivde={fis ? fm.arsivde : null} urunEkle={urunEkle} duzelt={acik ? duzeltmeAc : null} />
    </div>
  );
}

/** Bu belgede bölüm başına okutulan (stok değil, bütün cihazlar) ve hepsini başka bölüme alma */
function BelgeBolumListesi({ dil, satirlar, onTasi }: { dil: SubeDili; satirlar: { id: number | null; ad: string; arsiv: boolean; urun: number; adet: number }[]; onTasi: (bolumId: number | null) => void }) {
  const m = depoBolumuMetinleri(dil);
  if (!satirlar.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-ink">{m.belge.baslik}</h2>
      <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-belge-bolumleri="">
        {satirlar.map((b) => (
          <li key={b.id ?? "yok"} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2" data-belge-bolumu={b.id ?? "yok"} data-adet={b.adet}>
            <span className="min-w-0 flex-1 basis-40">
              <span className="block font-medium text-ink [overflow-wrap:anywhere]">{b.arsiv ? `${b.ad} (${m.arsivde})` : b.ad}</span>
              <span className="block text-xs text-ink-mute tabular-nums">{m.urunAdet(b.urun, b.adet)}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={() => onTasi(b.id)} data-baska-bolume="">
              {m.belge.hepsini}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Kuyrukta: barkodu düzeltilmiş okutmanın geri alması ve yeni adedi ürününün toplamına işler */
const urunAlani = (x: Satir) => (x.urunId === undefined ? {} : { urunId: x.urunId });

/** Elle adet: eski okutmanın geri alınması ve yeni adet tek gönderimde (kimlikler telefonda üretilir, yinelenen güvenli) */
function duzeltmeOgesi(x: Satir, yeniAdet: number): Extract<KuyrukOgesi, { tur: "duzeltme" }> {
  return {
    tur: "duzeltme",
    duzeltme: { olayId: x.id, yeniAdet, geriAlmaId: crypto.randomUUID(), yeniOlayId: yeniAdet > 0 ? crypto.randomUUID() : null, zaman: new Date().toISOString() },
    yerel: { barkod: x.barkod, eskiAdet: x.adet, ...urunAlani(x) },
    eklendi: Date.now(),
  };
}

function satirOf(o: SayimOlayi, durum: SatirDurumu): Satir {
  return { id: o.id, barkod: o.barkod, adet: o.adet, bolum: o.bolum, ...(o.bolumId === undefined ? {} : { bolumId: o.bolumId }), ...(yeniAdliMi(o) ? { yeniAd: true } : {}), geriAlindi: false, durum };
}

/** Bilinmeyen barkodun satırında, "Ürün ekle"nin yanında aynı görünümde */
function BarkodDuzeltDugmesi({ kod, dil, duzelt }: { kod: string; dil: SubeDili; duzelt: (konu: DuzeltmeKonusu) => void }) {
  const m = barkodDuzeltmeMetinleri(dil);
  return (
    <button
      type="button"
      onClick={() => duzelt({ kod })}
      aria-label={m.dugmeAdi(kod)}
      className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 text-[13px] font-medium text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      data-barkodu-duzelt={kod}
    >
      <ScanBarcode size={16} aria-hidden="true" />
      {m.dugme}
    </button>
  );
}

/** Tanınan ürünün satırında: yanlış okutulmuşsa okutmaları doğru ürüne geçer */
function UrunDuzeltDugmesi({ konu, ad, dil, duzelt }: { konu: Extract<DuzeltmeKonusu, { urunId: number }>; ad: string; dil: SubeDili; duzelt: (konu: DuzeltmeKonusu) => void }) {
  const m = barkodDuzeltmeMetinleri(dil).urun;
  return (
    <Button variant="ghost" size="sm" onClick={() => duzelt(konu)} aria-label={m.dugmeAdi(ad)} data-urunu-duzelt={konu.urunId}>
      <ScanBarcode size={14} aria-hidden="true" />
      {m.dugme}
    </Button>
  );
}

interface SayilanSatir {
  k: string;
  n: number;
  ad: string;
  nitelik: string;
  bilinmeyen: boolean;
  /** Ürün arşivde (fişte Tamamla'yı durdurur) */
  arsiv: boolean;
}

/**
 * Sayılan ürünler (ayrı ve hafızalı: okutmada değişmeyen liste yeniden çizilmez; okuyucunun tuşları arasında ana iş parçacığı
 * uzun meşgul kalmasın, docs/MAGAZA-STOK.md › Ölçüm)
 */
const SayilanlarListesi = memo(function SayilanlarListesi({
  sayilanlar,
  tumListe,
  dil,
  m,
  onTumu,
  arsivde,
  urunEkle,
  duzelt,
}: {
  sayilanlar: SayilanSatir[];
  tumListe: boolean;
  dil: SubeDili;
  m: SayimMetinleri;
  onTumu: () => void;
  /** Fişte arşivdeki ürünün işareti (sayımda null: işaret yok) */
  arsivde: string | null;
  urunEkle: boolean;
  /** Bilinmeyen barkodun satırında "Barkodu düzelt", ürünün satırında "Ürünü düzelt" (belge okutmaya kapalıyken null) */
  duzelt: ((konu: DuzeltmeKonusu) => void) | null;
}) {
  if (!sayilanlar.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-ink">{m.sayilanlar}</h2>
      <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl bg-surface ring-1 ring-line" data-sayilanlar="">
        {(tumListe ? sayilanlar : sayilanlar.slice(0, LISTE_ILK)).map((x) => (
          <li key={x.k} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2" data-sayilan={x.k}>
            <span className="min-w-0 flex-1">
              <span className={cn("block text-sm text-ink", x.bilinmeyen ? "[overflow-wrap:anywhere]" : "truncate")}>{x.bilinmeyen ? `${m.bilinmeyen} · ${x.ad}` : x.ad}</span>
              {arsivde && (x.bilinmeyen || x.arsiv) ? <span className="block text-xs text-warn" data-tamamla-engeli="">{x.bilinmeyen ? m.bilinmeyenAciklama : arsivde}</span> : null}
              {x.nitelik ? <span className="block truncate text-xs text-ink-mute">{x.nitelik}</span> : null}
            </span>
            {!x.bilinmeyen && duzelt ? (
              <span className="order-last -mt-2 -ml-3 basis-full sm:order-none sm:m-0 sm:basis-auto">
                <UrunDuzeltDugmesi konu={{ urunId: Number(x.k.slice(1)) }} ad={x.ad} dil={dil} duzelt={duzelt} />
              </span>
            ) : null}
            {x.bilinmeyen && (duzelt || urunEkle) ? (
              <span className="order-last flex basis-full flex-wrap gap-2 sm:order-none sm:basis-auto">
                {duzelt ? <BarkodDuzeltDugmesi kod={x.ad} dil={dil} duzelt={duzelt} /> : null}
                {urunEkle ? <UrunEkleBaglantisi barkod={x.ad} dil={dil} /> : null}
              </span>
            ) : null}
            <span className="shrink-0 font-semibold text-ink tabular-nums">{x.n.toLocaleString(dil === "en" ? "en-GB" : "tr-TR")}</span>
          </li>
        ))}
      </ul>
      {!tumListe && sayilanlar.length > LISTE_ILK ? (
        <Button variant="ghost" size="sm" className="self-start" onClick={onTumu}>
          {m.dahaFazla(sayilanlar.length - LISTE_ILK)}
        </Button>
      ) : null}
    </section>
  );
});
