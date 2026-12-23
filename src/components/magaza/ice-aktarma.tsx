"use client";

import { Download, FileSpreadsheet, Loader2, RotateCcw, Upload } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { eslesmeMetinleri } from "@/lib/perakende/eslesme-metin";
import type {
  AktarmaDetayi,
  AktarmaDurumu,
  AktarmaOzeti,
  DegisiklikSatiri,
  GeriAlmaOnizleme,
  IceSayilar,
  IceSorun,
} from "@/lib/perakende/ice-aktarma";
import { TEDARIKCI_BICIMLERI } from "@/lib/perakende/ice-aktarma-dokum";
import { ICE_DOSYA_EN_COK } from "@/lib/perakende/ice-aktarma-dosya";
import { alanDegeriMetni, alanEtiketi, alanKirilimiMetni, iceAktarmaMetinleri, iceSorunMetni, iceYerel, sutunAdi } from "@/lib/perakende/ice-aktarma-metin";
import { MAGAZA_ICE_AKTAR_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { anMetni } from "@/lib/perakende/urun-ekrani";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import {
  magazaIceAktarmaDosyasi,
  magazaIceAktarmaGeriAl,
  magazaIceAktarmaGeriAlOnizle,
  magazaIceAktarmaOnizle,
  magazaIceAktarmaUygula,
  magazaIceAktarmaYenidenOnizle,
} from "@/server/actions/magaza-ice-aktarma";

import { useHataMetni } from "./hata-metni";
import { genelMetin, Uyari } from "./sayim-bitir";

/*
 * Ürünleri toplu içe aktarma ekranı (KP-21; docs/PERAKENDE-KATALOG.md §10): kataloğu indir → dosya seç → önizleme (sayaçlar,
 * uygulanmayacak satırlar, uyarılar, değişiklikler) → onay → uygula → sonuç ve geri alma; altta son içe aktarmalar. Kurallar ve
 * dosya yazımı sunucuda; dosyalar eylemden base64 gelir (bu bileşen dosya yazıcısını istemciye taşımaz). Metinler şubenin
 * dilinde, fiyatlar şubenin para biriminde. Uygulama ya da geri alma bitince sayfa `?aktarma=<id>` ile yenilenir ve ekran
 * sunucunun okuduğu durumla yeniden kurulur (sayfa `key` verir). Önizleme adresi sunucuya gitmeden yazar (`adresYaz`): bileşen
 * yerinde kalır, seçilen dosya kaybolmaz.
 */

const XLSX_TURU = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** Uzun metinli düğme dar ekranda satıra sığar: metin kırılır, yükseklik en az 44 px (src/components/magaza/urun-listesi.tsx kalıbı) */
const UZUN = "h-auto max-w-full min-h-11 py-2 text-left whitespace-normal";

/** Ekranın gösterdiği aktarma: taze önizleme ya da `?aktarma=` ile açılan kayıt */
interface Gorunum {
  aktarmaId: number;
  durum: AktarmaDurumu;
  /** Yalnız taslakta (uygulamak için) */
  planOzeti: string | null;
  dosyaAdi: string;
  sayilar: IceSayilar;
  dosyaNotlari: IceSorun[];
  hatalar: IceSorun[];
  uyarilar: IceSorun[];
  degisiklikler: DegisiklikSatiri[];
  oncekiUygulama: { at: string; kisi: string } | null;
  geriAlinabilir: boolean;
  raporVar: boolean;
  geriAlan: { at: string; kisi: string } | null;
}

const gorunumOf = (d: AktarmaDetayi): Gorunum => ({
  aktarmaId: d.id,
  durum: d.durum,
  planOzeti: d.planOzeti,
  dosyaAdi: d.dosyaAdi,
  sayilar: d.sayilar,
  dosyaNotlari: d.dosyaNotlari,
  hatalar: d.hatalar,
  uyarilar: d.uyarilar,
  degisiklikler: d.degisiklikler,
  oncekiUygulama: d.oncekiUygulama,
  geriAlinabilir: d.geriAlinabilir,
  raporVar: d.raporVar,
  geriAlan: d.geriAlan,
});

type Bekliyor = null | "oku" | "uygula" | "geri" | "indir";

export interface IceAktarmaProps {
  subeId: string;
  dil: SubeDili;
  yerel: string;
  currency: string;
  /** Şubenin ülkesi (branches.country; yoksa Türkiye sayılır, ulkeOf gibi): Türkiye'de vergi sütunu "KDV oranı", değeri "%20" */
  country: string | null;
  saatDilimi: string;
  /** Kişi alış maliyetini görür mü (yönetici): ekranda maliyet sütunu ve sayısı yalnız onda */
  maliyet: boolean;
  gecmis: AktarmaOzeti[];
  /** `?aktarma=<id>` ile açılan aktarma (başkasının taslağı ve bilinmeyen kimlik null) */
  secili: AktarmaDetayi | null;
}

export function IceAktarma({ subeId, dil, yerel, currency, country, saatDilimi, gecmis, secili }: IceAktarmaProps) {
  const hataMetni = useHataMetni();
  const m = iceAktarmaMetinleri(dil);
  const router = useRouter();
  const sayi = (n: number) => n.toLocaleString(iceYerel(dil));
  const an = (iso: string) => anMetni(iso, yerel, saatDilimi);

  const input = useRef<HTMLInputElement>(null);
  const hataKutusu = useRef<HTMLDivElement>(null);
  const [gorunum, setGorunum] = useState<Gorunum | null>(secili ? gorunumOf(secili) : null);
  const [dosyaHatalari, setDosyaHatalari] = useState<IceSorun[] | null>(null);
  const [hata, setHata] = useState<{ metin: string; degisti?: boolean } | null>(null);
  const [bekliyor, setBekliyor] = useState<Bekliyor>(null);
  const [onay, setOnay] = useState(false);
  const [geri, setGeri] = useState<GeriAlmaOnizleme | null>(null);
  const [duyuru, setDuyuru] = useState<string | null>(null);

  // Uygulama ve geri alma sürerken sayfadan çıkış sorulur
  useEffect(() => {
    if (bekliyor !== "uygula" && bekliyor !== "geri") return;
    const uyar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = m.cikisUyarisi;
    };
    window.addEventListener("beforeunload", uyar);
    return () => window.removeEventListener("beforeunload", uyar);
  }, [bekliyor, m.cikisUyarisi]);

  // Hata görünür alana gelir, odak "Yeniden önizle"ye (yoksa hata kutusuna) geçer: uygulama ve geri alma sayfanın altından
  // çağrılır, hata ise önizlemenin üstünde çizilir (telefonda binlerce piksel yukarıda)
  useEffect(() => {
    const kutu = hataKutusu.current;
    if (!hata || !kutu) return;
    kutu.scrollIntoView({ block: "center" });
    (kutu.querySelector<HTMLButtonElement>("[data-ice-yeniden-onizle]") ?? kutu).focus({ preventScroll: true });
  }, [hata]);

  /** Eylemin atılan hatası (ağ kesildi, panel güncellendi): Next'in kendi hataları geri atılır, ekran şubenin dilinde yazar */
  const atilan = (e: unknown) => {
    unstable_rethrow(e);
    setHata({ metin: genelMetin(dil) });
  };

  /**
   * Adres ekrandaki aktarmayı gösterir (`?aktarma=<id>`; aktarma yoksa yalın yol). `history.replaceState`'i Next yönlendiricisi
   * izler ama sunucu yeniden çizmez: `key` değişmez, bileşen ve seçilen dosya yerinde kalır. Uygulamanın yenilemesi de bu
   * adresle çizer (sayfa sonucu hemen gösterir)
   */
  const adresYaz = (id: number | null) => {
    const yol = id === null ? MAGAZA_ICE_AKTAR_YOLU : `${MAGAZA_ICE_AKTAR_YOLU}?aktarma=${id}`;
    if (`${window.location.pathname}${window.location.search}` !== yol) window.history.replaceState(null, "", yol);
  };

  /** Sayfayı aktarmanın sonucuyla yeniler (sunucu durumu yeniden okunur) */
  const sonucaGit = (id: number) => {
    router.replace(`${MAGAZA_ICE_AKTAR_YOLU}?aktarma=${id}`, { scroll: false });
    router.refresh();
  };

  const sifirla = () => {
    setGorunum(null);
    setDosyaHatalari(null);
    setDuyuru(null);
    if (input.current) input.current.value = "";
    adresYaz(null);
  };

  const indir = async (tur: "katalog" | "hatalar" | "rapor", aktarmaId: number | null) => {
    if (bekliyor) return;
    setBekliyor("indir");
    setHata(null);
    try {
      const r = await magazaIceAktarmaDosyasi(subeId, tur, aktarmaId);
      if (!r.ok) {
        setHata({ metin: hataMetni(r.metin, dil) });
        return;
      }
      const ikili = atob(r.deger.base64);
      const bayt = new Uint8Array(ikili.length);
      for (let i = 0; i < ikili.length; i++) bayt[i] = ikili.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bayt], { type: XLSX_TURU }));
      const a = document.createElement("a");
      a.href = url;
      a.download = r.deger.ad;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      atilan(e);
    } finally {
      setBekliyor(null);
    }
  };

  const onizlemeAl = (r: Awaited<ReturnType<typeof magazaIceAktarmaOnizle>>) => {
    if (!r.ok) {
      if (r.kod === "suresi_doldu") sifirla();
      setHata({ metin: hataMetni(r.metin, dil) });
      return;
    }
    const d = r.deger;
    if (d.tur === "dosya_hatasi") {
      setGorunum(null);
      setDosyaHatalari(d.hatalar);
      adresYaz(null);
      return;
    }
    setDosyaHatalari(null);
    adresYaz(d.aktarmaId);
    setGorunum({
      aktarmaId: d.aktarmaId,
      durum: "taslak",
      planOzeti: d.planOzeti,
      dosyaAdi: d.dosyaAdi,
      sayilar: d.sayilar,
      dosyaNotlari: d.dosyaNotlari,
      hatalar: d.hatalar,
      uyarilar: d.uyarilar,
      degisiklikler: d.degisiklikler,
      oncekiUygulama: d.oncekiUygulama,
      geriAlinabilir: false,
      raporVar: true,
      geriAlan: null,
    });
  };

  const dosyaSecildi = async (f: File | undefined) => {
    if (!f || bekliyor) return;
    setHata(null);
    setDuyuru(null);
    setGorunum(null);
    setDosyaHatalari(null);
    adresYaz(null);
    if (f.size > ICE_DOSYA_EN_COK) {
      setHata({ metin: m.cokBuyuk });
      if (input.current) input.current.value = "";
      return;
    }
    const fd = new FormData();
    fd.set("dosya", f);
    setBekliyor("oku");
    try {
      onizlemeAl(await magazaIceAktarmaOnizle(subeId, fd));
    } catch (e) {
      atilan(e);
    } finally {
      setBekliyor(null);
      if (input.current) input.current.value = "";
    }
  };

  const yenidenOnizle = async () => {
    if (!gorunum || bekliyor) return;
    setHata(null);
    setBekliyor("oku");
    try {
      onizlemeAl(await magazaIceAktarmaYenidenOnizle(subeId, gorunum.aktarmaId));
    } catch (e) {
      atilan(e);
    } finally {
      setBekliyor(null);
    }
  };

  const uygula = async () => {
    if (!gorunum?.planOzeti || bekliyor) return;
    const id = gorunum.aktarmaId;
    setOnay(false);
    setHata(null);
    setBekliyor("uygula");
    try {
      const r = await magazaIceAktarmaUygula(subeId, id, gorunum.planOzeti);
      if (!r.ok) {
        if (r.kod === "suresi_doldu") sifirla();
        setHata({ metin: hataMetni(r.metin, dil), degisti: r.kod === "degisti" });
        return;
      }
      setGorunum({ ...gorunum, durum: "uygulandi", planOzeti: null, sayilar: r.deger.sayilar, geriAlinabilir: false });
      sonucaGit(id);
    } catch (e) {
      // Yanıt yolda kaybolmuş olabilir: uygulama aynı karmayla bir kez yazılır, sayfa sunucunun durumunu gösterir
      atilan(e);
      sonucaGit(id);
    } finally {
      setBekliyor(null);
    }
  };

  const geriAlOnizle = async (id: number) => {
    if (bekliyor) return;
    setHata(null);
    setBekliyor("geri");
    try {
      const r = await magazaIceAktarmaGeriAlOnizle(subeId, id);
      if (!r.ok) setHata({ metin: hataMetni(r.metin, dil) });
      else setGeri(r.deger);
    } catch (e) {
      atilan(e);
    } finally {
      setBekliyor(null);
    }
  };

  const geriAl = async () => {
    if (!geri || bekliyor) return;
    const g = geri;
    setBekliyor("geri");
    setHata(null);
    try {
      const r = await magazaIceAktarmaGeriAl(subeId, g.aktarmaId, g.planOzeti);
      setGeri(null);
      if (!r.ok) {
        setHata({ metin: hataMetni(r.metin, dil) });
        return;
      }
      setDuyuru(m.geriAlindi);
      sonucaGit(g.aktarmaId);
    } catch (e) {
      setGeri(null);
      atilan(e);
      sonucaGit(g.aktarmaId);
    } finally {
      setBekliyor(null);
    }
  };

  const s = gorunum?.sayilar;
  const uygulanacak = s ? s.yeni + s.guncel + s.arsivden : 0;

  return (
    <div className="flex flex-col gap-4" data-ice-aktarma="">
      {/* Adım 1: katalog ve dosya */}
      <section className="flex flex-col gap-4 rounded-card bg-surface p-4 ring-1 ring-line sm:p-6">
        <div className="flex flex-col gap-1">
          <Button variant="outline" size="lg" className={cn(UZUN, "self-start")} onClick={() => indir("katalog", null)} disabled={!!bekliyor} data-ice-katalog-indir="">
            <Download size={18} aria-hidden="true" />
            {m.katalogIndir}
          </Button>
          <p className="text-sm text-ink-mute">{m.katalogIpucu}</p>
        </div>
        <div className="flex flex-col gap-2">
          <input
            ref={input}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => void dosyaSecildi(e.target.files?.[0])}
            data-ice-dosya-input=""
          />
          <Button
            variant="primary"
            size="lg"
            className={cn(UZUN, "w-full justify-center sm:w-auto sm:self-start")}
            onClick={() => input.current?.click()}
            disabled={!!bekliyor}
            aria-busy={bekliyor === "oku"}
            data-ice-dosya-sec=""
          >
            {bekliyor === "oku" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Upload size={18} aria-hidden="true" />}
            {bekliyor === "oku" ? m.okunuyor : m.dosyaSec}
          </Button>
          <p className="text-sm text-ink-soft">{m.kural}</p>
          <p className="text-sm text-ink-mute">{m.dosyaSecIpucu}</p>
          <p className="text-sm text-ink-mute" data-ice-tedarikci="">
            {m.tedarikciDokumleri(TEDARIKCI_BICIMLERI.map((b) => b.ad).join(", "))}
          </p>
        </div>
        {bekliyor === "indir" ? (
          <p role="status" className="text-sm text-ink-mute">
            {m.indiriliyor}
          </p>
        ) : null}
      </section>

      {hata ? (
        <div ref={hataKutusu} tabIndex={-1} className="flex flex-col gap-2 outline-none" data-ice-hata="">
          <Uyari ton="bad" alert>
            {hata.metin}
          </Uyari>
          {hata.degisti && gorunum?.durum === "taslak" ? (
            <Button variant="dark" size="lg" className={cn(UZUN, "self-start")} onClick={yenidenOnizle} disabled={!!bekliyor} data-ice-yeniden-onizle="">
              <RotateCcw size={18} aria-hidden="true" />
              {m.yenidenOnizle}
            </Button>
          ) : null}
        </div>
      ) : null}

      {dosyaHatalari ? (
        <section role="alert" className="flex flex-col gap-2 rounded-card bg-bad-soft p-4" data-ice-dosya-hatasi="">
          <h2 className="text-sm font-semibold text-ink">{m.dosyaHatasi}</h2>
          <ul className="flex flex-col gap-1 text-sm text-ink">
            {dosyaHatalari.map((x, i) => (
              <li key={i} className="[overflow-wrap:anywhere]">
                {iceSorunMetni(x, dil, country)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {duyuru ? (
        <p role="status" className="rounded-card bg-good-soft px-4 py-3 text-sm text-ink">
          {duyuru}
        </p>
      ) : null}

      {gorunum && s ? (
        <section className="flex flex-col gap-4 rounded-card bg-surface p-4 ring-1 ring-line sm:p-6" data-ice-onizleme={gorunum.durum} data-ice-aktarma-id={gorunum.aktarmaId}>
          <h2 className="flex items-start gap-2 text-base font-semibold text-ink [overflow-wrap:anywhere]">
            <FileSpreadsheet size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            {m.onizlemeBaslik(gorunum.dosyaAdi)}
          </h2>

          {gorunum.durum === "uygulandi" ? (
            <div role="status" className="flex flex-col gap-1 rounded-card bg-good-soft px-4 py-3 text-sm text-ink" data-ice-sonuc="">
              <span className="font-semibold">{m.sonucBaslik}</span>
              <span>{m.sonuc(sayi(s.yeni), sayi(s.guncel), sayi(s.arsivden))}</span>
              {eslesmeMetinleri(s.eslesme, dil, "aktarma").map((x) => (
                <span key={x} className="[overflow-wrap:anywhere]" data-eslesme="">
                  {x}
                </span>
              ))}
            </div>
          ) : gorunum.durum === "geri_alindi" ? (
            <div role="status" className="flex flex-col gap-1 rounded-card bg-sunken px-4 py-3 text-sm text-ink" data-ice-geri-alindi="">
              <span className="font-semibold">{m.geriAlindi}</span>
              {gorunum.geriAlan ? <span className="text-ink-mute">{m.geriAlinan(an(gorunum.geriAlan.at), gorunum.geriAlan.kisi)}</span> : null}
            </div>
          ) : null}

          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Sayac ad={m.sayac.yeni} n={s.yeni} anahtar="yeni" sayi={sayi} ton="good" />
            <Sayac ad={m.sayac.guncel} n={s.guncel} anahtar="guncel" sayi={sayi} ton="good" />
            <Sayac ad={m.sayac.arsivden} n={s.arsivden} anahtar="arsivden" sayi={sayi} />
            <Sayac ad={m.sayac.degismeyen} n={s.degismeyen} anahtar="degismeyen" sayi={sayi} />
            <Sayac ad={m.sayac.hatali} n={s.hatali} anahtar="hatali" sayi={sayi} ton={s.hatali ? "bad" : undefined} />
            <Sayac ad={m.sayac.uyarili} n={s.uyarili} anahtar="uyarili" sayi={sayi} ton={s.uyarili ? "warn" : undefined} />
          </ul>

          {alanKirilimiMetni(s.alanlar, dil, country) || s.temizlenen ? (
            <p className="text-sm text-ink-soft [overflow-wrap:anywhere]" data-ice-alanlar="">
              <span className="font-medium text-ink">{m.alanKirilimi}: </span>
              {[alanKirilimiMetni(s.alanlar, dil, country), s.temizlenen ? m.temizlenen(sayi(s.temizlenen)) : ""].filter(Boolean).join(", ")}
            </p>
          ) : null}
          {s.dosyadaOlmayan ? <p className="text-sm text-ink-mute">{m.dosyadaOlmayan(sayi(s.dosyadaOlmayan))}</p> : null}
          {gorunum.oncekiUygulama ? <Uyari ton="warn">{m.oncekiUygulama(an(gorunum.oncekiUygulama.at), gorunum.oncekiUygulama.kisi)}</Uyari> : null}
          {gorunum.dosyaNotlari.length ? (
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold text-ink">{m.dosyaNotlari}</h3>
              <ul className="flex flex-col gap-1 text-sm text-ink-soft">
                {gorunum.dosyaNotlari.map((x, i) => (
                  <li key={i} className="[overflow-wrap:anywhere]" data-ice-dosya-notu={x.kod}>
                    {iceSorunMetni(x, dil, country)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {gorunum.hatalar.length ? (
            <SorunListesi baslik={m.hatalarBaslik} sorunlar={gorunum.hatalar} toplam={s.hatali} dil={dil} country={country} sayi={sayi} veri="hata" />
          ) : null}
          {gorunum.uyarilar.length ? (
            <SorunListesi baslik={m.uyarilarBaslik} sorunlar={gorunum.uyarilar} toplam={s.uyarili} dil={dil} country={country} sayi={sayi} veri="uyari" />
          ) : null}

          {gorunum.degisiklikler.length ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-ink">{m.degisikliklerBaslik}</h3>
              <ul className="flex flex-col gap-2">
                {gorunum.degisiklikler.map((d) => (
                  <Degisiklik key={`${d.satir}-${d.urunId ?? "y"}`} d={d} dil={dil} currency={currency} country={country} yerel={yerel} sayi={sayi} />
                ))}
              </ul>
              {uygulanacak > gorunum.degisiklikler.length ? <p className="text-xs text-ink-mute">{m.ilkler(sayi(gorunum.degisiklikler.length), sayi(uygulanacak))}</p> : null}
            </div>
          ) : null}

          {gorunum.raporVar ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {s.hatali ? (
                <Button variant="outline" size="lg" className={UZUN} onClick={() => indir("hatalar", gorunum.aktarmaId)} disabled={!!bekliyor} data-ice-hatalari-indir="">
                  <Download size={18} aria-hidden="true" />
                  {m.hatalariIndir}
                </Button>
              ) : null}
              <Button variant="outline" size="lg" className={UZUN} onClick={() => indir("rapor", gorunum.aktarmaId)} disabled={!!bekliyor} data-ice-rapor-indir="">
                <Download size={18} aria-hidden="true" />
                {m.raporIndir}
              </Button>
            </div>
          ) : null}

          <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:flex-wrap sm:items-center">
            {gorunum.durum === "taslak" ? (
              uygulanacak > 0 ? (
                <Button variant="primary" size="lg" className={UZUN} onClick={() => setOnay(true)} disabled={!!bekliyor} aria-busy={bekliyor === "uygula"} data-ice-uygula="">
                  {bekliyor === "uygula" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                  {bekliyor === "uygula" ? m.uygulaniyor : m.uygula(sayi(uygulanacak), sayi(s.hatali))}
                </Button>
              ) : (
                <Button variant="primary" size="lg" className={UZUN} disabled data-ice-uygula="" data-ice-uygulanacak-yok="">
                  {m.uygulanacakYok}
                </Button>
              )
            ) : null}
            {gorunum.durum === "uygulandi" && gorunum.geriAlinabilir ? (
              <Button variant="danger" size="lg" className={UZUN} onClick={() => geriAlOnizle(gorunum.aktarmaId)} disabled={!!bekliyor} aria-busy={bekliyor === "geri"} data-ice-geri-al="">
                {bekliyor === "geri" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={18} aria-hidden="true" />}
                {bekliyor === "geri" ? m.geriAliniyor : m.geriAl}
              </Button>
            ) : null}
            {/* Yalnız dosya seçici açılır: gezinme yok (bileşen yeniden kurulursa seçilen dosya kaybolur); ekran ve adres dosya
                seçilince değişir, vazgeçilirse olduğu gibi kalır */}
            <Button
              variant="ghost"
              size="lg"
              onClick={() => {
                if (input.current) input.current.value = "";
                input.current?.click();
              }}
              disabled={!!bekliyor}
              data-ice-baska-dosya=""
            >
              {m.baskaDosya}
            </Button>
          </div>
        </section>
      ) : null}

      <Gecmis gecmis={gecmis} dil={dil} sayi={sayi} an={an} bekliyor={!!bekliyor} onGeriAl={geriAlOnizle} onRapor={(id) => indir("rapor", id)} />

      {gorunum && s ? (
        <Dialog
          open={onay}
          onClose={() => setOnay(false)}
          title={m.onayBaslik}
          description={gorunum.dosyaAdi}
          closeLabel={m.kapat}
          footer={
            <>
              <Button variant="ghost" size="lg" onClick={() => setOnay(false)}>
                {m.vazgec}
              </Button>
              <Button variant="primary" size="lg" onClick={uygula} disabled={!!bekliyor} data-ice-onay="">
                {m.onayDugme}
              </Button>
            </>
          }
        >
          <p className="text-sm text-ink" lang={dil} data-ice-onay-metni="">
            {m.onay({
              yeni: sayi(s.yeni),
              guncel: sayi(s.guncel),
              arsivden: sayi(s.arsivden),
              h: sayi(s.hatali),
              sifir: sayi(s.uyariKodlari.fiyat_sifir ?? 0),
              sicrama: sayi(s.uyariKodlari.fiyat_sicrama ?? 0),
              barkod: sayi(s.uyariKodlari.barkod_degisti ?? 0),
            })}
          </p>
        </Dialog>
      ) : null}

      <Dialog
        open={!!geri}
        onClose={() => bekliyor !== "geri" && setGeri(null)}
        title={m.geriAlBaslik}
        closeLabel={m.kapat}
        footer={
          <>
            <Button variant="ghost" size="lg" onClick={() => setGeri(null)} disabled={bekliyor === "geri"}>
              {m.vazgec}
            </Button>
            <Button variant="danger" size="lg" onClick={geriAl} disabled={!!bekliyor} data-ice-geri-onay="">
              {bekliyor === "geri" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
              {bekliyor === "geri" ? m.geriAliniyor : m.geriAlDugme}
            </Button>
          </>
        }
      >
        {geri ? (
          <div className="flex flex-col gap-3 text-sm text-ink" lang={dil}>
            <p data-ice-geri-metni="">{m.geriAlOnay(sayi(geri.geriDonen), sayi(geri.arsivlenen), sayi(geri.atlanan.degisti + geri.atlanan.cakisma + geri.atlanan.stok))}</p>
            {geri.atlananlar.length ? (
              <div className="flex flex-col gap-1">
                <h3 className="font-semibold">{m.atlananlar}</h3>
                <ul className="flex flex-col gap-1 text-ink-soft">
                  {geri.atlananlar.map((a, i) => (
                    <li key={i} className="[overflow-wrap:anywhere]">
                      {a.ad} · {m.atlamaNedeni[a.neden]}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

function Sayac({ ad, n, anahtar, sayi, ton }: { ad: string; n: number; anahtar: string; sayi: (n: number) => string; ton?: "good" | "bad" | "warn" }) {
  return (
    <li
      className={cn("flex flex-col rounded-card px-3 py-2", ton === "bad" ? "bg-bad-soft" : ton === "warn" ? "bg-warn-soft" : ton === "good" && n ? "bg-good-soft" : "bg-sunken")}
      data-ice-sayac={anahtar}
      data-n={n}
    >
      <span className="text-lg font-semibold text-ink tabular">{sayi(n)}</span>
      <span className="text-xs text-ink-soft">{ad}</span>
    </li>
  );
}

function SorunListesi({
  baslik,
  sorunlar,
  toplam,
  dil,
  country,
  sayi,
  veri,
}: {
  baslik: string;
  sorunlar: IceSorun[];
  toplam: number;
  dil: SubeDili;
  country: string | null;
  sayi: (n: number) => string;
  veri: "hata" | "uyari";
}) {
  const m = iceAktarmaMetinleri(dil);
  const satirlar = new Set(sorunlar.map((x) => x.satir)).size;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-ink">{baslik}</h3>
      <ul className="flex flex-col gap-1.5">
        {sorunlar.map((x, i) => (
          <li
            key={i}
            className={cn("flex flex-col rounded-card px-3 py-2 text-sm", veri === "hata" ? "bg-bad-soft" : "bg-warn-soft")}
            {...(veri === "hata" ? { "data-ice-hata-satiri": x.satir ?? "" } : { "data-ice-uyari-satiri": x.satir ?? "" })}
          >
            <span className="text-xs text-ink-mute [overflow-wrap:anywhere]">
              {[x.satir != null ? m.satir(sayi(x.satir)) : null, x.sutun ? sutunAdi(x.sutun, dil, country) : null, x.deger ? `"${x.deger}"` : null].filter(Boolean).join(" · ")}
            </span>
            <span className="text-ink [overflow-wrap:anywhere]">{iceSorunMetni(x, dil, country)}</span>
          </li>
        ))}
      </ul>
      {toplam > satirlar ? <p className="text-xs text-ink-mute">{m.ilkler(sayi(satirlar), sayi(toplam))}</p> : null}
    </div>
  );
}

function Degisiklik({ d, dil, currency, country, yerel, sayi }: { d: DegisiklikSatiri; dil: SubeDili; currency: string; country: string | null; yerel: string; sayi: (n: number) => string }) {
  const m = iceAktarmaMetinleri(dil);
  const deger = (alan: string, v: unknown) => alanDegeriMetni(alan, v, { dil, currency, country, yerel });
  const alanlar = Object.entries(d.alanlar);
  return (
    <li className="flex flex-col gap-1 rounded-card bg-sunken px-3 py-2 text-sm" data-ice-degisiklik={d.islem}>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-xs text-ink-mute">{m.satir(sayi(d.satir))}</span>
        <span className="font-medium text-ink [overflow-wrap:anywhere]">{d.ad}</span>
        {d.islem === "ekle" ? (
          <Badge tone="green">{m.yeniUrun}</Badge>
        ) : d.islem === "arsivden_al" ? (
          <Badge tone="blue">{m.arsivdenDonecek}</Badge>
        ) : null}
      </span>
      {alanlar.length ? (
        <ul className="flex flex-col gap-0.5">
          {alanlar.map(([alan, [eski, yeni]]) => (
            <li key={alan} className="text-ink-soft [overflow-wrap:anywhere]">
              <span className="text-ink-mute">{alanEtiketi(alan, dil, country)}: </span>
              {deger(alan, eski)} → <strong className="font-semibold text-ink">{deger(alan, yeni)}</strong>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

const DURUM_TONU: Record<AktarmaDurumu, Tone> = { taslak: "gray", uygulandi: "green", geri_alindi: "amber" };

function Gecmis({
  gecmis,
  dil,
  sayi,
  an,
  bekliyor,
  onGeriAl,
  onRapor,
}: {
  gecmis: AktarmaOzeti[];
  dil: SubeDili;
  sayi: (n: number) => string;
  an: (iso: string) => string;
  bekliyor: boolean;
  onGeriAl: (id: number) => void;
  onRapor: (id: number) => void;
}): ReactNode {
  const m = iceAktarmaMetinleri(dil);
  return (
    <section className="flex flex-col gap-2 rounded-card bg-surface p-4 ring-1 ring-line sm:p-6" data-ice-gecmis={gecmis.length}>
      <h2 className="text-sm font-semibold text-ink">{m.gecmis}</h2>
      {gecmis.length === 0 ? (
        <p className="text-sm text-ink-mute">{m.gecmisBos}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {gecmis.map((g) => (
            <li key={g.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between" data-ice-gecmis-satiri={g.durum}>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={DURUM_TONU[g.durum]} dot>
                    {m.durum[g.durum]}
                  </Badge>
                  <span className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{g.dosyaAdi}</span>
                </span>
                <span className="text-xs text-ink-mute">{[g.kisi, an(g.at)].filter(Boolean).join(" · ")}</span>
                <span className="text-xs text-ink-soft tabular">{m.gecmisSayilari(sayi(g.sayilar.yeni), sayi(g.sayilar.guncel + g.sayilar.arsivden), sayi(g.sayilar.hatali))}</span>
              </span>
              <span className="flex flex-wrap gap-2">
                <Link href={`${MAGAZA_ICE_AKTAR_YOLU}?aktarma=${g.id}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 text-sm font-medium text-ink ring-1 ring-line hover:bg-sunken" data-ice-gecmis-ac="">
                  {m.ac}
                </Link>
                {g.raporVar ? (
                  <Button variant="ghost" size="lg" onClick={() => onRapor(g.id)} disabled={bekliyor} aria-label={`${m.raporIndir}: ${g.dosyaAdi}`}>
                    <Download size={18} aria-hidden="true" />
                  </Button>
                ) : null}
                {g.geriAlinabilir ? (
                  <Button variant="outline" size="lg" onClick={() => onGeriAl(g.id)} disabled={bekliyor} data-ice-gecmis-geri-al="">
                    <RotateCcw size={18} aria-hidden="true" />
                    {m.geriAlDugme}
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
