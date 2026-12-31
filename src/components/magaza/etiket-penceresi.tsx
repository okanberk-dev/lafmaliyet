"use client";

import { Loader2, Printer } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { eylemSonucu } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { cizilmemeNedeni, ETIKET_BOYLARI, ETIKET_EN_COK, ETIKET_KAGITLARI, KOD_PARTISI, KOPYA_EN_COK, sayfadaEtiket, sayfaSayisi, type EtiketBoyu, type EtiketHedefi } from "@/lib/perakende/etiket";
import { etiketDosyaAdi, etiketMetinleri } from "@/lib/perakende/etiket-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { denemeHatasi, sonucuKesin, yeniDeneme } from "@/lib/uyari/cumle";
import { magazaEtiketOzeti, magazaIciKodlariVer } from "@/server/actions/magaza-urun";
import type { EtiketOzeti, EtiketSorunu, KodSonucu } from "@/server/perakende/etiket";

import { useHataMetni } from "./hata-metni";
import { dusenOdagiKoy } from "./odak";
import { genelMetin, Uyari } from "./sayim-bitir";

/*
 * "Etiket bas" düğmesi ve penceresi (KP-52; docs/PERAKENDE-KATALOG.md › Etiket): Ürünler'de seçilenler ya da süzgecin tamamı,
 * mal kabulde fişin ürünleri. Fiyatı 0 olan ürünler basılmaz, adıyla yazar. Boy, ürün başına kopya, yarım sayfada ilk boş etiket; altında etiket ve sayfa sayısı. Barkodu
 * çizilemeyen ürünler nedeniyle, adı bu boya sığmayanlar sığdığı boyla yazar, barkodsuzlara buradan mağaza içi kod verilir (25'erli partilerle). Sayfa hesabı PDF'in
 * kullandığı saf kuralla (src/lib/perakende/etiket.ts). İndirimde ürün varsa eski fiyatı üstü çizili yazma seçeneği çıkar (kapalı başlar); kasanın yeni
 * fiyatı ne zaman aldığı her zaman yazar. Seçimler saklanmaz. Metinler ekranın dilinde (kişinin seçimi, yoksa şubenin); basılan etiket şubenin dilinde
 */

export interface EtiketDugmesiProps {
  subeId: string;
  dil: SubeDili;
  yerel: string;
  hedef: EtiketHedefi;
  /** Düğmenin adı (varsayılan "Etiket bas") */
  ad?: string;
}

export function EtiketDugmesi({ hedef, ad, ...p }: EtiketDugmesiProps) {
  // Pencere açıldığı andaki hedefle çalışır (kapanınca sökülür: her açılış temiz durumla başlar)
  const [acik, setAcik] = useState<EtiketHedefi | null>(null);
  return (
    <>
      <Button variant="secondary" size="lg" onClick={() => setAcik(hedef)} data-etiket-ac="">
        <Printer size={18} aria-hidden="true" />
        {ad ?? etiketMetinleri(p.dil).ac}
      </Button>
      {acik ? <EtiketPenceresi {...p} hedef={acik} onClose={() => setAcik(null)} /> : null}
    </>
  );
}

const tamSayi = (metin: string, enCok: number): number | null => {
  const n = /^\d{1,4}$/.test(metin.trim()) ? Number(metin) : 0;
  return n >= 1 && n <= enCok ? n : null;
};

