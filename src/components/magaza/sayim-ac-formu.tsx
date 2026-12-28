"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { bolumAdiMetinleri } from "@/lib/perakende/bolum-adi-metin";
import { depoBolumuHatasi } from "@/lib/perakende/depo-bolumu-metin";
import { adAnahtari } from "@/lib/perakende/ic-depo";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { bolumSayimiMetni } from "@/lib/perakende/magaza-bolum-sayimi-metin";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import { acikSayimYolu, bolumlerYolu, MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayilacakSira, yerAnahtari, type SayilacakBolum, type SonTamSayim } from "@/lib/perakende/sayim-acma";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import type { KategoriDugumu } from "@/lib/perakende/sayim-sozluk";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, uyariOku, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { magazaBolumuEkle } from "@/server/actions/magaza-depo-bolumu";
import { magazaSayimiAc } from "@/server/actions/magaza-sayim";

import { useAdOkutmasi } from "./ad-okutmasi";
import { sonBolumuYaz, useSonBolumler } from "./bolum-secici";
import { Uyari } from "./sayim-bitir";
import { YeniBolum } from "./yeni-bolum";

/*
 * Sayım aç formu (KP-48a): tam ya da kategori; kategori sayımında kategori ağacından en az bir yol (üst seviye seçilirse altı da kapsamda,
 * altları ayrıca işaretlenmez). Açılış sayımı yalnız sunucu izin verdiyse görünür. Sayılan yer (`depolar`: sunucunun
 * depoSecenekleri'si; boşsa seçim HİÇ çizilmez): ilk seçenek Mağaza; açılış sayımı işaretliyken Mağaza'ya kilitlenir. Mağazada
 * uygulanmış sayım yokken (`acilisBekleniyor`) açılış sayımı olmayan sayımda uyarı: onaylanınca açılış sayımı ve dosyadan
 * yükleme kapanır. Metinler şubenin dilinde
 *
 * Bölüm sayımı her yerde açılır (Mağaza'da ve iç depoda, yerin hiç bölümü yokken de: ad burada yazılır). Bölümler büyük
 * düğmelerdir: ad ve son sayım günü, adet yazılmaz (kör sayım). Mağaza'nın bölümü varsa bölüm sayımı seçili gelir. `secim`: bölümler
 * sayfasındaki "Bu bölümü say". Yakında tam sayılmış yerin yeni tam sayımında, toplanmayacağı söylenir (engellemez)
 */

/** Bu kadar bölümden fazlasında arama kutusu görünür */
const ARAMA_ESIGI = 12;

