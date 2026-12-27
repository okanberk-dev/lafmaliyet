"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { bolumSayimiMetinleri } from "@/lib/perakende/bolum-sayimi-metin";
import { depoBolumuHatasi } from "@/lib/perakende/depo-bolumu-metin";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { acikSayimYolu, MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import type { KategoriDugumu } from "@/lib/perakende/sayim-sozluk";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { magazaSayimiAc } from "@/server/actions/magaza-sayim";

import { Uyari } from "./sayim-bitir";

/*
 * Sayım aç formu (KP-48a): tam ya da kategori; kategori sayımında kategori ağacından en az bir yol (üst seviye seçilirse altı da kapsamda,
 * altları ayrıca işaretlenmez). Açılış sayımı yalnız sunucu izin verdiyse görünür. Sayılan yer (`depolar`: sunucunun
 * depoSecenekleri'si; boşsa seçim HİÇ çizilmez): ilk seçenek Mağaza; açılış sayımı işaretliyken Mağaza'ya kilitlenir. Mağazada
 * uygulanmış sayım yokken (`acilisBekleniyor`) açılış sayımı olmayan sayımda uyarı: onaylanınca açılış sayımı ve dosyadan
 * yükleme kapanır. Metinler şubenin dilinde
 *
 * Bölüm sayımı (`bolumler`: etkin bölümü olan depolar; hiç yoksa seçenek çizilmez): depo tekse kendiliğinden seçilir, bölümler
 * adlarıyla işaretlenir. Adet yazılmaz (kör sayım). `secim`: deponun bölümler sayfasındaki "Bu bölümü say"
 */

type FormKapsami = "tam" | "kategori" | "bolum";
export function SayimAcFormu({
  sube,
  dil,
  kategoriler,
  acilisSecilebilir,
  acilisBekleniyor = false,
  depolar = [],
  bolumler = {},
  secim,
}: {
  sube: string;
  dil: SubeDili;
  kategoriler: KategoriDugumu[];
  acilisSecilebilir: boolean;
  acilisBekleniyor?: boolean;
  depolar?: readonly { id: number; ad: string }[];
  /** Depo → etkin bölümleri, ada göre */
  bolumler?: Readonly<Record<number, readonly { id: number; ad: string }[]>>;
  secim?: { depo: number; bolum: number } | null;
}) {
  const m = sayimMetinleri(dil);
  const bm = bolumSayimiMetinleri(dil);
  const bolumluDepolar = depolar.filter((d) => bolumler[d.id]?.length);
  const ilkSecim = secim && bolumler[secim.depo]?.some((b) => b.id === secim.bolum) ? secim : null;
  const router = useRouter();
  const [kapsam, setKapsam] = useState<FormKapsami>(ilkSecim ? "bolum" : "tam");
  const [secili, setSecili] = useState<Set<string>>(new Set());
  const [acilis, setAcilis] = useState(false);
  const [yer, setYer] = useState("");
  /** Bölüm sayımının deposu ayrı tutulur: öteki kapsama dönünce sayılan yer kendiliğinden değişmiş olmasın */
  const [bolumDeposu, setBolumDeposu] = useState(String(ilkSecim?.depo ?? bolumluDepolar[0]?.id ?? ""));
  const sayilanYer = kapsam === "bolum" ? bolumDeposu : yer;
  const [seciliBolumler, setSeciliBolumler] = useState<ReadonlySet<number>>(() => new Set(ilkSecim ? [ilkSecim.bolum] : []));
  const [hata, setHata] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const ustSecili = (yol: string) => [...secili].some((s) => yol !== s && yol.startsWith(`${s} > `));
  const degistir = (yol: string) =>
    setSecili((eski) => {
      const yeni = new Set([...eski].filter((s) => !s.startsWith(`${yol} > `)));
      if (yeni.has(yol)) yeni.delete(yol);
      else yeni.add(yol);
      return yeni;
    });

  /** Sayılacak deponun bölümleri; başka deponun işaretleri sayılmaz */
  const deponunBolumleri = kapsam === "bolum" ? (bolumler[Number(bolumDeposu)] ?? []) : [];
  const sayilacaklar = deponunBolumleri.filter((b) => seciliBolumler.has(b.id)).map((b) => b.id);
  const kapsamSec = (k: FormKapsami) => {
    setKapsam(k);
    setHata(null);
    // Bölümü olan depo zaten seçiliyse bölüm sayımı da orada
    if (k === "bolum" && bolumler[Number(yer)]?.length) setBolumDeposu(yer);
  };
  const bolumDegistir = (id: number) =>
    setSeciliBolumler((eski) => {
      const yeni = new Set(eski);
      if (!yeni.delete(id)) yeni.add(id);
      return yeni;
    });

  const gonder = () => {
    setHata(null);
    if (kapsam === "kategori" && !secili.size) {
      setHata(m.kategoriSecin);
      return;
    }
    if (kapsam === "bolum" && !sayilacaklar.length) {
      setHata(bm.ac.secin);
      return;
    }
    basla(async () => {
      try {
        const acilisMi = kapsam === "tam" && acilisSecilebilir && acilis;
        // Yer yalnız seçilmiş bir depoyken gider (deposuz sayım bugünküyle aynı); açılış sayımı yalnız Mağaza'da
        const depo = depolar.length && sayilanYer !== "" && !acilisMi ? { depo: Number(sayilanYer) } : {};
        const r = await magazaSayimiAc(
          sube,
          kapsam === "bolum" ? { kapsam: "bolum", bolumler: sayilacaklar, ...depo } : kapsam === "kategori" ? { kapsam: "bolum", kategoriler: [...secili], ...depo } : { kapsam, acilis: acilisSecilebilir && acilis, ...depo },
        );
        if (r.ok) router.push(`${MAGAZA_SAYIM_YOLU}/${r.id}`);
        else if (r.kod === "acik_sayim_var" && r.acikId) router.push(acikSayimYolu(r.acikId));
        else if (r.depo) setHata(icDepoMetinleri(dil).hata[r.depo]);
        else if (kapsam === "bolum" && r.kod === "genel") setHata(depoBolumuHatasi(dil, r.metin));
        else setHata(m.acmaHatasi[r.kod] ?? m.acmaHatasi.genel);
      } catch {
        // Bağlantı yok ya da sunucu yanıt vermedi: metin şubenin dilinde (genel bildirim Türkçe olurdu)
        setHata(m.acmaHatasi.genel);
      }
    });
  };

  /** Seçili depoda her kapsamın neyi saydığı ("Mağaza"da bugünkü açıklama) */
  const depoda = sayilanYer !== "" && !(kapsam === "tam" && acilis);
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
        {deger === "tam" && kapsam === "tam" && depoda && bolumluDepolar.length ? <span className="mt-1 block text-sm text-ink">{bm.ac.tamNotu}</span> : null}
      </span>
    </label>
  );
  const bolumDepolari = kapsam === "bolum";
  const yerSecimi =
    depolar.length && !(bolumDepolari && bolumluDepolar.length < 2) ? (
      <div className="flex flex-col gap-1" data-barkod-yok="">
        <label htmlFor="sayim-yer" className="text-[13px] font-medium text-ink-soft">
          {m.sayilanYer}
        </label>
        <select
          id="sayim-yer"
          value={kapsam === "tam" && acilis ? "" : sayilanYer}
          disabled={kapsam === "tam" && acilis}
          onChange={(e) => (bolumDepolari ? setBolumDeposu(e.target.value) : setYer(e.target.value))}
          className={cn(fieldControl, "h-11")}
          data-yer-secimi="sayim-yer"
        >
          {bolumDepolari ? null : <option value="">{m.magaza}</option>}
          {(bolumDepolari ? bolumluDepolar : depolar).map((d) => (
            <option key={d.id} value={String(d.id)}>
              {d.ad}
            </option>
          ))}
        </select>
        {kapsam === "tam" && acilis ? <p className="text-sm text-ink-mute">{m.acilisMagazada}</p> : null}
      </div>
    ) : null;

  return (
    <form
      className="flex max-w-xl flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        gonder();
      }}
    >
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium text-ink">{m.kapsamSoru}</legend>
        {secenek("tam", m.tam, depoda && bolumluDepolar.length ? bm.ac.kapsam.tam : m.tamAciklama)}
        {secenek("kategori", m.bolum, depoda && bolumluDepolar.length ? bm.ac.kapsam.kategori : m.bolumAciklama)}
        {bolumluDepolar.length ? secenek("bolum", bm.ad, kapsam === "bolum" ? bm.ac.kapsam.bolum : bm.ac.aciklama) : null}
      </fieldset>
      {kapsam === "bolum" ? (
        <>
          {yerSecimi}
          <fieldset className="flex flex-col gap-2" data-bolum-secimi="">
            <legend className="mb-1 text-sm font-medium text-ink">
              {bm.ac.bolumler}
              {bolumluDepolar.length < 2 ? `: ${bolumluDepolar[0]?.ad ?? ""}` : null}
            </legend>
            <p className="text-sm text-ink-mute">{bm.ac.not}</p>
            <p className="text-sm text-ink-mute">{bm.ac.transfer}</p>
            {deponunBolumleri.length > 1 ? (
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                onClick={() => setSeciliBolumler(new Set(sayilacaklar.length === deponunBolumleri.length ? [] : deponunBolumleri.map((b) => b.id)))}
                data-hepsini-sec=""
              >
                {sayilacaklar.length === deponunBolumleri.length ? bm.ac.hicbiri : bm.ac.hepsi}
              </Button>
            ) : null}
            <ul className="flex max-h-[50vh] flex-col overflow-y-auto rounded-card bg-surface p-1 ring-1 ring-line">
              {deponunBolumleri.map((b) => (
                <li key={b.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 hover:bg-sunken">
                    <input type="checkbox" checked={seciliBolumler.has(b.id)} onChange={() => bolumDegistir(b.id)} className="size-5 shrink-0 accent-[var(--color-accent)]" data-sayilacak-bolum={b.id} />
                    <span className="min-w-0 flex-1 text-sm text-ink [overflow-wrap:anywhere]">{b.ad}</span>
                  </label>
                </li>
              ))}
            </ul>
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
      {acilisBekleniyor && !(kapsam === "tam" && acilisSecilebilir && acilis) ? (
        <Uyari ton="warn">
          {m.acilisDegil.uyari} {acilisSecilebilir ? m.acilisDegil.isaretle : m.acilisDegil.yetkiliAcar}
        </Uyari>
      ) : null}
      {kapsam === "bolum" ? null : yerSecimi}
      {hata ? (
        <p role="alert" className="text-sm text-bad">
          {hata}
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
