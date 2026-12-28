"use client";

import { Download, FileSpreadsheet, Loader2, RotateCcw, Upload } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { actionErrorText } from "@/components/ui/action-error";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ICE_DOSYA_EN_COK } from "@/lib/perakende/ice-aktarma-dosya";
import { belgeYolu } from "@/lib/perakende/magaza-ekranlari";
import {
  sayimDosyaSablonu,
  type DosyaBelgesi,
  type SatirDurumu,
  type SayimDosyaHataKodu,
  type SayimDosyaOnizlemesi,
  type SayimDosyaSatiri,
  type SayimDosyaSonucu,
  type SayimDosyaSorunu,
  type SayimDosyasi,
} from "@/lib/perakende/sayim-dosya";
import { sayimDosyaMetinleri, sayimDosyaSorunMetni, sayimDosyaYereli } from "@/lib/perakende/sayim-dosya-metin";
import { anMetni } from "@/lib/perakende/urun-ekrani";
import type { SubeDili } from "@/lib/sube-tipi";
import { cevrimdisi } from "@/lib/uyari/siniflandir";
import { denemeHatasi, denemeOldu, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { magazaMalKabulDosyalari, magazaMalKabulDosyasiniGeriAl, magazaMalKabulDosyasiOnizle, magazaMalKabulDosyasiYukle } from "@/server/actions/magaza-mal-kabul-dosya";
import { magazaSayimDosyalari, magazaSayimDosyasiniGeriAl, magazaSayimDosyasiOnizle, magazaSayimDosyasiYukle } from "@/server/actions/magaza-sayim-dosya";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";

/*
 * Dosyadan açılış sayımı ekranı (KP-48c; docs/MAGAZA-STOK.md › Dosyadan açılış sayımı). Düzen KP-21'in içe aktarma ekranıdır
 * (src/components/magaza/ice-aktarma.tsx): şablonu indir → dosya seç → önizleme (sayaçlar, anların aralığı, önce sorunlu
 * satırlar; ilk 200 satır, "Show more" ile devamı) → gerekirse "sorunlu satırları atla" → yükle → sonuç; altta bu sayıma
 * yüklenmiş dosyalar ve "Undo this file" (onay penceresiyle). Kurallar ve yazım sunucuda: önizleme hiçbir şey yazmaz, yükleme
 * aynı dosyayı ve önizlemenin özetini yeniden gönderir (sayım ya da dosya arada değiştiyse "Preview again"). Dosyanın baytları
 * seçilince belleğe alınır: yükleme önizlenen baytları gönderir (dosya diskte sonradan değişse de tarayıcı isteği düşürmez).
 * Yazımdan sonraki okuma (liste, geri almadan sonraki önizleme) düşerse başarı yerinde kalır, listede ikincil bir not çıkar. Kör
 * sayım: ekran yalnız dosyanın satırını, adedini ve anını bilir. Metinler şubenin dilinde, anlar şubenin saat diliminde.
 *
 * Mal kabule dosyadan ekleme (`tur` "mal_kabul"; docs/MAGAZA-STOK.md › Mal kabule dosyadan ekleme) aynı ekrandır: eylemleri ve
 * cümleleri kendinin, dosyada sayım zamanı yok; katalogda olmayan barkodların sayısı ve aynı dosyanın önceden (bu belgeye ya da
 * başka mal kabule) eklendiği uyarı olarak çizilir.
 */

/** Önizlemede bir kerede çizilen satır (3.500 satırlık dosya sayfayı kilitlemez) */
export const SAYIM_DOSYA_SAYFA = 200;
/** Uzun metinli düğme dar ekranda satıra sığar: metin kırılır, yükseklik en az 44 px (KP-21'in kalıbı) */
const UZUN = "h-auto max-w-full min-h-11 py-2 text-left whitespace-normal";
/** Satırın zemini ve rozeti durumuna göre */
const SATIR_ZEMINI: Record<SatirDurumu, string> = { hata: "bg-bad-soft", uyari: "bg-warn-soft", gecerli: "bg-sunken" };
const DURUM_TONU: Record<SatirDurumu, Tone> = { hata: "red", uyari: "amber", gecerli: "green" };

type Bekliyor = null | "oku" | "yukle" | "geri" | "liste";
type EylemHatasi = { ok: false; kod: SayimDosyaHataKodu; metin: string };

export interface SayimDosyaEkraniProps {
  /** Dosyanın eklendiği belge (varsayılan açılış sayımı) */
  tur?: DosyaBelgesi;
  subeId: string;
  belgeId: number;
  dil: SubeDili;
  yerel: string;
  saatDilimi: string;
  /** Sayım sürüyor mu: yükleme ve geri alma yalnız o zaman (sunucu da denetler) */
  acik: boolean;
  dosyalar: SayimDosyasi[];
}

export function SayimDosyaEkrani({ tur = "sayim", subeId, belgeId, dil, yerel, saatDilimi, acik: ilkAcik, dosyalar: ilkDosyalar }: SayimDosyaEkraniProps) {
  const hataMetni = useHataMetni();
  const m = sayimDosyaMetinleri(dil, tur).ekran;
  const malKabul = tur === "mal_kabul";
  const sayi = (n: number) => n.toLocaleString(sayimDosyaYereli(dil));
  const an = (iso: string) => anMetni(iso, yerel, saatDilimi);
  const belgeYeri = belgeYolu(tur, belgeId);

  const input = useRef<HTMLInputElement>(null);
  const hataKutusu = useRef<HTMLDivElement>(null);
  const sonucKutusu = useRef<HTMLDivElement>(null);
  /** Çift tıklamaya karşı: durum yeniden çizilmeden ikinci istek gitmez */
  const mesgul = useRef(false);
  const [secilen, setSecilen] = useState<File | null>(null);
  const [onizleme, setOnizleme] = useState<SayimDosyaOnizlemesi | null>(null);
  const [dosyaHatasi, setDosyaHatasi] = useState<{ dosyaAdi: string; hatalar: SayimDosyaSorunu[] } | null>(null);
  /** `yenidenSec`: dosya okunamadı (diskte değişti): hatanın yanında dosya seçme düğmesi. `is`: "yukle" (seçili dosya) ya da geri alınan dosya */
  const [hata, setHata] = useState<{ metin: string; kod: SayimDosyaHataKodu; yenidenSec?: boolean; is?: string } | null>(null);
  const [bekliyor, setBekliyor] = useState<Bekliyor>(null);
  const [atla, setAtla] = useState(false);
  const [gosterilen, setGosterilen] = useState(SAYIM_DOSYA_SAYFA);
  const [sonuc, setSonuc] = useState<SayimDosyaSonucu | null>(null);
  const [dosyalar, setDosyalar] = useState(ilkDosyalar);
  /** Liste yazımdan sonra yenilenemedi (ekrandaki liste eski olabilir) */
  const [listeBayat, setListeBayat] = useState(false);
  const [geri, setGeri] = useState<SayimDosyasi | null>(null);
  const [duyuru, setDuyuru] = useState<string | null>(null);
  const [acik, setAcik] = useState(ilkAcik);

  // Yükleme ve geri alma sürerken sayfadan çıkış sorulur
  useEffect(() => {
    if (bekliyor !== "yukle" && bekliyor !== "geri") return;
    const uyar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = m.cikisUyarisi;
    };
    window.addEventListener("beforeunload", uyar);
    return () => window.removeEventListener("beforeunload", uyar);
  }, [bekliyor, m.cikisUyarisi]);

  // Hata görünür alana gelir, odak "Preview again"e ya da dosya seçme düğmesine (yoksa hata kutusuna) geçer: yükleme sayfanın
  // altından çağrılır, hata ise önizlemenin üstünde çizilir (telefonda binlerce piksel yukarıda)
  useEffect(() => {
    const kutu = hataKutusu.current;
    if (!hata || !kutu) return;
    kutu.scrollIntoView({ block: "center" });
    (kutu.querySelector<HTMLButtonElement>("[data-dosya-yeniden-onizle], [data-dosya-yeniden-sec]") ?? kutu).focus({ preventScroll: true });
  }, [hata]);

  // Sonuç görünür alana gelir ve odak onda (önizleme ve yükleme düğmesi kalkar)
  useEffect(() => {
    const kutu = sonucKutusu.current;
    if (!sonuc || !kutu) return;
    kutu.scrollIntoView({ block: "center" });
    kutu.focus({ preventScroll: true });
  }, [sonuc]);

  /** Satır aynı kalsa da yeni nesne: hata kutusu her düşen denemede görünür alana gelir */
  const hataYaz = (h: NonNullable<typeof hata>) => setHata((onceki) => ({ ...denemeHatasi(h)(onceki) }));

  /** Eylemin reddi: metin koddan, şubenin dilinde ("genel": veri katmanının cümlesi) */
  const reddet = (r: EylemHatasi, is: string) => {
    if (r.kod === "kapali") setAcik(false);
    hataYaz({ kod: r.kod, metin: r.kod === "genel" ? hataMetni(r.metin, dil) : m.hata[r.kod], is });
  };

  /**
   * Eylemin atılan hatası (ağ kesildi, panel güncellendi): Next'in kendi hataları geri atılır. Yazan işin (yükleme, geri alma)
   * yanıtı gelmediyse iş yapılmış olabilir, cümle onu söyler; okuyan iş (önizleme) yalnız nedeni
   */
  const atilan = (e: unknown, tur: Exclude<Bekliyor, null>, is: string, gitmedi: boolean) => {
    unstable_rethrow(e);
    hataYaz({ kod: "genel", metin: hataMetni(actionErrorText(e, tur === "yukle" || tur === "geri" ? "kayit" : "oku", gitmedi), dil), is });
  };

  /**
   * Tek iş: ikinci tıklama ve başka iş sürerken gelen çağrı yok sayılır. `is`: hatanın kaydı; önizleme de seçili dosyanındır, düşerse
   * o dosyanın "yüklenmiş olabilir" satırını silmez
   */
  const isle = async (tur: Exclude<Bekliyor, null>, f: () => Promise<void>, is = "yukle") => {
    if (mesgul.current) return;
    mesgul.current = true;
    setBekliyor(tur);
    const oncesinde = cevrimdisi();
    try {
      await f();
    } catch (e) {
      atilan(e, tur, is, oncesinde && cevrimdisi());
    } finally {
      mesgul.current = false;
      setBekliyor(null);
    }
  };

  const inputSifirla = () => {
    if (input.current) input.current.value = "";
  };

  /**
   * Yüklenmiş dosyalar listesi yeniden okunur. Yazımdan (yükleme, geri alma) sonra çağrılır: düşerse genel hata kurulmaz (yazım
   * olmuştur, başarı ve odak yerinde kalır), listede ikincil bir not ve "Refresh the list" çıkar
   */
  const listeyiYenile = async () => {
    try {
      const r = malKabul ? await magazaMalKabulDosyalari(subeId, belgeId) : await magazaSayimDosyalari(subeId, belgeId);
      if (r.ok) setDosyalar(r.deger);
      setListeBayat(!r.ok);
    } catch (e) {
      unstable_rethrow(e);
      setListeBayat(true);
    }
  };

  /** Şablon: başlıklı boş CSV, şubenin dilinde (UTF-8 BOM'lu) */
  const sablonIndir = () => {
    const url = URL.createObjectURL(new Blob([sayimDosyaSablonu(dil, tur)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = m.sablonAdi;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /** Dosyanın önizlemesi (yazım yok) */
  const onizle = async (f: File) => {
    const fd = new FormData();
    fd.set("dosya", f);
    const r = malKabul ? await magazaMalKabulDosyasiOnizle(subeId, belgeId, fd) : await magazaSayimDosyasiOnizle(subeId, belgeId, fd);
    if (!r.ok) {
      setOnizleme(null);
      reddet(r, "yukle");
      return;
    }
    if (r.deger.tur === "dosya_hatasi") {
      setOnizleme(null);
      setDosyaHatasi({ dosyaAdi: r.deger.dosyaAdi, hatalar: r.deger.hatalar });
      return;
    }
    setHata(denemeOldu("yukle"));
    setDosyaHatasi(null);
    setAtla(false);
    setGosterilen(SAYIM_DOSYA_SAYFA);
    setOnizleme(r.deger);
  };

  const dosyaSecildi = (f: File | undefined) => {
    if (!f || mesgul.current) return;
    setHata(denemeOldu("yukle"));
    setDuyuru(null);
    setSonuc(null);
    setOnizleme(null);
    setDosyaHatasi(null);
    if (f.size > ICE_DOSYA_EN_COK) {
      setSecilen(null);
      inputSifirla();
      setHata({ kod: "genel", metin: m.cokBuyuk });
      return;
    }
    setSecilen(null);
    void isle("oku", async () => {
      // Baytlar belleğe alınır (en çok 4 MB): yükleme önizlenen baytları yeniden gönderir. Diske bağlı dosya önizlemeden sonra
      // değişirse tarayıcı isteği düşürür (Chrome: ERR_UPLOAD_FILE_CHANGED) ve ekran yanlışlıkla bağlantıyı suçlardı
      let kopya: File;
      try {
        kopya = new File([await f.arrayBuffer()], f.name, { type: f.type, lastModified: f.lastModified });
      } catch {
        // Seçimle okuma arasında dosya değişti ya da okunamıyor (NotReadableError): yeniden seçilir
        setHata({ kod: "genel", metin: m.dosyaOkunamadi, yenidenSec: true });
        return;
      } finally {
        inputSifirla();
      }
      setSecilen(kopya);
      await onizle(kopya);
    });
  };

  /** Dosya seçiciyi açar (aynı dosya yeniden seçilince de değişiklik olayı gelsin diye girdi sıfırlanır) */
  const dosyaSeciciyiAc = () => {
    inputSifirla();
    input.current?.click();
  };

  const yenidenOnizle = () => {
    if (!secilen) return;
    setHata(yeniDeneme);
    void isle("oku", () => onizle(secilen));
  };

  const yukle = () => {
    const o = onizleme;
    if (!o || !secilen || !acik) return;
    setHata(yeniDeneme);
    setDuyuru(null);
    void isle("yukle", async () => {
      const fd = new FormData();
      fd.set("dosya", secilen);
      fd.set("ozet", o.ozet);
      if (atla) fd.set("atla", "1");
      const r = malKabul ? await magazaMalKabulDosyasiYukle(subeId, belgeId, fd) : await magazaSayimDosyasiYukle(subeId, belgeId, fd);
      if (!r.ok) {
        reddet(r, "yukle");
        return;
      }
      setHata(denemeOldu("yukle"));
      setOnizleme(null);
      setSecilen(null);
      setSonuc(r.deger);
      await listeyiYenile();
    });
  };

  const geriAl = () => {
    const d = geri;
    if (!d) return;
    const is = `geri-${d.cihaz}`;
    setHata(yeniDeneme);
    setDuyuru(null);
    void isle("geri", async () => {
      let r: Awaited<ReturnType<typeof magazaSayimDosyasiniGeriAl>>;
      try {
        r = malKabul ? await magazaMalKabulDosyasiniGeriAl(subeId, belgeId, d.cihaz) : await magazaSayimDosyasiniGeriAl(subeId, belgeId, d.cihaz);
      } finally {
        // Pencere istek atsa da kapanır: açık pencerenin dışı tepkisizdir, hata kutusu arkada kalır ve odak ona geçemez
        setGeri(null);
      }
      if (!r.ok) {
        reddet(r, is);
        return;
      }
      setHata(denemeOldu(is));
      setSonuc(null);
      setDuyuru(m.geriAlindi(r.deger.dosyaAdi, sayi(r.deger.geriAlinan)));
      await listeyiYenile();
      // Ekrandaki önizleme geri almadan önceki duruma göreydi (aynı dosyaysa "önceden yüklendi"): yeniden kurulur. Okuma düşerse
      // eski önizleme kalkar (dosya yeniden seçilir); geri alma olmuştur, genel hata kurulmaz
      if (onizleme && secilen) {
        try {
          await onizle(secilen);
        } catch (e) {
          unstable_rethrow(e);
          setOnizleme(null);
        }
      }
    }, is);
  };

  const s = onizleme?.sayilar;
  // Mal kabulde aynı dosyanın önceden eklendiği not değil uyarıdır
  const uyariMi = (x: SayimDosyaSorunu) => tur === "mal_kabul" && (x.kod === "dosya_onceden" || x.kod === "dosya_baska_belgede");
  const uyarilar = onizleme?.notlar.filter(uyariMi) ?? [];
  const notlar = onizleme?.notlar.filter((x) => !uyariMi(x)) ?? [];
  const yuklenebilir = !!s && s.yazilacak > 0 && (s.hata === 0 || atla) && acik;

  return (
    <div className="flex flex-col gap-4" data-sayim-dosya={tur === "sayim" ? "" : tur} data-acik={acik ? "1" : "0"}>
      {/* Adım 1: şablon ve dosya */}
      <section className="flex flex-col gap-4 rounded-card bg-surface p-4 ring-1 ring-line sm:p-6" data-dosya-secimi="">
        <p className="text-sm text-ink-soft">{m.aciklama}</p>
        {acik ? (
          <>
            <div className="flex flex-col gap-1">
              <Button variant="outline" size="lg" className={cn(UZUN, "self-start")} onClick={sablonIndir} data-dosya-sablon="">
                <Download size={18} aria-hidden="true" />
                {m.sablonIndir}
              </Button>
              <p className="text-sm text-ink-mute">{m.sablonIpucu}</p>
            </div>
            <div className="flex flex-col gap-2">
              <input
                ref={input}
                type="file"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => dosyaSecildi(e.target.files?.[0])}
                data-dosya-input=""
              />
              <Button
                variant="primary"
                size="lg"
                className={cn(UZUN, "w-full justify-center sm:w-auto sm:self-start")}
                onClick={() => input.current?.click()}
                disabled={!!bekliyor}
                aria-busy={bekliyor === "oku"}
                data-dosya-sec=""
              >
                {bekliyor === "oku" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Upload size={18} aria-hidden="true" />}
                {bekliyor === "oku" ? m.okunuyor : m.dosyaSec}
              </Button>
              <p className="text-sm text-ink-soft">{m.kural}</p>
              {tur === "sayim" ? <p className="text-sm text-ink-mute">{m.zamanKurali(saatDilimi)}</p> : null}
            </div>
          </>
        ) : (
          <Uyari ton="warn">{m.kapali}</Uyari>
        )}
      </section>

      {hata ? (
        <div ref={hataKutusu} tabIndex={-1} className="flex flex-col gap-2 outline-none" data-dosya-hata={hata.kod}>
          <Uyari ton="bad" alert>
            {hata.metin}
          </Uyari>
          {hata.kod === "degisti" && secilen && acik ? (
            <Button variant="dark" size="lg" className={cn(UZUN, "self-start")} onClick={yenidenOnizle} disabled={!!bekliyor} data-dosya-yeniden-onizle="">
              <RotateCcw size={18} aria-hidden="true" />
              {m.yenidenOnizle}
            </Button>
          ) : null}
          {hata.yenidenSec && acik ? (
            <Button variant="dark" size="lg" className={cn(UZUN, "self-start")} onClick={dosyaSeciciyiAc} disabled={!!bekliyor} data-dosya-yeniden-sec="">
              <Upload size={18} aria-hidden="true" />
              {m.dosyaSec}
            </Button>
          ) : null}
        </div>
      ) : null}

      {dosyaHatasi ? (
        <section role="alert" className="flex flex-col gap-2 rounded-card bg-bad-soft p-4" data-dosya-dosya-hatasi="">
          <h2 className="text-sm font-semibold text-ink [overflow-wrap:anywhere]">
            {m.dosyaHatasi}: {dosyaHatasi.dosyaAdi}
          </h2>
          <ul className="flex flex-col gap-1 text-sm text-ink">
            {dosyaHatasi.hatalar.map((x, i) => (
              <li key={i} className="[overflow-wrap:anywhere]" data-dosya-hata-kodu={x.kod}>
                {sayimDosyaSorunMetni(x, dil, tur)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Sonucun ve geri almanın duyurusu: kalıcı canlı bölge (ekran okuyucusu sonradan yazılan metni okur; sayım ekranının
          kalıbı) */}
      <p className="sr-only" aria-live="polite" data-dosya-canli="">
        {sonuc ? `${m.sonucBaslik}: ${sonuc.dosyaAdi}. ${m.sonuc(sayi(sonuc.yazilan), sayi(sonuc.onceden), sayi(sonuc.atlanan))}` : (duyuru ?? "")}
      </p>
      {sonuc ? (
        <div ref={sonucKutusu} tabIndex={-1} className="flex flex-col gap-3 rounded-card bg-good-soft p-4 text-sm text-ink outline-none sm:p-6" data-dosya-sonuc="" data-yazilan={sonuc.yazilan}>
          <span className="flex flex-col gap-1">
            <span className="font-semibold [overflow-wrap:anywhere]">
              {m.sonucBaslik}: {sonuc.dosyaAdi}
            </span>
            <span>{m.sonuc(sayi(sonuc.yazilan), sayi(sonuc.onceden), sayi(sonuc.atlanan))}</span>
            {sonuc.bekleyen ? <span data-dosya-sonuc-bekleyen={sonuc.bekleyen}>{m.sonucBekleyen(sayi(sonuc.bekleyen))}</span> : null}
            {m.sonrasi ? <span className="font-medium" data-dosya-sonrasi="">{m.sonrasi}</span> : null}
          </span>
          <span className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <ButtonLink href={belgeYeri} variant="primary" size="lg" className={UZUN} data-dosya-sayima-don="">
              {m.sayimaDon}
            </ButtonLink>
            {acik ? (
              <Button variant="ghost" size="lg" className={UZUN} onClick={dosyaSeciciyiAc} disabled={!!bekliyor} data-dosya-baska="">
                {m.baskaDosya}
              </Button>
            ) : null}
          </span>
        </div>
      ) : null}
      {duyuru ? (
        <p className="rounded-card bg-good-soft px-4 py-3 text-sm text-ink [overflow-wrap:anywhere]" data-dosya-duyuru="">
          {duyuru}
        </p>
      ) : null}

      {onizleme && s ? (
        <section className="flex flex-col gap-4 rounded-card bg-surface p-4 ring-1 ring-line sm:p-6" data-dosya-onizleme="" aria-busy={bekliyor === "yukle"}>
          <h2 className="flex items-start gap-2 text-base font-semibold text-ink [overflow-wrap:anywhere]">
            <FileSpreadsheet size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            {m.onizlemeBaslik(onizleme.dosyaAdi)}
          </h2>

          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Sayac ad={m.sayac.gecerli} n={s.gecerli} anahtar="gecerli" sayi={sayi} ton={s.gecerli ? "good" : undefined} />
            <Sayac ad={m.sayac.uyari} n={s.uyari} anahtar="uyari" sayi={sayi} ton={s.uyari ? "warn" : undefined} />
            <Sayac ad={m.sayac.hata} n={s.hata} anahtar="hata" sayi={sayi} ton={s.hata ? "bad" : undefined} />
            <Sayac ad={m.sayac.urun} n={s.urun} anahtar="urun" sayi={sayi} />
            <Sayac ad={m.sayac.adet} n={s.adet} anahtar="adet" sayi={sayi} />
          </ul>

          <div className="flex flex-col gap-1 text-sm text-ink-soft">
            {s.enErken && s.enGec ? (
              <p className="tabular" data-dosya-aralik="">
                {m.aralik(an(s.enErken), an(s.enGec))}
              </p>
            ) : null}
            {s.cokSatirli ? <p>{m.cokSatirli(sayi(s.cokSatirli))}</p> : null}
            {s.onceden && tur === "sayim" ? <p data-dosya-onceden={s.onceden}>{m.onceden(sayi(s.onceden))}</p> : null}
          </div>

          {uyarilar.map((x) => (
            <Uyari key={x.kod} ton="warn">
              <span className="[overflow-wrap:anywhere]" data-dosya-uyarisi={x.kod}>
                {sayimDosyaSorunMetni(x, dil, tur)}
              </span>
            </Uyari>
          ))}
          {s.bekleyen ? (
            <Uyari ton="warn">
              <span data-dosya-bekleyen={s.bekleyen}>{m.bekleyen(sayi(s.bekleyen))}</span>
            </Uyari>
          ) : null}

          {notlar.length ? (
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold text-ink">{m.dosyaNotlari}</h3>
              <ul className="flex flex-col gap-1 text-sm text-ink-soft">
                {notlar.map((x, i) => (
                  <li key={i} className="[overflow-wrap:anywhere]" data-dosya-notu={x.kod}>
                    {sayimDosyaSorunMetni(x, dil, tur)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">{m.satirlar}</h3>
            <ul className="flex flex-col gap-1.5" data-dosya-satirlar={onizleme.satirlar.length}>
              {onizleme.satirlar.slice(0, gosterilen).map((x) => (
                <Satir key={x.satir} x={x} tur={tur} dil={dil} sayi={sayi} an={an} />
              ))}
            </ul>
            {onizleme.satirlar.length > gosterilen ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <p className="text-xs text-ink-mute">{m.gosterilen(sayi(gosterilen), sayi(onizleme.satirlar.length))}</p>
                <Button variant="outline" size="lg" className={UZUN} onClick={() => setGosterilen((n) => n + SAYIM_DOSYA_SAYFA)} data-dosya-daha-fazla="">
                  {m.dahaFazla(sayi(onizleme.satirlar.length - gosterilen))}
                </Button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 border-t border-line pt-4">
            {s.hata > 0 && s.yazilacak > 0 && acik ? (
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-card px-4 py-3 ring-1 ring-line" data-dosya-atla="">
                <input type="checkbox" checked={atla} onChange={(e) => setAtla(e.target.checked)} disabled={!!bekliyor} className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]" />
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{m.atla(sayi(s.hata))}</span>
                  <span className="block text-sm text-ink-mute">{m.atlaIpucu}</span>
                </span>
              </label>
            ) : null}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              {s.yazilacak > 0 ? (
                <Button
                  variant="primary"
                  size="lg"
                  className={UZUN}
                  onClick={yukle}
                  disabled={!yuklenebilir || !!bekliyor}
                  aria-busy={bekliyor === "yukle"}
                  aria-describedby={s.hata > 0 && !atla && acik ? "dosya-atla-gerekli" : undefined}
                  data-dosya-yukle=""
                >
                  {bekliyor === "yukle" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                  {bekliyor === "yukle" ? m.yukleniyor : m.yukle(sayi(s.yazilacak))}
                </Button>
              ) : (
                <Button variant="primary" size="lg" className={UZUN} disabled data-dosya-yukle="" data-dosya-yuklenecek-yok="">
                  {s.onceden ? m.oncedenHepsi : m.yuklenecekYok}
                </Button>
              )}
              {/* Yalnız dosya seçici açılır: ekran dosya seçilince değişir, vazgeçilirse olduğu gibi kalır. Sayım kapanınca dosya
                  girdisi kalkar: düğme de çizilmez */}
              {acik ? (
                <Button variant="ghost" size="lg" className={UZUN} onClick={dosyaSeciciyiAc} disabled={!!bekliyor} data-dosya-baska="">
                  {m.baskaDosya}
                </Button>
              ) : null}
            </div>
            {s.hata > 0 && !atla && s.yazilacak > 0 && acik ? (
              <p id="dosya-atla-gerekli" className="text-sm text-ink-mute">
                {m.atlaGerekli}
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-2 rounded-card bg-surface p-4 ring-1 ring-line sm:p-6" data-dosya-listesi={dosyalar.length}>
        <h2 className="text-sm font-semibold text-ink">{m.dosyalar}</h2>
        {dosyalar.length === 0 ? (
          <p className="text-sm text-ink-mute">{m.dosyalarBos}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {dosyalar.map((d) => (
              <li key={d.cihaz} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between" data-dosya-listesi-satiri={d.durum}>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone={d.durum === "yuklendi" ? "green" : "amber"} dot>
                      {m.dosyaDurumu[d.durum]}
                    </Badge>
                    <span className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{d.dosyaAdi}</span>
                  </span>
                  <span className="text-xs text-ink-mute">{[d.yukleyen, d.an ? an(d.an) : null].filter(Boolean).join(" · ")}</span>
                  <span className="text-xs text-ink-soft tabular">{m.dosyaSatiri(sayi(d.satir), d.geriAlinan ? sayi(d.geriAlinan) : null)}</span>
                </span>
                {acik && d.satir > 0 ? (
                  <Button variant="outline" size="lg" className={UZUN} onClick={() => setGeri(d)} disabled={!!bekliyor} aria-label={m.geriAlAdli(d.dosyaAdi)} data-dosya-geri-al={d.cihaz}>
                    <RotateCcw size={18} aria-hidden="true" />
                    {m.geriAl}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {listeBayat ? (
          <div className="flex flex-col gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink sm:flex-row sm:items-center sm:justify-between" data-dosya-liste-bayat="">
            <p className="[overflow-wrap:anywhere]">{m.listeYenilenemedi}</p>
            <Button
              variant="outline"
              size="lg"
              className={cn(UZUN, "shrink-0")}
              onClick={() => void isle("liste", listeyiYenile)}
              disabled={!!bekliyor}
              aria-busy={bekliyor === "liste"}
              data-dosya-listeyi-yenile=""
            >
              {bekliyor === "liste" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={18} aria-hidden="true" />}
              {m.listeyiYenile}
            </Button>
          </div>
        ) : null}
        <Link href={belgeYeri} className="inline-flex min-h-11 items-center self-start text-sm font-medium text-accent-ink underline underline-offset-2" data-dosya-sayim-baglantisi="">
          {m.sayimaDon}
        </Link>
      </section>

      <Dialog
        open={!!geri}
        onClose={() => bekliyor !== "geri" && setGeri(null)}
        title={m.geriAlBaslik}
        description={geri?.dosyaAdi}
        closeLabel={m.kapat}
        footer={
          <>
            <Button variant="ghost" size="lg" onClick={() => setGeri(null)} disabled={bekliyor === "geri"}>
              {m.vazgec}
            </Button>
            <Button variant="danger" size="lg" onClick={geriAl} disabled={!!bekliyor} aria-busy={bekliyor === "geri"} data-dosya-geri-onay="">
              {bekliyor === "geri" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
              {bekliyor === "geri" ? m.geriAliniyor : m.geriAlDugme}
            </Button>
          </>
        }
      >
        {geri ? (
          <p className="text-sm text-ink [overflow-wrap:anywhere]" lang={dil} data-dosya-geri-metni="">
            {m.geriAlOnay(geri.dosyaAdi, sayi(geri.satir))}
          </p>
        ) : null}
      </Dialog>
    </div>
  );
}

function Sayac({ ad, n, anahtar, sayi, ton }: { ad: string; n: number; anahtar: string; sayi: (n: number) => string; ton?: "good" | "bad" | "warn" }) {
  return (
    <li
      className={cn("flex flex-col rounded-card px-3 py-2", ton === "bad" ? "bg-bad-soft" : ton === "warn" ? "bg-warn-soft" : ton === "good" ? "bg-good-soft" : "bg-sunken")}
      data-dosya-sayac={anahtar}
      data-n={n}
    >
      <span className="text-lg font-semibold text-ink tabular">{sayi(n)}</span>
      <span className="text-xs text-ink-soft">{ad}</span>
    </li>
  );
}

/** Önizlemenin satırı: satır no, durum, ürün, kod, adet, an, bölüm ve nedenler */
function Satir({ x, tur, dil, sayi, an }: { x: SayimDosyaSatiri; tur: DosyaBelgesi; dil: SubeDili; sayi: (n: number) => string; an: (iso: string) => string }) {
  const m = sayimDosyaMetinleri(dil, tur).ekran;
  const ayrinti = [
    x.kod && x.kodTuru ? `${m.kodTuru[x.kodTuru]} ${x.kod}` : null,
    x.adet !== null ? `× ${sayi(x.adet)}` : null,
    x.an ? an(x.an) : null,
    x.bolum ? `${m.bolum}: ${x.bolum}` : null,
  ].filter(Boolean);
  return (
    <li className={cn("flex flex-col gap-1 rounded-card px-3 py-2 text-sm", SATIR_ZEMINI[x.durum])} data-dosya-satiri={x.durum} data-satir={x.satir} data-yazilir={x.yazilir ? "1" : "0"}>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-xs text-ink-mute tabular">{m.satir(sayi(x.satir))}</span>
        {x.onceden ? <Badge tone="blue">{m.oncedenYuklendi}</Badge> : <Badge tone={DURUM_TONU[x.durum]}>{m.durum[x.durum]}</Badge>}
        {!x.yazilir && !x.onceden && x.durum !== "hata" ? <Badge tone="gray">{m.yazilmaz}</Badge> : null}
        {x.ad ? <span className="font-medium text-ink [overflow-wrap:anywhere]">{x.ad}</span> : null}
      </span>
      {ayrinti.length ? <span className="text-xs text-ink-soft tabular [overflow-wrap:anywhere]">{ayrinti.join(" · ")}</span> : null}
      {x.sorunlar.map((p, i) => (
        <span key={i} className="text-ink [overflow-wrap:anywhere]" data-dosya-neden={p.kod}>
          {sayimDosyaSorunMetni(p, dil, tur)}
        </span>
      ))}
    </li>
  );
}