function EtiketPenceresi({ subeId, dil, yerel, hedef, onClose }: Omit<EtiketDugmesiProps, "ad"> & { onClose: () => void }) {
  const m = etiketMetinleri(dil);
  const hataMetni = useHataMetni();
  const router = useRouter();
  const sayi = (n: number) => n.toLocaleString(yerel);
  const [ozet, setOzet] = useState<EtiketOzeti | null>(null);
  const [okuma, setOkuma] = useState(0);
  const [boy, setBoy] = useState<EtiketBoyu>("orta");
  const [kopya, setKopya] = useState("1");
  const [kabulKadar, setKabulKadar] = useState(false);
  const [indirim, setIndirim] = useState(false);
  const [baslangic, setBaslangic] = useState("1");
  const [hata, setHata] = useState<string | null>(null);
  const [bekliyor, setBekliyor] = useState<"pdf" | "kod" | null>(null);
  const [indi, setIndi] = useState(false);
  const [kod, setKod] = useState<{ yapilan: number; toplam: number; sonuc: KodSonucu | null } | null>(null);
  const indirDugmesi = useRef<HTMLButtonElement>(null);
  const kodDugmesi = useRef<HTMLButtonElement>(null);
  const kodDurumu = useRef<HTMLDivElement>(null);
  const oncekiIs = useRef<"pdf" | "kod" | null>(null);
  // Basılan düğme iş sürerken kapanır ya da kalkar: düşen odak kod işinde ilerlemeye ve sonucuna (hiç kod verilmediyse geri
  // gelen düğmeye), PDF'ten sonra yine "PDF indir"e döner
  useEffect(() => {
    if (bekliyor === "kod") dusenOdagiKoy(kodDurumu.current);
    else if (oncekiIs.current === "pdf" && !bekliyor) dusenOdagiKoy(indirDugmesi.current);
    else if (oncekiIs.current === "kod" && !kodDurumu.current?.textContent && document.activeElement === kodDurumu.current) kodDugmesi.current?.focus({ preventScroll: true });
    oncekiIs.current = bekliyor;
  }, [bekliyor]);

  useEffect(() => {
    let birakildi = false;
    void (async () => {
      try {
        const r = await magazaEtiketOzeti(subeId, hedef);
        if (birakildi) return;
        if (r.ok) setOzet(r.ozet);
        else setHata(denemeHatasi(hataMetni(r.metin, dil), true));
      } catch (e) {
        unstable_rethrow(e);
        // Kod verilirken bağlantı koptuysa bu okuma da düşer: "kod verilmiş olabilir" satırını değiştirmez
        if (!birakildi) setHata(denemeHatasi(genelMetin(dil), true));
      }
    })();
    return () => {
      birakildi = true;
    };
  }, [subeId, hedef, dil, okuma, hataMetni]);

  const sayfada = sayfadaEtiket(boy);
  const kopyaSayisi = tamSayi(kopya, KOPYA_EN_COK);
  const ilk = tamSayi(baslangic, sayfada);
  const adetKadar = kabulKadar && ozet?.adet != null;
  const etiketSayisi = !ozet ? 0 : adetKadar ? (ozet.adet ?? 0) : ozet.urun * (kopyaSayisi ?? 0);
  const cok = etiketSayisi > ETIKET_EN_COK;
  const hazir = !!ozet && (adetKadar || kopyaSayisi !== null) && ilk !== null && etiketSayisi > 0 && !cok;

  const sorunlar = (ozet?.sorunlar ?? []).map((s) => ({ ...s, neden: cizilmemeNedeni(s.barkod, boy) }));
  const barkodsuz = sorunlar.filter((s) => s.neden === "yok");
  const cizgisiz = sorunlar.filter((s) => s.neden && s.neden !== "yok");
  const karakterli = sorunlar.filter((s) => s.karakter);
  const eskiFiyatli = indirim && !!ozet?.indirimli;
  const kisalan = sorunlar.filter((s) => s.kisalan.includes(boy));
  const siganBoylar = (s: EtiketSorunu) => ETIKET_BOYLARI.filter((b) => !s.kisalan.includes(b)).map((b) => m.boyAdi[b]).join(", ");

  const indir = async () => {
    if (!hazir || bekliyor) return;
    setBekliyor("pdf");
    setHata(null);
    setIndi(false);
    try {
      const r = await fetch("/api/magaza/etiket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sube: subeId, hedef, boy, kopya: adetKadar ? "adet" : kopyaSayisi, baslangic: ilk, ...(eskiFiyatli ? { indirim: true } : {}) }),
      });
      if (!r.ok || !r.headers.get("content-type")?.includes("application/pdf")) {
        const x = (await r.json().catch(() => null)) as { metin?: unknown } | null;
        setHata(typeof x?.metin === "string" ? hataMetni(x.metin, dil) : genelMetin(dil));
        return;
      }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? etiketDosyaAdi(dil, "1");
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setIndi(true);
    } catch {
      setHata(genelMetin(dil));
    } finally {
      setBekliyor(null);
    }
  };

  const kodVer = async () => {
    if (bekliyor || !barkodsuz.length) return;
    const ids = barkodsuz.map((s) => s.id);
    const toplam: KodSonucu = { verilen: 0, zatenVar: 0, olmayan: [] };
    /** Kod verilmiş olabilir. Hiç gitmeyen istekte sayfa yenilenmez: bağlantı yokken pencere kaybolurdu */
    let degismis = false;
    setBekliyor("kod");
    setHata(yeniDeneme);
    setIndi(false);
    setKod({ yapilan: 0, toplam: ids.length, sonuc: null });
    try {
      for (let i = 0; i < ids.length; i += KOD_PARTISI) {
        const r = await eylemSonucu(() => magazaIciKodlariVer(subeId, ids.slice(i, i + KOD_PARTISI)), "kayit");
        if (!r.ok) {
          const metin = hataMetni("metin" in r ? r.metin : r.error, dil);
          setHata(denemeHatasi(metin));
          degismis ||= !sonucuKesin(metin);
          break;
        }
        setHata(null);
        degismis = true;
        toplam.verilen += r.sonuc.verilen;
        toplam.zatenVar += r.sonuc.zatenVar;
        toplam.olmayan.push(...r.sonuc.olmayan);
        setKod({ yapilan: Math.min(i + KOD_PARTISI, ids.length), toplam: ids.length, sonuc: null });
      }
    } finally {
      setKod({ yapilan: ids.length, toplam: ids.length, sonuc: toplam });
      setBekliyor(null);
      if (degismis) {
        setOkuma((n) => n + 1);
        router.refresh();
      }
    }
  };

  return (
    <Dialog
      open
      onClose={() => !bekliyor && onClose()}
      title={m.baslik}
      description={ozet ? m.urunSayisi(sayi(ozet.urun)) : undefined}
      closeLabel={m.kapat}
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onClose} disabled={!!bekliyor}>
            {m.kapat}
          </Button>
          <Button ref={indirDugmesi} variant="primary" size="lg" onClick={indir} disabled={!hazir || !!bekliyor} aria-busy={bekliyor === "pdf" || undefined} data-etiket-indir="">
            {bekliyor === "pdf" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Printer size={18} aria-hidden="true" />}
            {bekliyor === "pdf" ? m.hazirlaniyor : m.indir}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4" lang={dil} data-etiket-penceresi="">
        {!ozet && !hata ? (
          <p className="flex items-center gap-2 text-sm text-ink-soft" role="status">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            {m.yukleniyor}
          </p>
        ) : null}
        {ozet?.arsiv ? <p className="text-sm text-ink-mute">{m.arsiv(sayi(ozet.arsiv))}</p> : null}
        {ozet?.satisDisi ? (
          <p className="text-sm text-ink-mute" data-etiket-satis-disi={ozet.satisDisi}>
            {m.satisDisi(sayi(ozet.satisDisi))}
          </p>
        ) : null}
        {ozet?.fiyatsiz.length ? (
          <div data-etiket-fiyatsiz={ozet.fiyatsiz.length}>
            <Liste baslik={m.fiyatsiz(sayi(ozet.fiyatsiz.length))} satirlar={ozet.fiyatsiz.map(satir)} dahaVar={(n) => m.dahaVar(sayi(n))} />
          </div>
        ) : null}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-[13px] font-medium text-ink-soft">{m.boy}</legend>
          {ETIKET_BOYLARI.map((x) => {
            const k = ETIKET_KAGITLARI[x];
            return (
              <label key={x} className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-3 py-2 ring-1", boy === x ? "bg-sunken ring-accent" : "ring-line hover:bg-sunken")}>
                <input
                  type="radio"
                  name="etiket-boyu"
                  className="size-5 shrink-0 cursor-pointer accent-accent"
                  checked={boy === x}
                  onChange={() => {
                    setBoy(x);
                    // Büyük etiketin sayfasında bu sıra olmayabilir
                    if (tamSayi(baslangic, sayfadaEtiket(x)) === null) setBaslangic("1");
                  }}
                  data-etiket-boyu={x}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium text-ink">{m.boyAdi[x]}</span>
                  <span className="text-xs text-ink-mute">{m.boyOlcusu(k.en.toLocaleString(yerel), k.boy.toLocaleString(yerel), sayfadaEtiket(x))}</span>
                </span>
              </label>
            );
          })}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Field label={m.kopya} htmlFor="etiket-kopya" error={!adetKadar && kopyaSayisi === null ? m.kopyaHatasi : undefined}>
                <Input id="etiket-kopya" inputMode="numeric" autoComplete="off" value={adetKadar ? "" : kopya} disabled={adetKadar} onChange={(e) => setKopya(e.target.value)} data-barkod-yok="" data-etiket-kopya="" />
              </Field>
              {ozet?.adet != null ? <Checkbox label={m.kabulKadar} checked={kabulKadar} onChange={(e) => setKabulKadar(e.target.checked)} data-etiket-kabul="" /> : null}
              {ozet?.indirimli ? (
                <Checkbox
                  label={
                    <span className="flex flex-col">
                      <span>{m.eskiFiyat}</span>
                      <span className="text-xs text-ink-mute">{m.indirimli(sayi(ozet.indirimli))}</span>
                    </span>
                  }
                  checked={indirim}
                  onChange={(e) => setIndirim(e.target.checked)}
                  data-etiket-indirim={ozet.indirimli}
                />
              ) : null}
            </div>
            <Field label={m.baslangic} htmlFor="etiket-baslangic" hint={m.baslangicIpucu} error={ilk === null ? m.baslangicHatasi(sayfada) : undefined}>
              <Input id="etiket-baslangic" inputMode="numeric" autoComplete="off" value={baslangic} onChange={(e) => setBaslangic(e.target.value)} data-barkod-yok="" data-etiket-baslangic="" />
            </Field>
          </div>
          <SayfaResmi boy={boy} ilk={ilk ?? 1} etiket={etiketSayisi} ad={m.ilkSayfa} onSec={(n) => setBaslangic(String(n))} />
        </div>

        {ozet && !cok && hazir ? (
          <p className="text-base font-semibold text-ink" role="status" data-etiket-sayisi={etiketSayisi}>
            {m.onizleme(sayi(etiketSayisi), sayi(sayfaSayisi(etiketSayisi, boy, ilk ?? 1)))}
          </p>
        ) : null}
        {cok ? <Uyari ton="warn">{m.cokEtiket(sayi(ETIKET_EN_COK))}</Uyari> : null}

        {kod ? (
          <div ref={kodDurumu} tabIndex={-1} className="outline-none" data-kod-durumu="">
            {kod.sonuc ? (
              <div className="flex flex-col gap-1 text-sm text-ink" role="status" data-kod-verilen={kod.sonuc.verilen}>
                {kod.sonuc.verilen ? <p className="font-medium">{m.kodVerildi(sayi(kod.sonuc.verilen))}</p> : null}
                {kod.sonuc.zatenVar ? <p>{m.kodZatenVar(sayi(kod.sonuc.zatenVar))}</p> : null}
                {kod.sonuc.olmayan.length ? (
                  <Liste baslik={m.kodOlmayan(sayi(kod.sonuc.olmayan.length))} satirlar={kod.sonuc.olmayan.map((x) => ({ id: x.id, ad: x.ad, ek: hataMetni(x.metin, dil) }))} dahaVar={(n) => m.dahaVar(sayi(n))} />
                ) : null}
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm text-ink-soft" role="status">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                {m.kodVeriliyor(sayi(kod.yapilan), sayi(kod.toplam))}
              </p>
            )}
          </div>
        ) : null}

        {barkodsuz.length && bekliyor !== "kod" ? (
          <div className="flex flex-col gap-2" data-etiket-barkodsuz={barkodsuz.length}>
            <Liste baslik={m.barkodsuz(sayi(barkodsuz.length))} satirlar={barkodsuz.map(satir)} dahaVar={(n) => m.dahaVar(sayi(n))} />
            <p className="text-xs text-ink-mute">{m.kodIpucu}</p>
            <div>
              <Button ref={kodDugmesi} variant="secondary" size="lg" className="h-auto min-h-11 max-w-full py-2 text-left whitespace-normal" onClick={kodVer} disabled={!!bekliyor} data-kod-ver="">
                {m.kodVer(sayi(barkodsuz.length))}
              </Button>
            </div>
          </div>
        ) : null}
        {cizgisiz.length ? (
          <div data-etiket-cizgisiz={cizgisiz.length}>
            <Liste baslik={m.cizgisiz(sayi(cizgisiz.length))} satirlar={cizgisiz.map((s) => ({ ...satir(s), ek: `${s.barkod}: ${m.neden[s.neden!]}` }))} dahaVar={(n) => m.dahaVar(sayi(n))} />
          </div>
        ) : null}
        {kisalan.length ? (
          <div data-etiket-kisalan={kisalan.length}>
            <Liste baslik={m.kisalan(sayi(kisalan.length))} satirlar={kisalan.map((s) => ({ ...satir(s), ek: siganBoylar(s) ? m.sigan(siganBoylar(s)) : m.sigmaz }))} dahaVar={(n) => m.dahaVar(sayi(n))} />
          </div>
        ) : null}
        {karakterli.length ? (
          <div data-etiket-karakter={karakterli.length}>
            <Liste baslik={m.karakter(sayi(karakterli.length))} satirlar={karakterli.map(satir)} dahaVar={(n) => m.dahaVar(sayi(n))} />
          </div>
        ) : null}

        <p className="text-sm text-ink" data-etiket-kasa-uyarisi="">
          {m.kasaUyarisi}
        </p>
        <p className="text-xs text-ink-mute">{m.yazdirma}</p>
        <p className="text-xs text-ink-mute" data-etiket-yazicisi="">
          {m.yazici}
        </p>
        {hata ? (
          <Uyari ton="bad" alert>
            {hata}
          </Uyari>
        ) : null}
        {indi ? (
          <p className="text-sm font-medium text-ink" role="status" data-etiket-indi="">
            {m.indi}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

const satir = (s: Pick<EtiketSorunu, "id" | "ad" | "nitelik">) => ({ id: s.id, ad: [s.ad, s.nitelik].filter(Boolean).join(" · "), ek: undefined as string | undefined });

/** Uyarının ürünleri: en çok 20'si yazar, gerisi sayıyla */
const LISTE_EN_COK = 20;

function Liste({ baslik, satirlar, dahaVar }: { baslik: string; satirlar: { id: number; ad: string; ek?: string }[]; dahaVar: (n: number) => string }) {
  return (
    <div className="rounded-card bg-warn-soft px-4 py-3 text-sm text-ink">
      <p className="font-medium">{baslik}</p>
      <ul className="mt-1 flex max-h-40 flex-col gap-0.5 overflow-y-auto">
        {satirlar.slice(0, LISTE_EN_COK).map((s) => (
          <li key={s.id} className="[overflow-wrap:anywhere]">
            {s.ad}
            {s.ek ? <span className="block text-xs text-ink-soft">{s.ek}</span> : null}
          </li>
        ))}
        {satirlar.length > LISTE_EN_COK ? <li className="text-ink-soft">{dahaVar(satirlar.length - LISTE_EN_COK)}</li> : null}
      </ul>
    </div>
  );
}

/** İlk sayfanın resmi: dolu, boş bırakılan ve kullanılmayan etiketler; dokunulan yer ilk etiket olur (aynısı sayı kutusundan yazılır) */
function SayfaResmi({ boy, ilk, etiket, ad, onSec }: { boy: EtiketBoyu; ilk: number; etiket: number; ad: string; onSec: (sira: number) => void }) {
  const k = ETIKET_KAGITLARI[boy];
  return (
    <div className="flex flex-col items-center gap-1.5">
      <span className="text-xs text-ink-mute">{ad}</span>
      <div className="grid aspect-[210/297] w-40 gap-0.5 rounded-md bg-surface p-1.5 ring-1 ring-line" style={{ gridTemplateColumns: `repeat(${k.sutun}, minmax(0, 1fr))` }} aria-hidden="true" data-etiket-resmi="">
        {Array.from({ length: k.sutun * k.satir }, (_, i) => (
          <span key={i} onClick={() => onSec(i + 1)} className={cn("cursor-pointer rounded-[2px]", i + 1 >= ilk && i + 1 < ilk + etiket ? "bg-accent" : "bg-sunken ring-1 ring-line ring-inset")} />
        ))}
      </div>
    </div>
  );
}
