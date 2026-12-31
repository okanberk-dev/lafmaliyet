"use client";

import { Check, ChevronDown, Loader2, Plus, RotateCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import { KameraDugmesi } from "@/components/barkod/kamera-dugmesi";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { eylemSonucu } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { KAMERA_TASLAK_ANAHTARI, kameraTaslagiOku, kameraTaslagiYaz } from "@/lib/barkod/kamera-taslak";
import { barkodMetinleri, okunamadiMetni } from "@/lib/barkod/metin";
import type { Okutma, OkutmaHatasi } from "@/lib/barkod/okutma";
import type { OkutmaYaniti } from "@/lib/barkod/yanit";
import { AZ_ESIGI_HATASI, azEsigiOku, URUN_AZ_ESIGI_EN_COK } from "@/lib/perakende/az-kalan";
import { barkodBicimi, barkodYaz, NITELIK_EN_COK, SATIS_BIRIMLERI, type UrunNiteligi } from "@/lib/perakende/katalog";
import { MAGAZA_URUNLER_YOLU, urunYolu } from "@/lib/perakende/magaza-ekranlari";
import { birimAdi, fiyatAlani, fiyatMetni, fiyatOku, kdvBosSecenegi, urunMetinleri } from "@/lib/perakende/urun-metin";
import type { KdvGorunumu } from "@/lib/perakende/vergi";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, sonucuKesin, uyariOku, yeniDeneme } from "@/lib/uyari/cumle";
import { magazaUrunuKaydet } from "@/server/actions/magaza-urun";
import type { PerakendeUrunu } from "@/server/perakende/katalog";

import { useHataMetni } from "./hata-metni";
import { dusenOdagiKoy } from "./odak";
import { Uyari } from "./sayim-bitir";
import { eklendiyiBirak, eslesmeyiBirak } from "./urun-eslesmesi";
import { urunTaslagiVar } from "./urun-taslagi";

/*
 * Ürünün formu (KP-23): yeni ürün ve düzenleme. Bütün katalog alanları; KRA alanları yalnız Kenya'da, katlanır bölümde
 * ("Vergi dairesi (KRA) alanları"; Kenya'nın vergi kodu da orada). Türkiye'de KRA bölümü hiç çizilmez ve kayıt KRA alanlarını
 * hiç göndermez (sahibin kararı, 15 Aralık 2026: "Türkiye ve Kenya ayrı"): kayıtlı değer yerinde kalır (yama gönderilmeyen
 * alanı değiştirmez). Türkiye'de KDV oranı fiyatların yanında ayrı alandır (sahibin kararı, 14 Aralık
 * 2026): boş seçenek mağazanın oranı, sonra ülkenin oranları; mağaza oran seçmediyse seçenek "seçilmedi" der ve alanın altında
 * boş kalan ürünün kasaya gitmediği uyarısı durur (seçeneğin yazısı kısa, 320 px'te kutuya sığar: `kdvBosSecenegi`; uyarı
 * sarılır). Nitelikler satır satır eklenir ve çıkarılır, kategori yolu öneri listesiyle (şubenin kategorileri). Barkodun
 * sağlama hanesi tutmazsa uyarı gösterilir, kayıt engellenmez. Alış maliyeti alanı YALNIZ yöneticinin formunda çizilir ve
 * gönderilir (müdürün sayfasına, yanıtına ve HTML'ine maliyet hiç girmez). Düzenleme formu ürünün açıldığı sürümü (rev)
 * taşır: arada başka biri yazdıysa "Ürün siz düzenlerken değişti: yeniden yükleyin". Kurallar sunucuda; ret şubenin dilinde.
 *
 * Okuyucu (KP-47a; yalnız mağaza şubesinde etkin): formdayken okutulan kod hangi kutu odakta olursa olsun o kutuya yazılmaz,
 * Barkod alanına yazılır ve söylenir; okuyucunun Enter son eki yutulur, kayıt yapılmaz. Yazı kutularında Enter formu
 * göndermez (dize biçiminde harfli kod kutuya düşebilir): yalnız Kaydet düğmesi kaydeder. Yalnız Barkod kutusu
 * `data-barkod-yok`: oraya tek seferde gelen metin (yapıştırılan barkod, sağlaması tutmasa da) okutma sayılmaz, kutuya yazılır
 * (tuşla gelen okutma yine tanınır). Tutar kutuları işaretsiz: DataWedge'in varsayılan dize biçiminde fiyat kutusundayken
 * okutulan kod fiyatın sonuna eklenmesin, okutma sayılıp Barkod alanına gitsin (8 haneli bir kod 21 milyon KES'in altında
 * kalır ve fiyat diye kaydedilebilirdi). Bedeli: tutar kutusuna 6 karakterden uzun tutar pano önerisiyle ya da sesle
 * yazılamaz, elle tuşlanır.
 *
 * Barkodu telefonla tanımlama (KP-47b; docs/BARKOD.md › Kamerayla okutma; yalnız okuyucu etkinken): Barkod alanının
 * yanındaki kamera düğmesi tek seferlik okutur; kod okuyucununkiyle aynı yoldan Barkod alanına yazılır, pencere kapanır,
 * kayıt yapılmaz. Kamera için sayfa bir kez yenilenecekse (tarayıcısında barkod algılayıcı olmayan telefon, forma panelin
 * başka bir yerinden gelindi) pencere önce sorar; "Yenile ve aç" yazılanları tutarlar dışında sekmenin oturum deposuna
 * bırakır (src/lib/barkod/kamera-taslak.ts), yenilenen form onları bir kez geri alır. Fiyat, liste fiyatı ve alış
 * maliyeti cihazda saklanmaz, yeniden yazılır
 *
 * Fiyat düşürülünce (liste fiyatı boşken) "Eski fiyatı üstü çizili göster" düğmesi çıkar: eski fiyatı liste fiyatı alanına
 * yazar, odağı oraya taşır, kaydetmez; satış birimi de değiştiyse çıkmaz (docs/PERAKENDE-KATALOG.md §9.3)
 */