type FormKapsami = "tam" | "kategori" | "bolum";
export function SayimAcFormu({
  sube,
  dil,
  kategoriler,
  acilisSecilebilir,
  acilisBekleniyor = false,
  depolar = [],
  bolumler = {},
  oneriler = {},
  sonTam = {},
  duzenler = false,
  okuyucu,
  secim,
}: {
  sube: string;
  dil: SubeDili;
  kategoriler: KategoriDugumu[];
  acilisSecilebilir: boolean;
  acilisBekleniyor?: boolean;
  depolar?: readonly { id: number; ad: string }[];
  /** Yer (`yerAnahtari`) → bölümleri, arşivdekiler dahil, ada göre */
  bolumler?: Readonly<Record<string, readonly SayilacakBolum[]>>;
  /** Yer → eski raf notlarından bölüm adı önerileri */
  oneriler?: Readonly<Record<string, readonly string[]>>;
  /** Yer → son iki haftadaki en yeni tam sayımı */
  sonTam?: Readonly<Record<string, SonTamSayim>>;
  /** `stok.onay`: bölümler sayfasının bağlantısı */
  duzenler?: boolean;
  /** Barkod okuyucu etkin (okuyucuEtkin(şube)): ad yazılırken okutulan kod ada girmesin */
  okuyucu: boolean;
  /** `yer` null: Mağaza */
  secim?: { yer: number | null; bolum: number } | null;
}) {
  const m = sayimMetinleri(dil);
  const mb = magazaBolumleriMetinleri(dil);
  const bolumluMu = (yer: number | null) => !!bolumler[yerAnahtari(yer)]?.some((b) => !b.arsiv);
  const bolumluDepolar = depolar.filter((d) => bolumluMu(d.id));
  const ilkSecim = secim && bolumler[yerAnahtari(secim.yer)]?.some((b) => b.id === secim.bolum && !b.arsiv) ? secim : null;
  const router = useRouter();
  // Açılış sayımı yapılmamış mağazada tam sayım önde kalır: başka sayım açılış sayımını kapatır
  const [kapsam, setKapsam] = useState<FormKapsami>(ilkSecim || (bolumluMu(null) && !acilisBekleniyor) ? "bolum" : "tam");
  const [secili, setSecili] = useState<Set<string>>(new Set());
  const [acilis, setAcilis] = useState(false);
  /** Kişinin seçtiği yer; seçmediyse yok */
  const [secilenYer, setSecilenYer] = useState<string | null>(null);
  /** Bölümü olan yer kendiliğinden gelir; öteki kapsama dönünce sayılan yer kendiliğinden değişmiş olmasın */
  const bolumYeri = ilkSecim ? ilkSecim.yer : bolumluMu(null) ? null : (bolumluDepolar[0]?.id ?? null);
  const acilisMi = kapsam === "tam" && acilisSecilebilir && acilis;
  const sayilanYer = secilenYer ?? (kapsam === "bolum" && bolumYeri !== null ? String(bolumYeri) : "");
  const yerId = sayilanYer === "" || acilisMi ? null : Number(sayilanYer);
  const anahtar = yerAnahtari(yerId);
  const bm = bolumSayimiMetni(dil, yerId === null);
  const [seciliBolumler, setSeciliBolumler] = useState<ReadonlySet<number>>(() => new Set(ilkSecim ? [ilkSecim.bolum] : []));
  /** Burada eklenen ve arşivden geri gelen adlar, yer başına */
  const [eklenen, setEklenen] = useState<Readonly<Record<string, readonly SayilacakBolum[]>>>({});
  const [adFormu, setAdFormu] = useState(false);
  /** "Sayımı aç" denirken ad alanında yazılı kalanı bitirir (YeniBolum); onunla seçilen bölüm o çizimin seçiminde yoktur */
  const yarimAd = useRef<(() => Promise<string | null>) | null>(null);
  const yarimdan = useRef<number[]>([]);
  const adEklendi = useRef(false);
  const [ara, setAra] = useState("");
  const sonlar = useSonBolumler(sube);
  /** `is`: açılmak istenen sayım; `once`: bu hatadan önce yazılan adım (bölüm eklendi), hatanın önüne yazılır */
  const [hata, setHata] = useState<{ metin: string; is?: string; once?: string } | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const ustSecili = (yol: string) => [...secili].some((s) => yol !== s && yol.startsWith(`${s} > `));
  const degistir = (yol: string) =>
    setSecili((eski) => {
      const yeni = new Set([...eski].filter((s) => !s.startsWith(`${yol} > `)));
      if (yeni.has(yol)) yeni.delete(yol);
      else yeni.add(yol);
      return yeni;
    });

  /** Sayılan yerin bölümleri; başka yerin işaretleri sayılmaz */
  const yerinHepsi = [...new Map([...(bolumler[anahtar] ?? []), ...(eklenen[anahtar] ?? [])].map((b) => [b.id, b])).values()];
  const yerinBolumleri = sayilacakSira(yerinHepsi, sonlar);
  const am = bolumAdiMetinleri(dil);
  const adAcik = kapsam === "bolum" && (adFormu || !yerinBolumleri.length);
  const { okutulan, temizle } = useAdOkutmasi(okuyucu && adAcik);
  const sayilacaklar = yerinBolumleri.filter((b) => seciliBolumler.has(b.id)).map((b) => b.id);
  const q = adAnahtari(ara);
  const gorunenBolumler = q ? yerinBolumleri.filter((b) => adAnahtari(b.ad).includes(q)) : yerinBolumleri;
  const bolumSec = (id: number) => {
    yarimdan.current.push(id);
    setSeciliBolumler((l) => new Set([...l, id]));
    setHata(null);
  };
  const bolumEkle = async (ad: string): Promise<string | null> => {
    const r = await eylemSonucu(() => magazaBolumuEkle(sube, yerId, ad), "kayit");
    if (!r.ok) return depoBolumuHatasi(dil, r.error);
    const onceki = yerinHepsi.find((b) => b.id === r.data.id);
    setEklenen((l) => ({ ...l, [anahtar]: [...(l[anahtar] ?? []), { id: r.data.id, ad: r.data.ad, an: onceki?.an ?? null, gun: onceki?.gun ?? null }] }));
    sonBolumuYaz(sube, r.data.id);
    adEklendi.current = true;
    bolumSec(r.data.id);
    return null;
  };
  const kapsamSec = (k: FormKapsami) => {
    setKapsam(k);
    setHata(null);
  };
  const bolumDegistir = (id: number) =>
    setSeciliBolumler((eski) => {
      const yeni = new Set(eski);
      if (!yeni.delete(id)) yeni.add(id);
      return yeni;
    });

  const gonder = () => {
    setHata(yeniDeneme);
    if (kapsam === "kategori" && !secili.size) {
      setHata({ metin: m.kategoriSecin });
      return;
    }
    basla(async () => {
      let bolumIds = sayilacaklar;
      adEklendi.current = false;
      if (kapsam === "bolum") {
        yarimdan.current = [];
        if (await yarimAd.current?.()) return setHata({ metin: am.adYarim });
        bolumIds = [...new Set([...sayilacaklar, ...yarimdan.current])];
        if (!bolumIds.length) return setHata({ metin: bm.ac.secin });
      }
      // Yer yalnız seçilmiş bir depoyken gider (deposuz sayım bugünküyle aynı); açılış sayımı yalnız Mağaza'da
      const depo = depolar.length && yerId !== null ? { depo: yerId } : {};
      const girdi =
        kapsam === "bolum" ? { kapsam: "bolum" as const, bolumler: bolumIds, ...depo } : kapsam === "kategori" ? { kapsam: "bolum" as const, kategoriler: [...secili], ...depo } : { kapsam, acilis: acilisSecilebilir && acilis, ...depo };
      const r = await eylemSonucu(() => magazaSayimiAc(sube, girdi), "kayit");
      const dustu = (metin: string) => setHata(denemeHatasi({ metin, is: JSON.stringify(girdi), ...(adEklendi.current ? { once: am.adEklendi } : {}) }));
      if (r.ok) {
        if (kapsam === "bolum") for (const id of [...bolumIds].reverse()) sonBolumuYaz(sube, id);
        router.push(`${MAGAZA_SAYIM_YOLU}/${r.id}`);
      } else if ("error" in r) dustu(depoBolumuHatasi(dil, r.error));
      else if (r.kod === "acik_sayim_var" && r.acikId) router.push(acikSayimYolu(r.acikId));
      else if (r.depo) dustu(icDepoMetinleri(dil).hata[r.depo]);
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
            setSecilenYer(e.target.value);
            setAra("");
            setAdFormu(false);
          }}
          className={cn(fieldControl, "h-11")}
          data-yer-secimi="sayim-yer"
        >
          <option value="">{m.magaza}</option>
          {depolar.map((d) => (
            <option key={d.id} value={String(d.id)}>
              {d.ad}
            </option>
          ))}
        </select>
        {acilisMi ? <p className="text-sm text-ink-mute">{m.acilisMagazada}</p> : null}
      </div>
    ) : null;

  return (
    <form
      className="flex max-w-xl flex-col gap-5"
      onChange={temizle}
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
            onClick={() => {
              setSecilenYer(sayilanYer);
              kapsamSec("bolum");
            }}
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
            {yerinBolumleri.length ? <p className="text-sm text-ink-mute">{bm.ac.not}</p> : null}
            {depolar.length ? <p className="text-sm text-ink-mute">{bm.ac.transfer}</p> : null}
            {adAcik ? (
              <YeniBolum
                key={anahtar}
                dil={dil}
                adlar={{
                  hepsi: yerinHepsi,
                  oneriler: oneriler[anahtar] ?? [],
                  onYeni: bolumEkle,
                  onVar: (b) => bolumSec(b.id),
                  okutma: okutulan === null ? null : am.kodAlinmadi,
                }}
                aciklama={yerinBolumleri.length ? undefined : depoda ? mb.depoBos : mb.bos}
                kapanmaz={!yerinBolumleri.length}
                bitirRef={yarimAd}
                onKapat={() => setAdFormu(false)}
              />
            ) : null}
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
            {yerinBolumleri.length ? (
              <ul className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2" data-sayilacak-bolumler="">
                {adFormu ? null : (
                  <li>
                    <button
                      type="button"
                      onClick={() => setAdFormu(true)}
                      data-yeni-bolum-ac=""
                      className="flex h-full min-h-14 w-full cursor-pointer touch-manipulation items-center gap-3 rounded-card border border-dashed border-line-strong px-3 py-2.5 text-left font-medium text-ink hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                    >
                      <Plus size={18} className="shrink-0" aria-hidden="true" />
                      {am.yeni}
                    </button>
                  </li>
                )}
                {gorunenBolumler.map((b) => (
                  <li key={b.id}>
                    <label className="flex h-full min-h-14 cursor-pointer touch-manipulation items-start gap-3 rounded-card bg-surface px-3 py-2.5 ring-1 ring-line ring-inset hover:bg-sunken has-[:checked]:bg-accent-soft has-[:checked]:ring-accent has-[:focus-visible]:ring-2">
                      <input type="checkbox" checked={seciliBolumler.has(b.id)} onChange={() => bolumDegistir(b.id)} className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]" data-sayilacak-bolum={b.id} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-ink [overflow-wrap:anywhere]">{b.ad}</span>
                        <span className="block text-xs text-ink-mute">{b.gun ? mb.sonSayim(b.gun) : mb.hicSayilmadi}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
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
      ) : acilisSecilebilir ? (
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
          {m.acilisDegil.uyari} {acilisSecilebilir ? m.acilisDegil.isaretle : m.acilisDegil.yetkiliAcar}
        </Uyari>
      ) : null}
      {hata ? (
        <p role="alert" className="text-sm text-bad">
          {hata.once ? `${hata.once}. ` : null}
          <KodluSatir metin={hata.metin} />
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
