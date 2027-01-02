"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { acmaIslemi, type AcmaIslemi } from "@/lib/perakende/acma-islemi";
import type { YerinAcikSayimi } from "@/lib/perakende/birlikte-sayim";
import { bolumAdiMetinleri } from "@/lib/perakende/bolum-adi-metin";
import { HAZIR_BOLUM, NUMARA_YOK, numaraliBolum, siradakiNumaralar, type BolumNumaralari } from "@/lib/perakende/bolum-numarasi";
import { depoBolumuHatasi } from "@/lib/perakende/depo-bolumu-metin";
import { adAnahtari } from "@/lib/perakende/ic-depo";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { bolumSayimiMetni } from "@/lib/perakende/magaza-bolum-sayimi-metin";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import { acikSayimYolu, bolumlerYolu, MAGAZA_SAYIM_YOLU, sayimToplaYolu } from "@/lib/perakende/magaza-ekranlari";
import { sayilacakSira, yerAnahtari, type SayilacakBolum, type SonTamSayim } from "@/lib/perakende/sayim-acma";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import type { KategoriDugumu } from "@/lib/perakende/sayim-sozluk";
import { sayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, uyariOku, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { magazaSayimiAc } from "@/server/actions/magaza-sayim";

import { sonBolumuYaz, useSonBolumler } from "./bolum-secici";
import { Uyari } from "./sayim-bitir";

/*
 * Sayım aç formu (KP-48a): tam ya da kategori; kategori sayımında kategori ağacından en az bir yol (üst seviye seçilirse altı da kapsamda,
 * altları ayrıca işaretlenmez). Açılış sayımı yalnız sunucu izin verdiyse görünür. Sayılan yer (`depolar`: sunucunun
 * depoSecenekleri'si; boşsa seçim HİÇ çizilmez): ilk seçenek Mağaza; açılış sayımı işaretliyken Mağaza'ya kilitlenir. Mağazada
 * uygulanmış sayım yokken (`acilisBekleniyor`) açılış sayımı olmayan sayımda uyarı: onaylanınca açılış sayımı ve dosyadan
 * yükleme kapanır. Metinler şubenin dilinde
 *
 * Bölüm sayımı her yerde açılır ve seçili gelir (açılış sayımı bekleyen mağazada tam sayım önde: başka sayım açılış sayımını kapatır).
 * Bölümler büyük düğmelerdir: ad ve son sayım günü, adet yazılmaz (kör sayım). Ad yazılmaz, sistem verir (bolum-numarasi.ts): bölümü
 * olmayan yerde ilk üçü hazırdır, varsa sıradaki numarayla tek düğme. Seçilen yeni bölüm sayım açılırken kaydedilir, seçilmeyen hiç
 * kaydedilmez. `secim`: bölümler sayfasındaki "Bu bölümü say". Yakında tam sayılmış yerin yeni tam sayımında, toplanmayacağı
 * söylenir (engellemez).
 *
 * Yanıtı gelmeyen açma aynı seçimle yinelenince aynı numarayla gider (acma-islemi.ts): açılmış sayıma girilir
 */

/** Bu kadar bölümden fazlasında arama kutusu görünür */
const ARAMA_ESIGI = 12;

type FormKapsami = "tam" | "kategori" | "bolum";
/** Yerin daha kaydedilmemiş bölümleri: düğmeyle eklenen ve seçili numaralar */
interface YeniNumaralar {
  eklenen: readonly number[];
  secili: readonly number[];
}
/** Bölüm düğmesinin işaret kutusu */
const KUTU = "mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]";
const YENI_YOK: YeniNumaralar = { eklenen: [], secili: [] };
const artan = (l: readonly number[]) => [...l].sort((a, b) => a - b);

export function SayimAcFormu({
  sube,
  dil,
  kategoriler,
  acilisSecilebilir,
  acilisBekleniyor = false,
  depolar = [],
  bolumler = {},
  numaralar = {},
  sonTam = {},
  duzenler = false,
  secim,
  acikler = [],
}: {
  sube: string;
  dil: SubeDili;
  kategoriler: KategoriDugumu[];
  acilisSecilebilir: boolean;
  acilisBekleniyor?: boolean;
  depolar?: readonly { id: number; ad: string }[];
  /** Yer (`yerAnahtari`) → bölümleri, ada göre; arşivdekiler gösterilmez */
  bolumler?: Readonly<Record<string, readonly SayilacakBolum[]>>;
  /** Yer → verilmiş ve eski sayımlara ayrılmış bölüm numaraları */
  numaralar?: Readonly<Record<string, BolumNumaralari>>;
  /** Yer → son iki haftadaki en yeni tam sayımı */
  sonTam?: Readonly<Record<string, SonTamSayim>>;
  /** `stok.onay`: bölümler ve toplama sayfalarının bağlantısı */
  duzenler?: boolean;
  /** `yer` null: Mağaza */
  secim?: { yer: number | null; bolum: number } | null;
  /** Açık sayımı olan yerler: yenisi açılmaz, katılınır */
  acikler?: readonly YerinAcikSayimi[];
}) {
  const m = sayimMetinleri(dil);
  const mb = magazaBolumleriMetinleri(dil);
  const bolumluMu = (yer: number | null) => !!bolumler[yerAnahtari(yer)]?.some((b) => !b.arsiv);
  const bolumluDepolar = depolar.filter((d) => bolumluMu(d.id));
  const ilkSecim = secim && bolumler[yerAnahtari(secim.yer)]?.some((b) => b.id === secim.bolum && !b.arsiv) ? secim : null;
  const router = useRouter();
  // Açılış sayımı yapılmamış mağazada tam sayım önde kalır: başka sayım açılış sayımını kapatır
  const [kapsam, setKapsam] = useState<FormKapsami>(ilkSecim || !acilisBekleniyor ? "bolum" : "tam");
  const [secili, setSecili] = useState<Set<string>>(new Set());
  const [acilis, setAcilis] = useState(false);
  /** Sayılan yer ("": Mağaza): yalnız kişi değiştirir */
  const [sayilanYer, setSayilanYer] = useState(() => {
    if (ilkSecim) return ilkSecim.yer ? String(ilkSecim.yer) : "";
    // Mağaza sayılıyorsa boş yerle başlar
    const bos = acikler.some((a) => a.yer === null) ? depolar.find((d) => !acikler.some((a) => a.yer === d.id)) : undefined;
    return bos ? String(bos.id) : "";
  });
  // Açılış sayımı tek başına yapılır
  const acilisSecilir = acilisSecilebilir && !acikler.length;
  const acilisMi = kapsam === "tam" && acilisSecilir && acilis;
  const yerId = sayilanYer === "" || acilisMi ? null : Number(sayilanYer);
  const anahtar = yerAnahtari(yerId);
  const yerinAcigi = acikler.find((a) => a.yer === yerId);
  const acikNotu = (yer: number | null) => (acikler.some((a) => a.yer === yer) ? ` (${m.birlikte.yerNotu})` : "");
  const bm = bolumSayimiMetni(dil, yerId === null);
  const [seciliBolumler, setSeciliBolumler] = useState<ReadonlySet<number>>(() => new Set(ilkSecim ? [ilkSecim.bolum] : []));
  /** Yer başına */
  const [yeniler, setYeniler] = useState<Readonly<Record<string, YeniNumaralar>>>({});
  const [ara, setAra] = useState("");
  const sonlar = useSonBolumler(sube);
  /** `is`: isteğin numarası (aynı seçimle yinelenen açma aynı numaradır) */
  const [hata, setHata] = useState<{ metin: string; is?: string } | null>(null);
  /** Seçim eksik: yanıtı gelmemiş açmanın satırının yerine geçmez */
  const [eksik, setEksik] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();
  /** Yanıtı gelmemiş açma isteği. Next gizlenen sayfanın durumunu saklar: dönen kişinin isteği yenidir, eski sayımı getirmez */
  const islem = useRef<AcmaIslemi | null>(null);
  useLayoutEffect(() => () => void (islem.current = null), []);

  const ustSecili = (yol: string) => [...secili].some((s) => yol !== s && yol.startsWith(`${s} > `));
  const degistir = (yol: string) =>
    setSecili((eski) => {
      const yeni = new Set([...eski].filter((s) => !s.startsWith(`${yol} > `)));
      if (yeni.has(yol)) yeni.delete(yol);
      else yeni.add(yol);
      return yeni;
    });

  /** Sayılan yerin bölümleri; başka yerin işaretleri sayılmaz */
  const yerinBolumleri = sayilacakSira([...(bolumler[anahtar] ?? [])], sonlar);
  const am = bolumAdiMetinleri(dil);
  const { dolu, ayrilan } = numaralar[anahtar] ?? NUMARA_YOK;
  const yeni = yeniler[anahtar] ?? YENI_YOK;
  /** Kaydedilmemiş bölümlerin numaraları; sıradaki numara bunlardan sonra gelir */
  const yeniNumaralar = artan([...new Set([...(yerinBolumleri.length ? [] : siradakiNumaralar(HAZIR_BOLUM, dolu, ayrilan)), ...yeni.eklenen])]);
  const [siradaki] = siradakiNumaralar(1, [...dolu, ...yeniNumaralar], ayrilan);
  const yeniYaz = (y: Partial<YeniNumaralar>) => setYeniler((l) => ({ ...l, [anahtar]: { ...(l[anahtar] ?? YENI_YOK), ...y } }));
  const numaraDegistir = (n: number) => yeniYaz({ secili: yeni.secili.includes(n) ? yeni.secili.filter((x) => x !== n) : [...yeni.secili, n] });
  const sayilacaklar = yerinBolumleri.filter((b) => seciliBolumler.has(b.id)).map((b) => b.id);
  const q = adAnahtari(ara);
  const gorunenBolumler = q ? yerinBolumleri.filter((b) => adAnahtari(b.ad).includes(q)) : yerinBolumleri;
  const kapsamSec = (k: FormKapsami) => {
    setKapsam(k);
    setHata(yeniDeneme);
    setEksik(null);
  };
  const bolumDegistir = (id: number) =>
    setSeciliBolumler((eski) => {
      const yeni = new Set(eski);
      if (!yeni.delete(id)) yeni.add(id);
      return yeni;
    });

  const gonder = () => {
    setHata(yeniDeneme);
    const bos = kapsam === "kategori" && !secili.size ? m.kategoriSecin : kapsam === "bolum" && !sayilacaklar.length && !yeni.secili.length ? bm.ac.secin : null;
    setEksik(bos);
    if (bos) return;
    basla(async () => {
      // Seçimler sıralı gider: işaretleme sırası değişince aynı istek yeni numara almasın
      // Yer yalnız seçilmiş bir depoyken gider (deposuz sayım bugünküyle aynı); açılış sayımı yalnız Mağaza'da
      const depo = depolar.length && yerId !== null ? { depo: yerId } : {};
      const girdi =
        kapsam === "bolum"
          ? { kapsam: "bolum", ...(sayilacaklar.length ? { bolumler: sayilacaklar } : {}), ...(yeni.secili.length ? { yeni: artan(yeni.secili) } : {}), ...depo }
          : kapsam === "kategori"
            ? { kapsam: "bolum", kategoriler: [...secili].sort(), ...depo }
            : { kapsam, acilis: acilisSecilir && acilis, ...depo };
      const istek = acmaIslemi(islem.current, girdi);
      islem.current = istek;
      const r = await eylemSonucu(() => magazaSayimiAc(sube, girdi, istek.no), "kayit");
      const dustu = (metin: string) => setHata(denemeHatasi({ metin, is: istek.no }));
      if (r.ok) {
        islem.current = null;
        // Next formu saklar: dönen kişi açılmış sayımın uyarısını görmesin
        setHata(null);
        if (kapsam === "bolum") for (const id of [...(r.bolumler ?? sayilacaklar)].reverse()) sonBolumuYaz(sube, id);
        router.push(`${MAGAZA_SAYIM_YOLU}/${r.id}`);
      } else if ("error" in r) dustu(depoBolumuHatasi(dil, r.error));
      else if (r.kod === "acik_sayim_var" && r.acikId) {
        setHata(null);
        router.push(acikSayimYolu(r.acikId));
      } else if (r.kod === "bolum_bu_arada") {
        // Seçilen numara artık başkasının saydığı bölüm olabilir: güncel listeden yeniden seçilir
        yeniYaz(YENI_YOK);
        dustu(depoBolumuHatasi(dil, r.metin));
        router.refresh();
      } else if (r.depo) dustu(icDepoMetinleri(dil).hata[r.depo]);
      else if (r.kod === "genel" && (kapsam === "bolum" || uyariOku(r.metin))) dustu(depoBolumuHatasi(dil, r.metin));
      else dustu(m.acmaHatasi[r.kod] ?? m.acmaHatasi.genel);
    });
  };

  /** Seçili depoda her kapsamın neyi saydığı ("Mağaza"da bugünkü açıklama) */
  const depoda = yerId !== null;
  const yerAdi = depolar.find((d) => d.id === yerId)?.ad ?? m.magaza;
  const yakinTam = kapsam === "tam" && !acilisMi ? sonTam[anahtar] : undefined;
  const secenek = (deger: FormKapsami, ad: string, aciklama: string) => (
    <label
      className={cn(
        "flex min-h-14 cursor-pointer items-start gap-3 rounded-card px-4 py-3 ring-1 ring-line has-[:checked]:bg-accent-soft has-[:checked]:ring-accent has-[:focus-visible]:ring-2",
      )}
      data-kapsam-secenegi={deger}
    >
      <input type="radio" name="kapsam" value={deger} checked={kapsam === deger} onChange={() => kapsamSec(deger)} className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]" />
      <span className="min-w-0">
        <span className="block font-medium text-ink">{ad}</span>
        <span className="block text-sm text-ink-mute">{aciklama}</span>
        {deger === "tam" && kapsam === "tam" && !acilisMi && !yakinTam && (depoda ? bolumluDepolar.length : bolumluMu(null)) ? <span className="mt-1 block text-sm text-ink">{bm.ac.tamNotu}</span> : null}
      </span>
    </label>
  );
  const yerSecimi =
    depolar.length ? (
      <div className="flex flex-col gap-1" data-barkod-yok="">
        <label htmlFor="sayim-yer" className="text-[13px] font-medium text-ink-soft">
          {m.sayilanYer}
        </label>
        <select
          id="sayim-yer"
          value={acilisMi ? "" : sayilanYer}
          disabled={acilisMi}
          onChange={(e) => {
            setSayilanYer(e.target.value);
            setAra("");
            setHata(yeniDeneme);
            setEksik(null);
          }}
          className={cn(fieldControl, "h-11")}
          data-yer-secimi="sayim-yer"
        >
          <option value="">{`${m.magaza}${acikNotu(null)}`}</option>
          {depolar.map((d) => (
            <option key={d.id} value={String(d.id)}>
              {`${d.ad}${acikNotu(d.id)}`}
            </option>
          ))}
        </select>
        {acilisMi ? <p className="text-sm text-ink-mute">{m.acilisMagazada}</p> : null}
      </div>
    ) : null;

  const kart = (kutu: ReactNode, ad: string, not?: string) => (
    <label className="flex h-full min-h-14 cursor-pointer touch-manipulation items-start gap-3 rounded-card bg-surface px-3 py-2.5 ring-1 ring-line ring-inset hover:bg-sunken has-[:checked]:bg-accent-soft has-[:checked]:ring-accent has-[:focus-visible]:ring-2">
      {kutu}
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-ink [overflow-wrap:anywhere]">{ad}</span>
        {not ? <span className="block text-xs text-ink-mute">{not}</span> : null}
      </span>
    </label>
  );

  // Seçili yerin sayımı sürüyor: form yerine katılma
  if (yerinAcigi)
    return (
      <div className="flex max-w-xl flex-col gap-5">
        {yerSecimi}
        <section className="flex flex-col items-start gap-3 rounded-card bg-accent-soft p-4 ring-1 ring-accent" role="status" data-yerin-acik-sayimi={yerinAcigi.id}>
          <p className="text-sm text-ink [overflow-wrap:anywhere]">{yerinAcigi.durum === "sayiliyor" ? m.birlikte.yerdeSuruyor(yerAdi, yerinAcigi.id, yerinAcigi.tur, bolumluMu(yerId)) : m.birlikte.yerdeBekliyor(yerAdi, yerinAcigi.id)}</p>
          <ButtonLink href={`${MAGAZA_SAYIM_YOLU}/${yerinAcigi.id}`} variant="primary" size="lg" data-sayima-katil={yerinAcigi.id}>
            {yerinAcigi.durum === "sayiliyor" ? m.birlikte.katil(yerAdi) : m.birlikte.bekleyeneGit}
          </ButtonLink>
        </section>
      </div>
    );

  return (
    <form
      className="flex max-w-xl flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        gonder();
      }}
    >
      {yerSecimi}
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium text-ink">{m.kapsamSoru}</legend>
        {secenek("bolum", bm.ad, kapsam === "bolum" ? bm.ac.kapsam.bolum : bm.ac.aciklama)}
        {secenek("tam", m.tam, depoda && bolumluDepolar.length ? bm.ac.kapsam.tam : m.tamAciklama)}
        {secenek("kategori", m.bolum, depoda && bolumluDepolar.length ? bm.ac.kapsam.kategori : m.bolumAciklama)}
      </fieldset>
      {yakinTam ? (
        <div className="flex flex-col items-start gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" role="status" data-son-tam-sayim={yakinTam.id}>
          <p className="[overflow-wrap:anywhere]">{mb.sonTam(yerAdi, yakinTam.gun, yakinTam.id)}</p>
          <Button
            variant="secondary"
            size="lg"
            className="h-auto min-h-11 py-2 whitespace-normal"
            onClick={() => kapsamSec("bolum")}
            data-bolum-sayimina=""
          >
            {mb.bolumSayimina}
          </Button>
        </div>
      ) : null}
      {kapsam === "bolum" ? (
        <>
          <fieldset className="flex flex-col gap-3" data-bolum-secimi="">
            <legend className="mb-1 text-sm font-medium text-ink">
              {bm.ac.bolumler}
              {depolar.length ? `: ${yerAdi}` : null}
            </legend>
            <p className="text-sm text-ink" data-bolum-kurali="">
              {mb.kural}
            </p>
            {yerinBolumleri.length ? null : <p className="text-sm text-ink">{am.bolumYok}</p>}
            {ayrilan.length ? (
              <p className="text-sm text-ink-mute" data-ayrilan-numaralar="">
                {am.ayrilan(...ayrilan)}
                {duzenler ? (
                  <>
                    {" "}
                    <Link href={sayimToplaYolu(yerId)} className="inline-flex min-h-11 items-center font-medium text-accent-ink underline underline-offset-2" data-sayimlari-topla="">
                      {sayimToplaMetinleri(dil).dugme}
                    </Link>
                  </>
                ) : null}
              </p>
            ) : null}
            <p className="text-sm text-ink-mute">{bm.ac.not}</p>
            {depolar.length ? <p className="text-sm text-ink-mute">{bm.ac.transfer}</p> : null}
            {yerinBolumleri.length > ARAMA_ESIGI ? (
              <label className="flex flex-col gap-1">
                <span className="text-[13px] font-medium text-ink-soft">{mb.ara}</span>
                <input type="search" value={ara} onChange={(e) => setAra(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} maxLength={80} autoComplete="off" className={cn(fieldControl, "h-11")} data-bolum-arama="" />
              </label>
            ) : null}
            {yerinBolumleri.length > 1 ? (
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                onClick={() => setSeciliBolumler(new Set(sayilacaklar.length === yerinBolumleri.length ? [] : yerinBolumleri.map((b) => b.id)))}
                data-hepsini-sec=""
              >
                {sayilacaklar.length === yerinBolumleri.length ? bm.ac.hicbiri : bm.ac.hepsi}
              </Button>
            ) : null}
            <ul className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2" data-sayilacak-bolumler="">
              {gorunenBolumler.map((b) => (
                <li key={b.id}>
                  {kart(
                    <input type="checkbox" checked={seciliBolumler.has(b.id)} onChange={() => bolumDegistir(b.id)} className={KUTU} data-sayilacak-bolum={b.id} />,
                    b.ad,
                    b.gun ? mb.sonSayim(b.gun) : mb.hicSayilmadi,
                  )}
                </li>
              ))}
              {yeniNumaralar.map((n) => (
                <li key={`yeni-${n}`}>{kart(<input type="checkbox" checked={yeni.secili.includes(n)} onChange={() => numaraDegistir(n)} className={KUTU} data-yeni-numara={n} />, numaraliBolum(dil, n))}</li>
              ))}
            </ul>
            {yerinBolumleri.length || yeniNumaralar.every((n) => yeni.secili.includes(n)) ? (
              <button
                type="button"
                onClick={() => yeniYaz({ eklenen: [...yeni.eklenen, siradaki], secili: [...yeni.secili, siradaki] })}
                data-yeni-bolum-ekle={siradaki}
                className="flex min-h-14 w-full cursor-pointer touch-manipulation items-center gap-3 rounded-card border border-dashed border-line-strong px-3 py-2.5 text-left font-medium text-ink hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                <Plus size={18} className="shrink-0" aria-hidden="true" />
                {am.yeniEkle(numaraliBolum(dil, siradaki))}
              </button>
            ) : null}
            {q && !gorunenBolumler.length ? <p className="text-sm text-ink-mute">{mb.bulunamadi}</p> : null}
            {duzenler && yerinBolumleri.length ? (
              <Link href={bolumlerYolu(yerId)} className="inline-flex min-h-11 items-center self-start text-sm font-medium text-accent-ink underline underline-offset-2" data-bolumleri-duzenle="">
                {mb.duzenle}
              </Link>
            ) : null}
          </fieldset>
        </>
      ) : kapsam === "kategori" ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-2 text-sm font-medium text-ink">{m.kategoriler}</legend>
          {kategoriler.length === 0 ? (
            <p className="text-sm text-ink-mute">{m.kategoriYok}</p>
          ) : (
            <ul className="flex max-h-[50vh] flex-col overflow-y-auto rounded-card bg-surface p-1 ring-1 ring-line" data-kategori-agaci="">
              {kategoriler.map((k) => {
                const kapsanan = ustSecili(k.yol);
                return (
                  <li key={k.yol}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 hover:bg-sunken" style={{ paddingInlineStart: `${12 + k.derinlik * 20}px` }}>
                      <input type="checkbox" checked={kapsanan || secili.has(k.yol)} disabled={kapsanan} onChange={() => degistir(k.yol)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">{k.ad}</span>
                      <span className="shrink-0 text-xs text-ink-mute tabular-nums">{m.urunSayisi(k.urun)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>
      ) : acilisSecilir ? (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-card px-4 py-3 ring-1 ring-line">
          <input type="checkbox" checked={acilis} onChange={(e) => setAcilis(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]" />
          <span className="min-w-0">
            <span className="block font-medium text-ink">{m.acilis}</span>
            <span className="block text-sm text-ink-mute">{m.acilisAciklama}</span>
          </span>
        </label>
      ) : null}
      {acilisBekleniyor && !acilisMi ? (
        <Uyari ton="warn">
          {m.acilisDegil.uyari} {acilisSecilir ? m.acilisDegil.isaretle : acilisSecilebilir ? m.acilisDegil.acikVar : m.acilisDegil.yetkiliAcar}
        </Uyari>
      ) : null}
      {hata ? (
        <p role="alert" className="text-sm text-bad">
          <KodluSatir metin={hata.metin} />
        </p>
      ) : null}
      {eksik ? (
        <p role="alert" className="text-sm text-bad">
          {eksik}
        </p>
      ) : null}
      <div>
        <Button type="submit" size="lg" disabled={bekliyor || (kapsam === "kategori" && kategoriler.length === 0)}>
          {bekliyor ? m.aciliyor : m.ac}
        </Button>
      </div>
    </form>
  );
}