export interface UrunFormuProps {
  subeId: string;
  dil: SubeDili;
  currency: string;
  /** Şubenin sayı biçimi (en-KE, tr-TR) */
  yerel: string;
  kesir: number;
  /** Yöneticinin formu: alış maliyeti alanı var */
  maliyet: boolean;
  /** Düzenlenen ürün (yöneticide alisMaliyeti ile); yoksa yeni ürün */
  urun?: PerakendeUrunu | null;
  /** Yeni ürünün ön değerleri (Ürün bul'un "Ürün ekle"si barkodu getirir) */
  on?: { barkod?: string | null };
  kategoriOnerileri: string[];
  /** Ülkenin KDV tablosu ve mağazanın oranı (src/lib/perakende/vergi.ts kdvGorunumu) */
  vergi: KdvGorunumu;
  /** Mağazanın varsayılan az kalan eşiği (ürünün kendi eşiği boşken geçen; alanın örneği) */
  azVarsayilan: number;
  /** Barkod okuyucu bu şubede etkin mi (okuyucuEtkin; kafede hiç) */
  okuyucu: boolean;
  /** Yeni ürün yazıldı (ürünün sayfasına geçilmeden) */
  onEklendi?: () => void;
  /** "Kaydedildi" notu formun dışında tutulur: kayıttan sonra sayfa yenilenince form yeni değerlerle baştan kurulur (DuzenlenenUrunFormu) */
  kayitNotu?: readonly [boolean, (kaydedildi: boolean) => void];
}

type Nitelik = UrunNiteligi & { k: number };

let sayac = 0;
const yeniSatir = (n: UrunNiteligi = { name: "", value: "" }): Nitelik => ({ ...n, k: ++sayac });

/**
 * Yeni ürün sayfasının formu. Next gizlenen sayfanın durumunu saklar (cacheComponents): ürün eklendiyse sayfadan ayrılınca form
 * baştan kurulur, dönen kişi eklenmiş ürünü değil boş formu görür. Başka barkodun formunu sayfa `key` ile ayırır
 */
export function YeniUrunFormu(props: Omit<UrunFormuProps, "urun" | "onEklendi">) {
  const [sira, setSira] = useState(0);
  const eklendi = useRef(false);
  useLayoutEffect(
    () => () => {
      if (!eklendi.current) return;
      eklendi.current = false;
      setSira((x) => x + 1);
    },
    [],
  );
  return (
    <UrunFormu
      key={sira}
      {...props}
      onEklendi={() => {
        eklendi.current = true;
      }}
    />
  );
}

/**
 * Ürün sayfasının formu. Kaydedilen ürünün sürümü (ya da yalnız eşiği) değişince form yeni değerlerle baştan kurulur (`key`);
 * "Kaydedildi" notu burada durur, yenilemeyle silinmez. Bir alan değişince ya da sayfadan ayrılınca kalkar (Next gizlenen
 * sayfanın durumunu saklar). Başka ürünün formunu sayfa `key` ile ayırır
 */
export function DuzenlenenUrunFormu(props: Omit<UrunFormuProps, "urun" | "onEklendi" | "kayitNotu"> & { urun: PerakendeUrunu }) {
  const kayitNotu = useState(false);
  const [, notuYaz] = kayitNotu;
  useLayoutEffect(() => () => notuYaz(false), [notuYaz]);
  return <UrunFormu key={`${props.urun.rev}-${props.urun.azEsigi ?? ""}`} {...props} kayitNotu={kayitNotu} />;
}

