"use client";

import { CheckCircle2, Loader2, Plus, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";

import { sayfaDili } from "@/components/dil/dil-saglayici";
import { adimHatasi, eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, fieldControl } from "@/components/ui/form";
import { barkodDuzeltmeMetinleri } from "@/lib/perakende/barkod-duzeltme-metin";
import { bolumOnayBulgulari, onayEngeli, onayiHesapla, type BolumOnayCevaplari, type HesaplananSatir } from "@/lib/perakende/bolum-onayi";
import { bolumSonucu, bolumToplamlari, BULUNAMAYAN_CEVAPLARI, bulunamayanBolumler, KALAN_CEVAPLARI, type BulunamayanCevabi, type HesapBolumu, type KalanCevabi } from "@/lib/perakende/bolum-sayimi";
import type { BolumSayimiMetinleri } from "@/lib/perakende/bolum-sayimi-metin";
import type { DenemeUyarisi as DenemeUyariTuru } from "@/lib/perakende/deneme-uyarisi";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { skuGosterimi } from "@/lib/perakende/katalog";
import { bolumSayimiMetni } from "@/lib/perakende/magaza-bolum-sayimi-metin";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { isaretlerTamam, type OncekiKayit } from "@/lib/perakende/onay-noktalari";
import { depoBolumuHatasi } from "@/lib/perakende/depo-bolumu-metin";
import { onayNoktalariMetni } from "@/lib/perakende/onay-noktalari-metin";
import { kasayiBekleyen, yanitBekleyen } from "@/lib/perakende/sayim-belgeleri";
import { sayimEylemHatasi, type SayimEylemHatasi } from "@/lib/perakende/sayim-onay";
import { onayMetinleri, sayiYaz } from "@/lib/perakende/sayim-onay-metin";
import type { KasaStokDurumu } from "@/lib/perakende/stok-kasa";
import type { SubeDili } from "@/lib/sube-tipi";
import { sonucuKesin, uyariOku } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { bolumSayimiBastanSay, bolumSayimiBolumleri, bolumSayimindanCikar } from "@/server/actions/bolum-sayimi";
import { stokSayiminiOnayla, stokSaymayaDevam } from "@/server/actions/stok-belgesi";
import type { BolumOnayi, BolumOnaySatiri } from "@/server/perakende/bolum-sayimi";

import { useBelgeSorulari } from "./belge-yaniti";
import { DenemeUyarisi } from "./deneme-uyarisi";
import { BolumBelgeSorulari, OnayNoktalariBlogu, type GorulenSatirlar } from "./onay-noktalari";
import { genelMetin, Uyari } from "./sayim-bitir";
import { SayimEylemleri } from "./sayim-eylemleri";
import { OncekiKayitNotu } from "./sayilmayan-notu";
import { UrunEkleBaglantisi } from "./urun-ekle-baglantisi";

/*
 * Bölüm sayımının onayı (docs/MAGAZA-STOK.md › Bölüm sayımı › Onay; yalnız `stok.onay`, incelemede). Önce ürünler okutulduktan sonra
 * tamamlanan belgelerin soruları (yanıt her rakamı değiştirir, seçilince yazılır), sonra dört toplam, sırayla: baştan sayılacaklar, "kayıtlı ama bulunamadı", bütün bölümler sayıldıysa Bölümsüz'de kalan, "başka bölümde de kayıtlı", her sayımın
 * noktaları, ürünler. Hiçbir seçim hazır gelmez; seçimin deponun toplamına etkisi seçmeden önce yazar. Rakamları istemci sunucunun
 * onayıyla aynı kurallardan hesaplar (src/lib/perakende/bolum-onayi.ts), sunucu onayda yeniden hesaplar. Yanıtlar ve işaretler
 * belgenin sürümüne aittir; ürün çıkarmak sürümü değiştirse de yanıtlar kalır, belgenin yanıtı ise altındaki rakamları değiştirdiği
 * için öbür seçimler yeniden sorulur
 */

const SATIR_BOYU = 50;

type Suzgec = GorulenSatirlar | "kalan" | null;
type Satir = BolumOnaySatiri & HesaplananSatir;
type Soru = { tur: "bastan"; urunler: number[] } | { tur: "cikar"; urunler: number[] } | { tur: "ekle"; bolum: number; ad: string } | { tur: "orada"; bolum: number; ad: string };
type Yanitlar = { surumler: number[]; genel: BulunamayanCevabi | null; urunler: ReadonlyMap<number, BulunamayanCevabi>; kalan: KalanCevabi | null };

const yanitsiz = (surum: number): Yanitlar => ({ surumler: [surum], genel: null, urunler: new Map(), kalan: null });

/** Mağaza'da yeniden sayılan bölümün adedi esastır: "Eksik say" önce */
const MAGAZA_CEVAPLARI: readonly BulunamayanCevabi[] = ["sifirla", "bolumsuz", "birak"];

export function BolumOnayPaneli({
  belgeId,
  surum,
  dil,
  yerel,
  onay,
  egitim,
  kasa,
  denemeUyari,
  bilgi,
  urunEkle = false,
}: {
  belgeId: number;
  surum: number;
  dil: SubeDili;
  yerel: string;
  onay: BolumOnayi;
  egitim: boolean;
  kasa: KasaStokDurumu;
  denemeUyari?: DenemeUyariTuru;
  bilgi?: ReactNode;
  urunEkle?: boolean;
}) {
  const magaza = onay.magaza === true;
  const cevaplar = magaza ? MAGAZA_CEVAPLARI : BULUNAMAYAN_CEVAPLARI;
  const sm = bolumSayimiMetni(dil, magaza);
  const m = sm.onay;
  const sayilanlar = onay.bolumler.filter((b) => b.adet !== null);
  const om = onayMetinleri(dil);
  const router = useRouter();
  const [saklanan, setYanitlar] = useState<Yanitlar>(() => yanitsiz(surum));
  const yanitlar = saklanan.surumler.includes(surum) ? saklanan : yanitsiz(surum);
  const [isaretler, setIsaretler] = useState<{ surum: number; liste: string[] }>({ surum, liste: [] });
  const isaretli = isaretler.surum === surum ? isaretler.liste : [];
  const isaretle = (isaret: string, secili: boolean) => setIsaretler({ surum, liste: [...isaretli.filter((x) => x !== isaret), ...(secili ? [isaret] : [])] });
  const [secilen, setSecilen] = useState<ReadonlySet<number>>(() => new Set());
  const [suzgec, setSuzgec] = useState<Suzgec>(null);
  const [soru, setSoru] = useState<Soru | null>(null);
  const [acik, setAcik] = useState(false);
  const [hata, setHata] = useState<SayimEylemHatasi | null>(null);
  const [bekliyor, basla] = useActionTransition();
  const liste = useRef<HTMLElement>(null);

  const g = useMemo<BolumOnayCevaplari>(() => ({ bulunamayan: yanitlar.genel, urunler: [...yanitlar.urunler], kalan: yanitlar.kalan }), [yanitlar.genel, yanitlar.urunler, yanitlar.kalan]);
  const hesap = useMemo(() => {
    const l = onayiHesapla(onay.satirlar, g, onay.tamami);
    const { bulgular, isaretler: gereken } = bolumOnayBulgulari(l, { onceki: new Map(onay.onceki), bilinmeyenler: onay.bilinmeyenler, telefonlar: onay.telefonlar, yolda: onay.yolda });
    return {
      satirlar: l.map((x, i): Satir => ({ ...onay.satirlar[i], ...x })),
      bulgular,
      gereken,
      toplam: bolumToplamlari(l.flatMap((x) => (x.sonuc ? [x.sonuc] : []))),
      engel: onayEngeli(l, g, onay.tamami),
    };
  }, [onay, g]);
  const { satirlar, bulgular, gereken, toplam, engel } = hesap;
  const onceki = useMemo(() => new Map(onay.onceki), [onay.onceki]);
  const adlar = useMemo(() => new Map(onay.adlar), [onay.adlar]);
  const adOf = (id: number) => adlar.get(id) ?? String(id);

  const yeniden = satirlar.filter((x) => x.sonuc?.durum === "yeniden");
  const bulunamayan = satirlar.filter((x) => x.sonuc && x.sonuc.bulunamayan > 0);
  // Eski adet yalnız okutulmayan bölümde kalabilir: okutulanın adedi okutulandır
  const cevaplarOf = (l: readonly Satir[]) => cevaplar.filter((c) => c !== "birak" || l.some((x) => bulunamayanBolumler(x.hesap).some((y) => y.sayilan === null)));
  const baska = satirlar.filter((x) => x.sonuc?.baskaYerde.length);
  const cikarilan = satirlar.filter((x) => x.cikarildi);
  const kalanSorulan = onay.tamami ? satirlar.filter((x) => x.sonuc?.eksikSorulur) : [];
  const girmeyen = satirlar.filter((x) => x.girmeyen);
  const isaretOf = (ad: string) => gereken.find((x) => x.startsWith(`${ad}:`)) ?? null;
  const baskaMi = isaretOf("baska");
  const girmeyenIsareti = isaretOf("disarida");
  const secilenler = yeniden.filter((x) => secilen.has(x.urunId)).map((x) => x.urunId);
  const bakildi = isaretlerTamam(gereken, isaretli);
  const sorular = useBelgeSorulari({ belgeId, surum, dil, bekliyor, basla });
  const belgeBekler = yanitBekleyen(onay.sonraki) ? "yanitlayin" : kasayiBekleyen(onay.sonraki) ? "kasayiBekleyin" : null;
  const etkin = !belgeBekler && !engel && bakildi && !onay.hicbiriKasadaYok && !bekliyor;

  /** Seçeneğin deponun toplamına etkisi: yalnız bulunamayan malı olan ürünler */
  const etki = useMemo(() => {
    const l = onay.satirlar.filter((x) => !x.cikarildi && !x.kasadaYok && bolumSonucu(x.hesap).bulunamayan > 0);
    return Object.fromEntries(BULUNAMAYAN_CEVAPLARI.map((c) => [c, l.reduce((n, x) => n + bolumSonucu(x.hesap, { bulunamayan: c }).fark, 0)])) as Record<BulunamayanCevabi, number>;
  }, [onay.satirlar]);
  /** Kalanın sayısı "eksik say" seçilince de yazılı kalsın diye yanıtsız hesaplanır */
  const kalanAdet = kalanSorulan.reduce((n, x) => {
    const r = bolumSonucu(x.hesap, { bulunamayan: x.cevap.bulunamayan });
    return n + (magaza ? r.toplam - bolumSonucu(x.hesap, { bulunamayan: x.cevap.bulunamayan, kalan: "eksik" }).toplam : r.bolumsuzSonra);
  }, 0);
  /** Mağaza'da eksi kalan, hangi bölümden çıktığı bilinmeyen maldır: artıyla toplanmaz */
  const kalanOf = (isaret: 1 | -1) => {
    const l = satirlar.flatMap((x) => (x.sonuc?.durum === "tamam" && Math.sign(x.sonuc.bolumsuzSonra) === isaret ? [Math.abs(x.sonuc.bolumsuzSonra)] : []));
    return { urun: l.length, adet: l.reduce((a, n) => a + n, 0) };
  };
  const [sayilmayan, cikis] = magaza ? [kalanOf(1), kalanOf(-1)] : [toplam.kalan, null];

  const goster = (s: Suzgec) => {
    setSuzgec(s);
    liste.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    liste.current?.focus({ preventScroll: true });
  };
  const yanitla = (d: Partial<Omit<Yanitlar, "surumler">>) => setYanitlar({ ...yanitlar, ...d });

  /** Eylemden sonra sayfa yenilenir; ret, belgenin değiştiği anlamına da gelebilir: pencerede "Yeniden yükle" */
  const yap = (is: () => Promise<{ ok: true; data?: unknown } | { ok: false; error: string }>, sonra?: (data: unknown) => void) => {
    setHata(null);
    basla(async () => {
      const r = await eylemSonucu(is, "kayit");
      if (!r.ok) {
        setHata(sayimEylemHatasi(r.error));
        return;
      }
      sonra?.(r.data);
      setSoru(null);
      setAcik(false);
      router.refresh();
    });
  };
  const cikar = (urunler: number[], cikar: boolean) =>
    yap(
      () => bolumSayimindanCikar(belgeId, { surum, urunler, cikar }),
      (data) => {
        const yeni = (data as { surum?: number } | undefined)?.surum;
        if (typeof yeni === "number") setYanitlar({ ...yanitlar, surumler: [...yanitlar.surumler, yeni] });
        setSecilen(new Set());
      },
    );
  const soruyuYap = () => {
    if (!soru) return;
    if (soru.tur === "bastan") yap(() => bolumSayimiBastanSay(belgeId, { surum, urunler: soru.urunler }));
    else if (soru.tur === "cikar") cikar(soru.urunler, true);
    else
      yap(async () => {
        const r = await stokSaymayaDevam(belgeId, surum);
        if (!r.ok || soru.tur === "orada") return r;
        // Sayım açıldı, bu panel kalkıyor: bölüm eklenemediyse bildirimde kalır, okutma ekranından eklenir
        const e = await eylemSonucu(() => bolumSayimiBolumleri(belgeId, { ekle: [soru.bolum] }), "kayit");
        // Bildirim sayfanın dilindedir, mağazanınkinde değil: başlık da, sunucunun isteğin diliyle yazdığı neden de
        const sayfa = sayfaDili();
        if (!e.ok) adimHatasi(depoBolumuHatasi(sayfa, e.error), bolumSayimiMetni(sayfa, magaza).onay.baska.acildiEklenemedi);
        return r;
      });
  };
  const onayla = () =>
    yap(() =>
      stokSayiminiOnayla(belgeId, {
        sayilmayanlar: "degistirme",
        surum,
        bakilan: isaretli,
        bolum: { bulunamayan: yanitlar.genel, urunler: [...yanitlar.urunler], kalan: onay.tamami ? yanitlar.kalan : null },
      }),
    );
  const pencereKapat = () => {
    if (bekliyor) return;
    setSoru(null);
    setAcik(false);
    setHata(null);
  };
  const hataMetni = hata ? om.hata(hata) || genelMetin(dil) : null;
  /** Hiçbir şeyin yapılmadığı kesinse yeniden denenir; sonuç belirsizse, belge ya da panel değiştiyse önce sayfa yenilenir */
  const yenidenYukle = hata !== null && !(hata.kod === "genel" && sonucuKesin(hata.metin) && uyariOku(hata.metin)?.kod !== "P-204");
  const pencereDugmeleri = (metin: string, calis: () => void, veri: string, kapali = false) => (
    <>
      <Button variant="ghost" size="lg" onClick={pencereKapat} disabled={bekliyor}>
        {om.vazgec}
      </Button>
      {yenidenYukle ? (
        <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
          {om.yenidenYukle}
        </Button>
      ) : (
        <Button variant="primary" size="lg" onClick={calis} disabled={bekliyor || kapali} {...{ [veri]: "" }}>
          {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
          {metin}
        </Button>
      )}
    </>
  );
  const soruMetni = !soru
    ? null
    : soru.tur === "bastan"
      ? { baslik: m.yeniden.sorBaslik(soru.urunler.length), aciklama: m.yeniden.sorAciklama, dugme: m.yeniden.bastanSay }
      : soru.tur === "cikar"
        ? { baslik: m.yeniden.cikarBaslik(soru.urunler.length), aciklama: m.yeniden.cikarAciklama, dugme: m.yeniden.cikar }
        : { baslik: soru.tur === "ekle" ? m.baska.bolumuEkle(soru.ad) : m.baska.oradaSay(soru.ad), aciklama: m.baska.sorAciklama, dugme: om.saymayaDevam };

  /** Mal öteki bölümden taşınmış olabilir: bölüm sayıma eklenir ya da sayılan bölümde ürün de okutulur */
  const bakilacakBolumler = [...new Map(baska.flatMap((x) => x.sonuc!.baskaYerde.map((y) => [y.id, y.sayimda] as const)))].map(([id, sayimda]) => ({ id, ad: adOf(id), sayimda })).sort((a, b) => a.ad.localeCompare(b.ad, dil, { numeric: true }));

  const suzulen = suzgecle(satirlar, suzgec, bulgular);

  return (
    <section className="flex flex-col gap-4 rounded-card bg-surface p-4 ring-1 ring-line" aria-labelledby={`onay-${belgeId}`} data-bolum-onay-paneli="">
      <div className="flex flex-col gap-2">
        <h2 id={`onay-${belgeId}`} className="text-base font-semibold text-ink">
          {om.onayBaslik}
        </h2>
        <p className="text-sm text-ink-mute">{m.aciklama}</p>
        <ul className="flex flex-wrap gap-1.5" data-onay-bolumleri="">
          {onay.bolumler.map((b) => {
            const d = b.durum === "bos" || b.durum === "sayilmadi" ? b.durum : null;
            return (
              <li key={b.id} data-onay-bolumu={b.id} className="max-w-full">
                <Badge tone={d === "sayilmadi" ? "gray" : "green"} className="rounded-2xl whitespace-normal">
                  <span className="[overflow-wrap:anywhere]">
                    {d ? `${b.ad}: ${m.bolumDurumu[d]}` : sm.bolumAdedi(b.ad, b.adet)}
                  </span>
                </Badge>
              </li>
            );
          })}
        </ul>
        {sayilanlar.length > 1 ? (
          <p className="text-sm font-semibold text-ink tabular-nums" data-onay-toplami="">
            {sm.adetToplami(sayilanlar.reduce((t, b) => t + (b.adet ?? 0), 0))}
          </p>
        ) : null}
      </div>
      {egitim ? <Uyari ton="warn">{om.egitimUyarisi}</Uyari> : null}
      {denemeUyari ? <DenemeUyarisi tur={denemeUyari} dil={dil} /> : null}
      {kasa !== "destekliyor" ? <Uyari ton="warn">{om.kasaStok[kasa]}</Uyari> : null}
      {onay.hicbiriKasadaYok ? (
        <div className="flex flex-col gap-2" data-hicbiri-kasada-yok="">
          <Uyari ton="warn">{magazaHata[dil].belge.onay.hicbiriKasadaYok}</Uyari>
          <SayimEylemleri belgeId={belgeId} surum={surum} durum="incelemede" dil={dil} yalniz="devam" />
        </div>
      ) : null}
      {bilgi}
      <BolumBelgeSorulari sonraki={onay.sonraki} sorular={sorular} dil={dil} yerel={yerel} />

      <dl className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 lg:grid-cols-4" data-bolum-toplamlari="">
        {cikis ? null : <Toplam ad={m.toplam.yerlesen} veri="yerlesen" t={toplam.yerlesen} deger={m.toplam.deger} yok={m.toplam.yok} />}
        <Toplam ad={m.toplam.fazla} veri="fazla" t={toplam.fazla} deger={m.toplam.deger} yok={m.toplam.yok} />
        <Toplam ad={m.toplam.eksik} veri="eksik" t={toplam.eksik} deger={m.toplam.deger} yok={m.toplam.yok} />
        {cikis ? <Toplam ad={m.toplam.cikis} veri="cikis" t={cikis} deger={m.toplam.deger} yok={m.toplam.yok} /> : null}
        <Toplam ad={m.toplam.kalan} veri="kalan" t={sayilmayan} deger={m.toplam.deger} yok={m.toplam.yok}>
          {toplam.kalan.urun ? (
            <>
              {onay.tamami ? null : <span className="block text-xs text-ink-mute">{m.toplam.otekiler}</span>}
              <button type="button" onClick={() => goster("kalan")} className="inline-flex min-h-11 cursor-pointer items-center text-left text-sm font-medium text-accent-ink underline underline-offset-2" data-kalani-gor="">
                {m.toplam.kalanGor}
              </button>
            </>
          ) : null}
        </Toplam>
      </dl>

      {yeniden.length ? (
        <Kutu ton="warn" baslik={m.yeniden.baslik(yeniden.length)} aciklama={m.yeniden.aciklama} veri="yeniden">
          {yeniden.length > 1 ? (
            <Checkbox label={m.yeniden.hepsiniSec} checked={secilenler.length === yeniden.length} onChange={(e) => setSecilen(new Set(e.target.checked ? yeniden.map((x) => x.urunId) : []))} className="min-h-11 font-medium" data-hepsini-sec="" />
          ) : null}
          <ParcaliListe dil={dil} liste={yeniden}>
            {(x) => (
              <li key={x.urunId} data-yeniden-urun={x.urunId}>
                <Checkbox
                  label={<UrunAdi x={x} />}
                  checked={secilen.has(x.urunId)}
                  onChange={(e) => {
                    const yeni = new Set(secilen);
                    if (e.target.checked) yeni.add(x.urunId);
                    else yeni.delete(x.urunId);
                    setSecilen(yeni);
                  }}
                  className="flex min-h-11 py-1"
                />
              </li>
            )}
          </ParcaliListe>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="lg" disabled={!secilenler.length || bekliyor} onClick={() => setSoru({ tur: "bastan", urunler: secilenler })} data-bastan-say="">
              <RotateCcw size={16} aria-hidden="true" />
              {m.yeniden.bastanSay}
            </Button>
            <Button variant="secondary" size="lg" disabled={!secilenler.length || bekliyor} onClick={() => setSoru({ tur: "cikar", urunler: secilenler })} data-sayimdan-cikar="">
              {m.yeniden.cikar}
            </Button>
          </div>
        </Kutu>
      ) : null}
      {onay.eskiOkutma ? (
        <p className="text-sm text-ink-mute" data-eski-okutma={onay.eskiOkutma}>
          {m.yeniden.eskiOkutma(onay.eskiOkutma)}
        </p>
      ) : null}

      {bulunamayan.length ? (
        <Kutu
          ton={bulunamayan.some((x) => x.sonuc?.durum === "yanit") ? "warn" : "duz"}
          baslik={m.bulunamayan.baslik(
            bulunamayan.length,
            bulunamayan.reduce((n, x) => n + x.sonuc!.bulunamayan, 0),
          )}
          aciklama={m.bulunamayan.aciklama}
          veri="bulunamayan"
        >
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">{m.bulunamayan.aciklama}</legend>
            {cevaplarOf(bulunamayan).map((c) => (
              <Secenek
                key={c}
                ad={`bulunamayan-${belgeId}`}
                deger={c}
                secili={yanitlar.genel === c}
                baslik={m.bulunamayan.cevap[c]}
                rozet={c === "bolumsuz" && !magaza ? m.bulunamayan.oneri : undefined}
                aciklama={etki[c] === 0 ? m.bulunamayan.etkisiz : m.bulunamayan.etki(etki[c])}
                onSec={() => yanitla({ genel: c })}
              />
            ))}
          </fieldset>
          <details className="group" data-urun-urun="">
            <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-accent-ink underline underline-offset-2">{m.bulunamayan.urunBasina}</summary>
            <ParcaliListe dil={dil} liste={bulunamayan}>
              {(x) => (
                <li key={x.urunId} className="flex flex-col gap-1.5 py-2 sm:flex-row sm:items-center sm:gap-3" data-bulunamayan-urun={x.urunId}>
                  <div className="min-w-0 flex-1">
                    <UrunAdi x={x} />
                    {bulunamayanBolumler(x.hesap).map((b) => (
                      <p key={b.id} className="text-sm text-ink-mute [overflow-wrap:anywhere]">
                        {b.sayilan === null ? m.bulunamayan.satir(adOf(b.id), b.eksik) : m.bulunamayan.azOkutuldu(adOf(b.id), b.kayitli, b.mal)}
                        {b.sayilan === null && b.mal > 0 ? ` · ${m.bulunamayan.gelen(b.mal)}` : null}
                      </p>
                    ))}
                  </div>
                  <select
                    aria-label={m.bulunamayan.urunYaniti(x.ad)}
                    value={yanitlar.urunler.get(x.urunId) ?? ""}
                    onChange={(e) => {
                      const yeni = new Map(yanitlar.urunler);
                      if (e.target.value) yeni.set(x.urunId, e.target.value as BulunamayanCevabi);
                      else yeni.delete(x.urunId);
                      yanitla({ urunler: yeni });
                    }}
                    className={cn(fieldControl, "h-11 sm:w-64")}
                    data-urun-yaniti={x.urunId}
                  >
                    <option value="">{m.bulunamayan.genel}</option>
                    {cevaplarOf([x]).map((c) => (
                      <option key={c} value={c}>
                        {m.bulunamayan.cevap[c]}
                      </option>
                    ))}
                  </select>
                </li>
              )}
            </ParcaliListe>
          </details>
        </Kutu>
      ) : null}

      {kalanSorulan.length ? (
        <Kutu ton={yanitlar.kalan ? "duz" : "warn"} baslik={m.kalan.baslik} aciklama={m.kalan.aciklama(kalanSorulan.length, kalanAdet)} veri="kalan">
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">{m.kalan.baslik}</legend>
            {KALAN_CEVAPLARI.map((c) => (
              <Secenek key={c} ad={`kalan-${belgeId}`} deger={c} secili={yanitlar.kalan === c} baslik={m.kalan.cevap[c]} aciklama={m.kalan.cevapAciklama[c]} onSec={() => yanitla({ kalan: c })} />
            ))}
          </fieldset>
        </Kutu>
      ) : null}

      {baska.length && baskaMi ? (
        <Kutu ton="warn" baslik={m.baska.baslik(baska.length)} aciklama={m.baska.aciklama} veri="baska">
          <ParcaliListe dil={dil} liste={baska}>
            {(x) => (
              <li key={x.urunId} className="py-1.5" data-baska-urun={x.urunId}>
                <UrunAdi x={x} />
                {x.sonuc!.baskaYerde.map((y) => (
                  <p key={y.id} className="text-sm text-ink-mute [overflow-wrap:anywhere]">
                    {m.baska.satir(x.sonuc!.fark, adOf(y.id), y.kayitli)}
                  </p>
                ))}
              </li>
            )}
          </ParcaliListe>
          <div className="flex flex-wrap gap-2">
            {bakilacakBolumler.map((b) => (
              <Button key={b.id} variant="secondary" size="lg" className="h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal" disabled={bekliyor} onClick={() => setSoru(b.sayimda ? { tur: "orada", bolum: b.id, ad: b.ad } : { tur: "ekle", bolum: b.id, ad: b.ad })} data-baska-bolum={b.id}>
                {b.sayimda ? <RotateCcw size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                <span className="min-w-0 [overflow-wrap:anywhere]">{b.sayimda ? m.baska.oradaSay(b.ad) : m.baska.bolumuEkle(b.ad)}</span>
              </Button>
            ))}
          </div>
          <Checkbox label={m.baska.isaret(baska.length)} checked={isaretli.includes(baskaMi)} onChange={(e) => isaretle(baskaMi, e.target.checked)} className="min-h-11 py-1 font-medium" data-onay-isareti="baska" />
        </Kutu>
      ) : null}

      {girmeyen.length && girmeyenIsareti ? (
        <Kutu ton="warn" baslik={m.girmeyen.baslik(girmeyen.length)} aciklama={m.girmeyen.aciklama} veri="disarida">
          <ParcaliListe dil={dil} liste={girmeyen}>
            {(x) => (
              <li key={x.urunId} className="py-1.5" data-girmeyen-urun={x.urunId}>
                <UrunAdi x={x} />
                <p className="text-sm text-ink-mute [overflow-wrap:anywhere]">
                  {om.sayilan}: {sayiYaz(x.girmeyen, dil)}
                </p>
                {x.hesap.disarida ? <p className="text-sm text-ink-mute [overflow-wrap:anywhere]">{m.disarida[x.hesap.disarida]}</p> : null}
              </li>
            )}
          </ParcaliListe>
          <Checkbox label={m.girmeyen.isaret(girmeyen.length)} checked={isaretli.includes(girmeyenIsareti)} onChange={(e) => isaretle(girmeyenIsareti, e.target.checked)} className="min-h-11 py-1 font-medium" data-onay-isareti="disarida" />
        </Kutu>
      ) : null}

      {bulgular.noktalar ? <OnayNoktalariBlogu noktalar={bulgular.noktalar} karar="degistirme" isaretli={isaretli} isaretle={isaretle} dil={dil} yerel={yerel} yol={`${MAGAZA_SAYIM_YOLU}/${belgeId}`} onGor={goster} isaretOf={isaretOf} /> : null}
      {onay.telefonlaSayildi ? (
        <p className="text-sm text-ink-mute" data-telefon-notu="">
          {onayNoktalariMetni[dil].cevrimdisiNotu}
        </p>
      ) : null}

      <section ref={liste} tabIndex={-1} className="flex scroll-mt-20 flex-col gap-2 focus:outline-none" aria-labelledby="bolum-urunleri" data-onay-urunleri={suzulen.length}>
        <div className="flex flex-wrap items-center gap-x-3">
          <h3 id="bolum-urunleri" className="text-base font-semibold text-ink">
            {suzgec === null ? m.satirlar.baslik : suzgec === "kalan" ? m.toplam.kalanGor : om.suzgec[suzgec]}
          </h3>
          {suzgec === null ? null : (
            <button type="button" onClick={() => setSuzgec(null)} className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-accent-ink underline underline-offset-2" data-hepsini-goster="">
              {m.satirlar.hepsiniGoster}
            </button>
          )}
        </div>
        {suzgec === "bilinmeyen" && onay.bilinmeyenler.length ? (
          <p className="text-sm text-ink-mute" data-barkod-duzelt-notu="">
            {barkodDuzeltmeMetinleri(dil).sayimKapali(om.saymayaDevam)}
          </p>
        ) : null}
        {suzgec !== "bilinmeyen" && suzulen.length ? (
          <p className="text-sm text-ink-mute" data-barkod-duzelt-notu="urun">
            {barkodDuzeltmeMetinleri(dil).urun.sayimKapali(om.saymayaDevam)}
          </p>
        ) : null}
        {suzgec === "bilinmeyen" ? (
          <ul className="flex flex-col divide-y divide-line" data-bilinmeyenler="">
            {onay.bilinmeyenler.map((x) => (
              <li key={x.barkod} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className="min-w-0 flex-1 font-medium break-all text-ink">{x.barkod}</span>
                <span className="shrink-0 text-ink-mute tabular-nums">
                  {om.sayilan}: {sayiYaz(x.sayilan, dil)}
                </span>
                {urunEkle ? <UrunEkleBaglantisi barkod={x.barkod} dil={dil} /> : null}
              </li>
            ))}
          </ul>
        ) : suzulen.length ? (
          <ParcaliListe key={suzgec ?? ""} dil={dil} liste={suzulen} aranir>
            {(x) => <UrunSatiri key={x.urunId} x={x} m={m} dil={dil} yerel={yerel} adOf={adOf} onceki={onceki.get(x.urunId)} />}
          </ParcaliListe>
        ) : (
          <p className="rounded-card bg-sunken px-4 py-4 text-center text-sm text-ink-mute">{m.satirlar.gorunenYok}</p>
        )}
        {onay.degismeyen ? <p className="text-sm text-ink-mute" data-degismeyen={onay.degismeyen}>{m.satirlar.degismeyen(onay.degismeyen)}</p> : null}
        {onay.sigmayan ? <p className="text-sm text-ink-mute" data-sigmayan={onay.sigmayan}>{m.satirlar.sigmayan(onay.sigmayan)}</p> : null}
      </section>

      {cikarilan.length ? (
        <Kutu ton="duz" baslik={m.cikarilan.baslik(cikarilan.length)} aciklama={m.cikarilan.aciklama} veri="cikarilan">
          <ParcaliListe dil={dil} liste={cikarilan}>
            {(x) => (
              <li key={x.urunId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5" data-cikarilan-urun={x.urunId}>
                <div className="min-w-0 flex-1 basis-40">
                  <UrunAdi x={x} />
                </div>
                <Button variant="secondary" size="sm" disabled={bekliyor} onClick={() => cikar([x.urunId], false)} aria-label={m.cikarilan.geriAlAd(x.ad)}>
                  {m.cikarilan.geriAl}
                </Button>
              </li>
            )}
          </ParcaliListe>
        </Kutu>
      ) : null}

      {hataMetni && !soru && !acik ? (
        <Uyari ton="bad" alert>
          {hataMetni}
        </Uyari>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button variant="primary" size="lg" disabled={!etkin} onClick={() => setAcik(true)} data-onayla="">
          <CheckCircle2 size={18} aria-hidden="true" />
          {om.onayla}
        </Button>
        {onay.hicbiriKasadaYok ? null : belgeBekler ? (
          <p className="text-sm text-ink-mute" data-onay-engeli={belgeBekler}>
            {onayNoktalariMetni[dil][belgeBekler]}
          </p>
        ) : engel ? (
          <p className="text-sm text-ink-mute" data-onay-engeli={engel.ne}>
            {m.engel[engel.ne]}
          </p>
        ) : bakildi ? null : (
          <p className="text-sm text-ink-mute">{m.isaretleyin}</p>
        )}
      </div>

      <Dialog open={soru !== null} onClose={pencereKapat} title={soruMetni?.baslik ?? ""} description={soruMetni?.aciklama} closeLabel={om.kapat} size="sm" footer={pencereDugmeleri(soruMetni?.dugme ?? "", soruyuYap, "data-soru-onay")}>
        <div className="flex flex-col gap-3" lang={dil}>
          {hataMetni ? (
            <Uyari ton="bad" alert>
              {hataMetni}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
      <Dialog open={acik} onClose={pencereKapat} title={om.onayPencereBaslik} description={om.onayGeriAlinmaz} closeLabel={om.kapat} size="sm" footer={pencereDugmeleri(bekliyor ? om.onaylaniyor : om.onayla, onayla, "data-onay-onay", !etkin)}>
        <div className="flex flex-col gap-3" lang={dil} data-onay-penceresi="">
          <ul className="flex flex-col gap-1.5 text-sm text-ink">
            {toplam.yerlesen.urun ? <li>{m.pencere.yerlesen(toplam.yerlesen.urun, toplam.yerlesen.adet)}</li> : null}
            <li data-pencere-fark={toplam.fazla.adet - toplam.eksik.adet}>{toplam.eksik.adet || toplam.fazla.adet ? m.pencere.fark(toplam.eksik.adet, toplam.fazla.adet) : m.bulunamayan.etkisiz}</li>
            {cikis?.urun ? (
              <li>
                {m.toplam.cikis}: {m.toplam.deger(cikis.urun, cikis.adet)}
              </li>
            ) : null}
            {sayilmayan.urun ? <li>{m.pencere.kalan(sayilmayan.urun, sayilmayan.adet)}</li> : null}
            <li className="text-ink-mute">{m.pencere.oteki}</li>
          </ul>
          {egitim ? <Uyari ton="warn">{om.egitimUyarisi}</Uyari> : null}
          {denemeUyari ? <DenemeUyarisi tur={denemeUyari} dil={dil} /> : null}
          {hataMetni ? (
            <Uyari ton="bad" alert>
              {hataMetni}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
    </section>
  );
}

/** Süzülen ürünler; Bölümsüz'de kalanlarda eksiler önce */
function suzgecle(l: readonly Satir[], suzgec: Suzgec, b: { azalanlar: number[]; artanlar: number[]; hesapsizlar: number[] }): Satir[] {
  const ile = (ids: readonly number[]) => {
    const k = new Set(ids);
    return l.filter((x) => k.has(x.urunId));
  };
  switch (suzgec) {
    case "azalan":
      return ile(b.azalanlar);
    case "artan":
      return ile(b.artanlar);
    case "hesapsiz":
      return ile(b.hesapsizlar);
    case "kasada_yok":
      return l.filter((x) => x.kasadaYok);
    case "kalan":
      return l.filter((x) => x.sonuc?.durum === "tamam" && x.sonuc.bolumsuzSonra !== 0).sort((x, y) => Number(y.sonuc!.bolumsuzSonra < 0) - Number(x.sonuc!.bolumsuzSonra < 0));
    default:
      return l.filter((x) => !x.cikarildi);
  }
}

function Toplam({ ad, veri, t, deger, yok, children }: { ad: string; veri: string; t: { urun: number; adet: number }; deger: (urun: number, adet: number) => string; yok: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-card bg-sunken px-3 py-2.5" data-toplam={veri} data-adet={t.adet}>
      <dt className="text-[13px] text-ink-mute">{ad}</dt>
      <dd className="text-sm font-semibold text-ink tabular-nums [overflow-wrap:anywhere]">
        {t.urun ? deger(t.urun, t.adet) : yok}
        {children}
      </dd>
    </div>
  );
}

function Kutu({ ton, baslik, aciklama, veri, children }: { ton: "warn" | "duz"; baslik: string; aciklama: string; veri: string; children: ReactNode }) {
  return (
    <section className={cn("flex flex-col gap-2 rounded-card px-4 py-3 text-sm text-ink", ton === "warn" ? "bg-warn-soft" : "bg-sunken")} aria-label={baslik} data-onay-kutusu={veri}>
      <div>
        <h3 className="text-base font-semibold">{baslik}</h3>
        <p className="text-ink-soft">{aciklama}</p>
      </div>
      {children}
    </section>
  );
}

function Secenek({ ad, deger, secili, baslik, rozet, aciklama, onSec }: { ad: string; deger: string; secili: boolean; baslik: string; rozet?: string; aciklama: string; onSec: () => void }) {
  return (
    <label className="flex min-h-14 cursor-pointer items-start gap-3 rounded-card bg-surface px-4 py-3 ring-1 ring-line has-[:checked]:bg-accent-soft has-[:checked]:ring-accent has-[:focus-visible]:ring-2">
      <input type="radio" name={ad} value={deger} checked={secili} onChange={onSec} className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]" data-yanit={deger} />
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 font-medium text-ink">
          {baslik}
          {rozet ? <Badge tone="green">{rozet}</Badge> : null}
        </span>
        <span className="block text-sm text-ink-mute">{aciklama}</span>
      </span>
    </label>
  );
}

/** Uzun liste telefonda parça parça açılır; çok ürünlü listede arama */
function ParcaliListe({ dil, liste, aranir = false, children }: { dil: SubeDili; liste: readonly Satir[]; aranir?: boolean; children: (x: Satir) => ReactNode }) {
  const om = onayMetinleri(dil);
  const m = bolumSayimiMetni(dil, false).onay.satirlar;
  const [boy, setBoy] = useState(SATIR_BOYU);
  const [ara, setAra] = useState("");
  const q = ara.trim().toLocaleLowerCase(dil);
  const bulunan = q ? liste.filter((x) => x.ad.toLocaleLowerCase(dil).includes(q) || x.barkod?.includes(ara.trim()) || x.sku?.toLocaleLowerCase(dil).includes(q)) : liste;
  return (
    <>
      {aranir && liste.length > SATIR_BOYU ? (
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-medium text-ink-soft">{om.ara}</span>
          <input type="search" value={ara} onChange={(e) => setAra(e.target.value)} maxLength={80} placeholder={om.araYerTutucu} autoComplete="off" className={cn(fieldControl, "h-11")} data-onay-arama="" />
        </label>
      ) : null}
      {bulunan.length ? <ul className="flex flex-col divide-y divide-line">{bulunan.slice(0, boy).map(children)}</ul> : <p className="py-3 text-center text-sm text-ink-mute">{om.bosArama}</p>}
      {bulunan.length > boy ? (
        <Button variant="secondary" size="lg" className="self-start" onClick={() => setBoy((n) => n + SATIR_BOYU)} data-daha="">
          {m.daha(Math.min(SATIR_BOYU, bulunan.length - boy))}
        </Button>
      ) : null}
    </>
  );
}

function UrunAdi({ x }: { x: Satir }) {
  const alt = [x.nitelik, x.barkod ?? (x.sku ? skuGosterimi(x.sku) : null)].filter(Boolean).join(" · ");
  return (
    <span className="block min-w-0 [overflow-wrap:anywhere]">
      <span className="block font-medium text-ink">{x.ad}</span>
      {alt ? <span className="block text-xs text-ink-mute">{alt}</span> : null}
    </span>
  );
}

function UrunSatiri({ x, m, dil, yerel, adOf, onceki }: { x: Satir; m: BolumSayimiMetinleri["onay"]; dil: SubeDili; yerel: string; adOf: (id: number) => string; onceki?: OncekiKayit }) {
  const r = x.sonuc;
  const neden = x.kasadaYok ? m.kasadaYok : x.hesap.disarida ? m.disarida[x.hesap.disarida] : r ? null : m.kasaYanitsiz;
  const birak = x.cevap.bulunamayan === "birak";
  return (
    <li className="flex flex-col gap-1 py-2.5 text-sm" data-onay-urunu={x.urunId} data-fark={r?.durum === "tamam" ? r.fark : undefined} data-durum={r?.durum}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <UrunAdi x={x} />
        {r?.durum === "yanit" ? <Badge tone="amber">{m.satirlar.yanitBekliyor}</Badge> : r?.durum === "yeniden" ? <Badge tone="amber">{m.satirlar.bastanSayilmali}</Badge> : null}
      </div>
      <ul className="flex flex-col text-ink-soft tabular-nums [overflow-wrap:anywhere]">
        {x.hesap.bolumler.map((b) => (
          <li key={b.id} data-satir-bolumu={b.id}>
            {adOf(b.id)}: {bolumCumlesi(b, m, birak)}
          </li>
        ))}
        {r?.durum === "tamam" ? (
          <>
            {r.yerlesen > 0 ? <li>{m.satirlar.bolumsuzden(r.yerlesen)}</li> : r.yerlesen < 0 ? <li>{m.satirlar.bolumsuzEksi(-r.yerlesen)}</li> : null}
            <li className={cn("font-medium", r.fark === 0 ? "text-ink" : r.fark < 0 ? "text-bad" : "text-good")}>{r.fark === 0 ? m.satirlar.degismez : m.satirlar.degisir(r.toplam - r.fark, r.toplam, r.fark)}</li>
            {r.bolumsuzSonra !== 0 ? <li>{m.satirlar.bolumsuzKalan(r.bolumsuzSonra)}</li> : null}
            {x.hesap.yer?.hareket && r.bolumsuzSonra > 0 ? <li data-sayarken-satildi="">{m.satirlar.hareket}</li> : null}
          </>
        ) : null}
      </ul>
      {neden ? <p className="text-ink">{neden}</p> : null}
      {onceki && r?.durum === "tamam" && r.fark !== 0 ? <OncekiKayitNotu x={onceki} dil={dil} yerel={yerel} /> : null}
    </li>
  );
}

function bolumCumlesi(b: HesapBolumu, m: BolumSayimiMetinleri["onay"], birak: boolean): string {
  if (b.sayilan !== null) return [m.satirlar.bolum(b.kayitli, b.sayilan), b.mal === b.sayilan ? null : m.satirlar.simdi(b.mal)].filter(Boolean).join(" · ");
  const eksik = b.kayitli > b.mal;
  const ilk = eksik ? (birak ? m.satirlar.birakildi(b.kayitli) : m.satirlar.bulunamadi(b.kayitli)) : null;
  return [ilk, b.cikan ? m.satirlar.cikmis(b.cikan) : null, b.mal > 0 ? m.bulunamayan.gelen(b.mal) : null].filter(Boolean).join(" · ");
}