export function UrunFormu({ subeId, dil, currency, yerel, kesir, maliyet, urun, on, kategoriOnerileri, vergi, azVarsayilan, okuyucu, onEklendi, kayitNotu }: UrunFormuProps) {
  const hataMetni = useHataMetni();
  const m = urunMetinleri(dil);
  const router = useRouter();
  const kimlik = useId();
  const [ad, setAd] = useState(urun?.ad ?? "");
  const [barkod, setBarkod] = useState(urun?.barkod ?? on?.barkod ?? "");
  const [sku, setSku] = useState(urun?.sku ?? "");
  const [grup, setGrup] = useState(urun?.grupKodu ?? "");
  const [nitelikler, setNitelikler] = useState<Nitelik[]>(() => (urun?.nitelikler ?? []).map((n) => yeniSatir(n)));
  const [kategori, setKategori] = useState(urun?.kategoriYolu ?? "");
  const [birim, setBirim] = useState(urun?.satisBirimi ?? "adet");
  const [fiyat, setFiyat] = useState(fiyatAlani(urun?.fiyat, kesir));
  const [liste, setListe] = useState(fiyatAlani(urun?.listeFiyati, kesir));
  const [alis, setAlis] = useState(maliyet ? fiyatAlani(urun?.alisMaliyeti, kesir) : "");
  const [aktif, setAktif] = useState(urun?.aktif ?? true);
  const [vergiKodu, setVergiKodu] = useState(urun?.vergiKodu ?? "");
  const [mense, setMense] = useState(urun?.menseUlke ?? "");
  const [ambalaj, setAmbalaj] = useState(urun?.ambalajBirimi ?? "");
  const [miktar, setMiktar] = useState(urun?.miktarBirimi ?? "");
  const [sinif, setSinif] = useState(urun?.siniflandirmaKodu ?? "");
  const [esik, setEsik] = useState(urun?.azEsigi != null ? String(urun.azEsigi) : "");
  // Kayıtlı eşik: eşik yalnız değiştiyse gider, yanında bu eski değer (yalnız eşik değişince ürünün sürümü artmaz)
  const [esikOnce, setEsikOnce] = useState(urun?.azEsigi ?? null);
  const [rev, setRev] = useState(urun?.rev ?? null);
  const duzenleme = Boolean(urun);
  const [hata, setHata] = useState<{ metin: string; degisti?: boolean } | null>(null);
  /** İstek gitmeden durduran alan: yanıtı gelmeyen kaydın satırından ayrı durur */
  const [eksikAlan, setEksikAlan] = useState<string | null>(null);
  const kendiNotu = useState(false);
  const [kaydedildi, setKaydedildi] = kayitNotu ?? kendiNotu;
  const [bekliyor, setBekliyor] = useState(false);
  const [okutmaBilgisi, setOkutmaBilgisi] = useState<{ metin: string; hata: boolean } | null>(null);
  const barkodKutusu = useRef<HTMLInputElement>(null);
  const listeKutusu = useRef<HTMLInputElement>(null);
  /** Liste fiyatını eski fiyat önerisi mi yazdı (elle değiştirilince değil) */
  const oneriYazdi = useRef(false);
  /** Kişi nitelik satırı ekledi ya da kaldırdı (açılışta ve geri gelen kamera taslağında odak oynamaz) */
  const nitelikDegisti = useRef(false);
  /** Kaydedilmemiş değişiklik var (urun-taslagi.ts); kayıttan sonra form baştan kurulur */
  const [yazildi, setYazildi] = useState(false);
  useEffect(() => (yazildi ? urunTaslagiVar() : undefined), [yazildi]);
  const nitelikEkleDugmesi = useRef<HTMLButtonElement>(null);
  const sonNitelikAdi = useRef<HTMLInputElement>(null);
  // Kaldırılan satırda ya da son satırla kalkan "Ekle"de kalan odak: "Ekle"ye, o yoksa yeni satırın adına
  // (bir basış bir kez: sayfaya geri dönülünce etki yeniden çalışır, odak oynamaz)
  useEffect(() => {
    if (!nitelikDegisti.current) return;
    nitelikDegisti.current = false;
    dusenOdagiKoy(nitelikEkleDugmesi.current ?? sonNitelikAdi.current);
  }, [nitelikler.length]);
  const kaydetDugmesi = useRef<HTMLButtonElement>(null);
  /** Kayıt sürüyordu; kayıttan sonra baştan kurulan formda (DuzenlenenUrunFormu) da öyle başlar */
  const kayitSurdu = useRef(kaydedildi);
  // Kaydederken Kaydet kapanır, sonra form yenilenir ya da yerine "Yeniden yükle" gelir: düşen odak o düğmeye döner
  useEffect(() => {
    if (!bekliyor && kayitSurdu.current) dusenOdagiKoy(kaydetDugmesi.current);
    kayitSurdu.current = bekliyor;
  }, [bekliyor]);
  const bm = barkodMetinleri(dil);

  /** Okutulan kod (okuyucu ya da kamera) Barkod alanına yazılır ve söylenir; kayıt yapılmaz */
  const barkodaYaz = (kod: string) => {
    setBarkod(kod);
    degisti();
    setOkutmaBilgisi({ metin: m.okutmaBarkoda(kod), hata: false });
    barkodKutusu.current?.focus();
  };
  const okunamadi = (h: OkutmaHatasi) => setOkutmaBilgisi({ metin: okunamadiMetni(h.neden, dil), hata: true });

  // Formdayken okutma: kod odaktaki kutuya (ad, kategori…) yazılmaz, Barkod alanına gider; Enter son eki yutulur (kayıt yok)
  useBarkodOkuyucu({ etkin: okuyucu, onOkut: (o) => barkodaYaz(o.kod), onHata: okunamadi, tekrarSustur: false });

  /** Kameranın kodu: aynı yol; pencere kabulde kapanır (sağlaması tutmayan EAN'da pencere açık kalır, "Yeniden okut") */
  const kameradan = (o: Okutma): OkutmaYaniti => {
    barkodaYaz(o.kod);
    return { tur: "kabul" };
  };

  /** Kamera için sayfa yenilenecek: yazılanlar sekmenin oturum deposunda (tutarlar hariç; düzenlemede ürünün sürümü de) */
  const taslagiSakla = () => {
    try {
      sessionStorage.setItem(
        KAMERA_TASLAK_ANAHTARI,
        kameraTaslagiYaz(location.pathname, Date.now(), {
          ad,
          barkod,
          sku,
          grup,
          nitelikler: nitelikler.map((n) => ({ name: n.name, value: n.value })),
          kategori,
          birim,
          aktif,
          vergiKodu,
          mense,
          ambalaj,
          miktar,
          sinif,
          esik,
          esikOnce,
          rev,
        }),
      );
    } catch {
      // depo kapalı ya da dolu: yenilenen form kayıtlı değerlerle gelir
    }
  };

  // Kamera için yenilenen sayfa: yazılanlar bir kez geri gelir (taslak okununca silinir; tutarlar yeniden yazılır)
  useEffect(() => {
    if (!okuyucu) return;
    const t = setTimeout(() => {
      let alanlar: Record<string, unknown> | null;
      try {
        alanlar = kameraTaslagiOku(sessionStorage.getItem(KAMERA_TASLAK_ANAHTARI), location.pathname, Date.now());
        sessionStorage.removeItem(KAMERA_TASLAK_ANAHTARI);
      } catch {
        return;
      }
      if (!alanlar) return;
      setYazildi(true);
      const a = alanlar;
      const yazi = (k: string, set: (v: string) => void) => {
        const v = a[k];
        if (typeof v === "string") set(v);
      };
      yazi("ad", setAd);
      yazi("barkod", setBarkod);
      yazi("sku", setSku);
      yazi("grup", setGrup);
      yazi("kategori", setKategori);
      yazi("birim", setBirim);
      yazi("vergiKodu", setVergiKodu);
      yazi("mense", setMense);
      yazi("ambalaj", setAmbalaj);
      yazi("miktar", setMiktar);
      yazi("sinif", setSinif);
      yazi("esik", setEsik);
      if (typeof a.aktif === "boolean") setAktif(a.aktif);
      if (Array.isArray(a.nitelikler)) {
        const satirlar = a.nitelikler.filter((n): n is UrunNiteligi => !!n && typeof n === "object" && typeof n.name === "string" && typeof n.value === "string");
        setNitelikler(satirlar.slice(0, NITELIK_EN_COK).map((n) => yeniSatir({ name: n.name, value: n.value })));
      }
      // Düzenlemede yenilemeden önceki sürüm: arada başka biri yazdıysa kayıt yine "değişti" der
      if (duzenleme && typeof a.rev === "number") setRev(a.rev);
      if (duzenleme && (typeof a.esikOnce === "number" || a.esikOnce === null)) setEsikOnce(a.esikOnce);
    }, 0);
    return () => clearTimeout(t);
  }, [okuyucu, duzenleme]);

  // KRA bölümü yalnız Kenya'da (vergi.kra; Türkiye'de kayıtlı KRA değeri olsa da bölüm yok, değer gönderilmez)
  const kraDolu = !!((vergi.kodlu && vergiKodu) || (vergi.kra && (mense || ambalaj || miktar || sinif)));
  const barkodNorm = barkodYaz(barkod);
  const saglamaTutmuyor = !!barkodNorm && barkodBicimi(barkodNorm).saglama === false;
  const id = (ad: string) => `${kimlik}-${ad}`;
  // Kayıtlı kod tabloda yoksa (eski kayıt) seçenek olarak görünür: seçim kutusu değeri sessizce boşaltmasın
  const kdvSecenekleri = vergiKodu && !vergi.oranlar.some((o) => o.kod === vergiKodu) ? [...vergi.oranlar, { kod: vergiKodu, ad: vergiKodu }] : vergi.oranlar;
  const kdvSecimi = (
    <Select id={id("vergi")} name="vergiKodu" value={vergiKodu} onChange={(e) => setVergiKodu(e.target.value)} data-alan="vergiKodu">
      <option value="">{kdvBosSecenegi(vergi, dil)}</option>
      {kdvSecenekleri.map((o) => (
        <option key={o.kod} value={o.kod}>
          {o.ad}
        </option>
      ))}
    </Select>
  );
  const barkodAlani = (
    <Input
      ref={barkodKutusu}
      id={id("barkod")}
      name="barkod"
      value={barkod}
      inputMode="numeric"
      autoComplete="off"
      data-warn={saglamaTutmuyor ? "true" : undefined}
      aria-describedby={saglamaTutmuyor ? id("barkod-uyari") : undefined}
      onChange={(e) => {
        setBarkod(e.target.value);
        setOkutmaBilgisi(null);
      }}
      className={okuyucu ? "min-w-0 flex-1" : undefined}
      data-alan="barkod"
      data-barkod-yok=""
    />
  );
  const degisti = () => {
    setKaydedildi(false);
    setYazildi(true);
  };
  // Formun açıldığı fiyat (alandaki yazımıyla): ondan ucuz bir fiyat yazıldıysa ve liste fiyatı boşsa eski fiyat önerilir.
  // Satış birimi de değiştiyse önerilmez: eski fiyat başka birimin fiyatıdır
  const eskiAlan = fiyatAlani(urun?.fiyat, kesir);
  const eskiFiyat = fiyatOku(eskiAlan, kesir);
  const yeniFiyat = fiyatOku(fiyat, kesir);
  const eskiOnerilir = birim === urun?.satisBirimi && eskiFiyat !== null && !liste.trim() && yeniFiyat !== null && yeniFiyat > 0 && yeniFiyat < eskiFiyat;
  const birimSec = (b: string) => {
    setBirim(b);
    // Önerinin yazdığı fiyat önceki birimindir: birimle birlikte kalkar, elle yazılan kalır
    if (oneriYazdi.current) setListe("");
    oneriYazdi.current = false;
  };
  /** Yazı kutusunda Enter formu göndermez: yalnız Kaydet düğmesi kaydeder (okutmanın son eki ya da yanlış tuş kaydetmez) */
  const enterleGonderme = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const el = e.target;
    if (el instanceof HTMLInputElement && el.type !== "checkbox" && el.type !== "submit" && el.type !== "button") e.preventDefault();
  };

  const tutarAlani = (metin: string, alan: string): number | null | { hata: string } => {
    const v = fiyatOku(metin, kesir);
    if (v != null && Number.isNaN(v)) return { hata: m.tutarHatasi(alan, currency, kesir) };
    return v;
  };

  const kaydet = async () => {
    setHata(yeniDeneme);
    setKaydedildi(false);
    setEksikAlan(null);
    const eksik = (metin: string) => setEksikAlan(metin);
    const f = tutarAlani(fiyat, m.fiyat);
    const l = tutarAlani(liste, m.listeFiyati);
    const a = maliyet ? tutarAlani(alis, m.alisMaliyeti) : null;
    for (const x of [f, l, a]) if (x && typeof x === "object") return eksik(x.hata);
    if (!ad.trim() || f == null) return eksik(m.zorunlu);
    const yeniEsik = azEsigiOku(esik);
    if (yeniEsik !== null && !(yeniEsik <= URUN_AZ_ESIGI_EN_COK)) return eksik(hataMetni(AZ_ESIGI_HATASI, dil));
    const alanlar: Record<string, unknown> = {
      ad,
      barkod: barkod.trim() || null,
      sku: sku.trim() || null,
      grupKodu: grup.trim() || null,
      nitelikler: nitelikler.filter((n) => n.name.trim() || n.value.trim()).map((n) => ({ name: n.name, value: n.value })),
      kategoriYolu: kategori.trim() || null,
      satisBirimi: birim,
      fiyat: f,
      listeFiyati: l,
      aktif,
      vergiKodu: vergiKodu.trim() || null,
    };
    // KRA alanları yalnız Kenya'da gider; Türkiye'de anahtar hiç yok (null da değil): sunucu kayıtlı değeri yerinde bırakır
    if (vergi.kra) {
      alanlar.menseUlke = mense.trim() || null;
      alanlar.ambalajBirimi = ambalaj.trim() || null;
      alanlar.miktarBirimi = miktar.trim() || null;
      alanlar.siniflandirmaKodu = sinif.trim() || null;
    }
    // Alış maliyeti yalnız yöneticinin formundan gider (müdürün isteğinde anahtar yok)
    if (maliyet) alanlar.alisMaliyeti = a;
    const esikDegisti = yeniEsik !== esikOnce;
    if (esikDegisti) alanlar.azEsigi = yeniEsik;
    setBekliyor(true);
    try {
      const r = await eylemSonucu(() => magazaUrunuKaydet(subeId, { id: urun?.id ?? null, rev, ...(esikDegisti ? { azEsigiOnce: esikOnce } : {}), alanlar }), "kayit");
      if (!r.ok) {
        const degisti = "kod" in r && r.kod === "degisti";
        setHata(denemeHatasi({ metin: degisti ? m.degisti : hataMetni("metin" in r ? r.metin : r.error, dil), degisti }));
        return;
      }
      setHata(null);
      eslesmeyiBirak(r.id, r.eslesme);
      if (!urun) {
        if (fiyatOku(fiyat, kesir) !== 0) eklendiyiBirak(r.id);
        onEklendi?.();
        router.push(urunYolu(r.id));
        return;
      }
      setRev(r.rev);
      setEsikOnce(yeniEsik);
      oneriYazdi.current = false;
      setYazildi(false);
      setKaydedildi(true);
      router.refresh();
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-5"
      lang={dil}
      data-urun-formu={urun ? "duzenle" : "yeni"}
      onSubmit={(e) => {
        e.preventDefault();
        void kaydet();
      }}
      onChange={degisti}
      onKeyDown={enterleGonderme}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={m.ad} htmlFor={id("ad")} className="sm:col-span-2">
          <Input id={id("ad")} name="ad" value={ad} maxLength={200} required autoComplete="off" onChange={(e) => setAd(e.target.value)} data-alan="ad" />
        </Field>
        <Field label={m.barkod} htmlFor={id("barkod")}>
          {okuyucu ? (
            <div className="flex items-center gap-2">
              {barkodAlani}
              <KameraDugmesi dil={dil} ad={bm.kameraBarkodAlani} tekrarSustur={false} onOkut={kameradan} onHata={okunamadi} yenileme={{ onay: true, once: taslagiSakla }} className="h-11 min-w-11" />
            </div>
          ) : (
            barkodAlani
          )}
          {okutmaBilgisi ? (
            <p className={okutmaBilgisi.hata ? "text-xs text-bad" : "text-xs text-ink-soft"} role="status" data-okutma-bilgisi={okutmaBilgisi.hata ? "hata" : "barkod"}>
              {okutmaBilgisi.metin}
            </p>
          ) : null}
          {saglamaTutmuyor ? (
            <p id={id("barkod-uyari")} className="text-xs text-warn" data-barkod-uyarisi="">
              {m.barkodSaglama(barkodNorm!)}
            </p>
          ) : null}
        </Field>
        <Field label={m.sku} htmlFor={id("sku")}>
          <Input id={id("sku")} name="sku" value={sku} autoComplete="off" onChange={(e) => setSku(e.target.value)} data-alan="sku" />
        </Field>
        <Field label={m.grupKodu} htmlFor={id("grup")} hint={m.grupIpucu}>
          <Input id={id("grup")} name="grupKodu" value={grup} autoComplete="off" onChange={(e) => setGrup(e.target.value)} data-alan="grupKodu" />
        </Field>
        <Field label={m.kategoriYolu} htmlFor={id("kategori")} hint={m.kategoriIpucu}>
          <Input id={id("kategori")} name="kategoriYolu" value={kategori} list={id("kategoriler")} autoComplete="off" onChange={(e) => setKategori(e.target.value)} data-alan="kategoriYolu" />
          <datalist id={id("kategoriler")}>
            {kategoriOnerileri.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </Field>
      </div>

      <fieldset className="flex flex-col gap-2" data-nitelikler-alani="">
        <legend className="text-[13px] font-medium text-ink-soft">{m.nitelikler}</legend>
        <p className="text-xs text-ink-mute">{m.nitelikIpucu}</p>
        {nitelikler.map((n, i) => (
          <div key={n.k} className="flex items-end gap-2" data-nitelik-satiri={i}>
            <label className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-xs text-ink-mute">{m.nitelikAdi}</span>
              <Input
                ref={i === nitelikler.length - 1 ? sonNitelikAdi : undefined}
                value={n.name}
                maxLength={30}
                autoComplete="off"
                placeholder={m.nitelikOrnegi}
                onChange={(e) => setNitelikler((l) => l.map((x) => (x.k === n.k ? { ...x, name: e.target.value } : x)))}
                data-nitelik-adi={i}
              />
            </label>
            <label className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-xs text-ink-mute">{m.nitelikDegeri}</span>
              <Input
                value={n.value}
                maxLength={60}
                autoComplete="off"
                onChange={(e) => setNitelikler((l) => l.map((x) => (x.k === n.k ? { ...x, value: e.target.value } : x)))}
                data-nitelik-degeri={i}
              />
            </label>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0"
              aria-label={m.nitelikKaldir(i + 1)}
              onClick={() => {
                nitelikDegisti.current = true;
                setNitelikler((l) => l.filter((x) => x.k !== n.k));
                degisti();
              }}
              data-nitelik-kaldir={i}
            >
              <Trash2 size={16} aria-hidden="true" />
            </Button>
          </div>
        ))}
        {nitelikler.length < NITELIK_EN_COK ? (
          <div>
            <Button
              ref={nitelikEkleDugmesi}
              type="button"
              variant="secondary"
              size="lg"
              onClick={() => {
                nitelikDegisti.current = true;
                setNitelikler((l) => [...l, yeniSatir()]);
                degisti();
              }}
              data-nitelik-ekle=""
            >
              <Plus size={16} aria-hidden="true" />
              {m.nitelikEkle}
            </Button>
          </div>
        ) : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={`${m.fiyat} (${currency})`}
          htmlFor={id("fiyat")}
          hint={
            fiyatOku(fiyat, kesir) === 0 ? (
              <Uyari ton="warn">
                <span data-fiyat-sifir="">{m.fiyatSifir}</span>
              </Uyari>
            ) : undefined
          }
        >
          <Input id={id("fiyat")} name="fiyat" value={fiyat} inputMode="decimal" required autoComplete="off" onChange={(e) => setFiyat(e.target.value)} className="tabular" data-alan="fiyat" />
        </Field>
        <Field label={`${m.listeFiyati} (${currency})`} htmlFor={id("liste")} hint={m.listeIpucu}>
          <Input
            ref={listeKutusu}
            id={id("liste")}
            name="listeFiyati"
            value={liste}
            inputMode="decimal"
            autoComplete="off"
            onChange={(e) => {
              oneriYazdi.current = false;
              setListe(e.target.value);
            }}
            className="tabular"
            data-alan="listeFiyati"
          />
          {eskiOnerilir ? (
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="h-auto min-h-11 max-w-full self-start py-2 text-left whitespace-normal"
              onClick={() => {
                setListe(eskiAlan);
                oneriYazdi.current = true;
                degisti();
                // Düğme birazdan kalkar: odak dolan alana geçer
                listeKutusu.current?.focus();
              }}
              data-eski-fiyati-goster=""
            >
              {m.eskiFiyatiGoster(fiyatMetni(eskiFiyat, currency, yerel))}
            </Button>
          ) : null}
        </Field>
        {maliyet ? (
          <Field label={`${m.alisMaliyeti} (${currency})`} htmlFor={id("alis")} hint={m.maliyetIpucu}>
            <Input id={id("alis")} name="alisMaliyeti" value={alis} inputMode="decimal" autoComplete="off" onChange={(e) => setAlis(e.target.value)} className="tabular" data-alan="alisMaliyeti" />
          </Field>
        ) : null}
        {vergi.kodlu ? null : (
          <Field
            label={m.kdv.alan}
            htmlFor={id("vergi")}
            hint={
              vergi.varsayilan === null ? (
                <Uyari ton="warn">
                  <span data-kdv-alan-secilmedi="">{m.kdv.secilmediAlan}</span>
                </Uyari>
              ) : (
                m.kdv.alanIpucu
              )
            }
          >
            {kdvSecimi}
          </Field>
        )}
        <Field label={m.satisBirimi} htmlFor={id("birim")}>
          <Select id={id("birim")} name="satisBirimi" value={birim} onChange={(e) => birimSec(e.target.value)} data-alan="satisBirimi">
            {SATIS_BIRIMLERI.map((b) => (
              <option key={b} value={b}>
                {birimAdi(b, dil)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={m.azEsigi} htmlFor={id("esik")} hint={m.azEsigiIpucu(String(azVarsayilan))}>
          <Input id={id("esik")} name="azEsigi" value={esik} inputMode="numeric" maxLength={4} autoComplete="off" placeholder={String(azVarsayilan)} onChange={(e) => setEsik(e.target.value)} className="tabular" data-alan="azEsigi" />
        </Field>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 self-end sm:col-span-2">
          <input type="checkbox" className="size-5 cursor-pointer accent-accent" checked={aktif} onChange={(e) => setAktif(e.target.checked)} data-alan="aktif" />
          <span className="flex flex-col">
            <span className="text-sm font-medium text-ink">{m.satista}</span>
            <span className="text-xs text-ink-mute">{m.satistaIpucu}</span>
          </span>
        </label>
      </div>

      {vergi.kra || vergi.kodlu ? (
        <details className="group rounded-card ring-1 ring-line" open={kraDolu || undefined} data-kra="">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-card px-4 py-2 text-sm font-medium text-ink hover:bg-sunken">
            <span className="flex flex-col">
              <span>{m.kra}</span>
              <span className="text-xs font-normal text-ink-mute">{m.kraIpucu}</span>
            </span>
            <ChevronDown size={18} className="shrink-0 text-ink-mute transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="grid gap-4 px-4 pt-2 pb-4 sm:grid-cols-2">
            {vergi.kodlu ? (
              <Field label={m.vergiKodu} htmlFor={id("vergi")}>
                {kdvSecimi}
              </Field>
            ) : null}
            {vergi.kra ? (
              <>
                <Field label={m.menseUlke} htmlFor={id("mense")}>
                  {/* dil-sabit: ülke kodu örneği */}
                  <Input id={id("mense")} name="menseUlke" value={mense} maxLength={2} autoComplete="off" placeholder="KE" onChange={(e) => setMense(e.target.value)} data-alan="menseUlke" />
                </Field>
                <Field label={m.ambalajBirimi} htmlFor={id("ambalaj")}>
                  <Input id={id("ambalaj")} name="ambalajBirimi" value={ambalaj} maxLength={5} autoComplete="off" onChange={(e) => setAmbalaj(e.target.value)} data-alan="ambalajBirimi" />
                </Field>
                <Field label={m.miktarBirimi} htmlFor={id("miktar")}>
                  <Input id={id("miktar")} name="miktarBirimi" value={miktar} maxLength={5} autoComplete="off" onChange={(e) => setMiktar(e.target.value)} data-alan="miktarBirimi" />
                </Field>
                <Field label={m.siniflandirmaKodu} htmlFor={id("sinif")} className="sm:col-span-2">
                  <Input id={id("sinif")} name="siniflandirmaKodu" value={sinif} maxLength={20} autoComplete="off" onChange={(e) => setSinif(e.target.value)} data-alan="siniflandirmaKodu" />
                </Field>
              </>
            ) : null}
          </div>
        </details>
      ) : null}

      {hata ? (
        <Uyari ton="bad" alert>
          {hata.metin}
        </Uyari>
      ) : null}
      {/* Yeni ürünün yanıtı gelmedi: sayfayı yenilemek boş form getirir, ürün listede aranır */}
      {!urun && hata && uyariOku(hata.metin) && !sonucuKesin(hata.metin) ? (
        <Link href={MAGAZA_URUNLER_YOLU} className="inline-flex min-h-11 items-center self-start text-sm font-medium text-accent-ink underline underline-offset-2" data-listeye-bakin="">
          {m.listeyeBakin}
        </Link>
      ) : null}
      {eksikAlan ? (
        <Uyari ton="bad" alert>
          {eksikAlan}
        </Uyari>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        {hata?.degisti ? (
          <Button ref={kaydetDugmesi} type="button" variant="primary" size="lg" onClick={() => window.location.reload()} data-yeniden-yukle="">
            <RotateCw size={16} aria-hidden="true" />
            {m.yenidenYukle}
          </Button>
        ) : (
          <Button ref={kaydetDugmesi} type="submit" variant="primary" size="lg" disabled={bekliyor} data-urun-kaydet="">
            {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
            {bekliyor ? m.kaydediliyor : m.kaydet}
          </Button>
        )}
        {kaydedildi ? (
          <span className="text-sm text-good" role="status" data-kaydedildi="">
            {m.kaydedildi}
          </span>
        ) : null}
      </div>
      {kaydedildi && fiyatOku(fiyat, kesir) !== 0 ? (
        <p className="text-sm text-ink-mute" data-kasaya-suresi="">
          {m.kasayaSuresi}
        </p>
      ) : null}
    </form>
  );
}
