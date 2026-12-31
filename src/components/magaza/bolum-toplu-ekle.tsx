"use client";

import { ArrowLeftRight, ListPlus, Loader2, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { numaraliAdlar, yazilanAdlar } from "@/lib/perakende/bolum-yerlesim";
import { BOLUM_AD_EN_COK, BOLUM_SAYISI_EN_COK, tasimaAdresi } from "@/lib/perakende/depo-bolumu";
import { depoBolumuHatasi, depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import { MAGAZA_BOLUMLER_ARASI_YOLU } from "@/lib/perakende/magaza-ekranlari";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { magazaDepoBolumleriniEkle } from "@/server/actions/magaza-depo-bolumu";

/*
 * Birden çok bölümü tek seferde açma (docs/MAGAZA-STOK.md › Hızlı ayırma): kutuya her satıra bir ad yazılır ya da yapıştırılır,
 * numaralı adlar ("Raf A" 1–10) üretilip listeye eklenir. Depoda olan ad atlanır ve yazar; kurala uymayan ad varken açılmaz. Hepsi
 * tek istekte açılır (`depo` null: Mağaza, malı yerleştirme bağlantısı yok) ya da hiçbiri: yanıt gelmezse yazılanlar kutuda kalır, yeniden göndermek ikinci kez açmaz. Kural sunucuda
 */

/** Sayı kutusuna yazılan en çok hane */
const SAYI_HANESI = 4;

export function BolumTopluEkle({ sube, depo, dil, mevcut, okutma }: { sube: string; depo: number | null; dil: SubeDili; mevcut: readonly { ad: string }[]; /** Kutuda barkod okutuldu, yazılmadı */ okutma: string | null }) {
  const dm = depoBolumuMetinleri(dil);
  const m = dm.toplu;
  const router = useRouter();
  const [acik, setAcik] = useState(false);
  const [metin, setMetin] = useState("");
  const [bas, setBas] = useState("");
  const [ilk, setIlk] = useState("1");
  const [son, setSon] = useState("");
  const [gidiyor, setGidiyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [acilan, setAcilan] = useState<{ n: number; ilk: number } | null>(null);
  const calisan = useRef(false);

  const yazilan = useMemo(() => yazilanAdlar(metin, mevcut.map((b) => b.ad)), [metin, mevcut]);
  const uretilen = ilk && son && bas.trim() ? numaraliAdlar(bas.trimStart(), Number(ilk), Number(son)) : [];
  const bos = Math.max(0, BOLUM_SAYISI_EN_COK - mevcut.length);
  const kapali = gidiyor || !yazilan.yeni.length || yazilan.hatali.length > 0 || yazilan.yeni.length > bos;

  const listeyeEkle = () => {
    setMetin((x) => [x.trimEnd(), ...uretilen].filter(Boolean).join("\n"));
    setSon("");
  };
  const kaydet = async () => {
    if (calisan.current || kapali) return;
    calisan.current = true;
    setGidiyor(true);
    setHata(yeniDeneme);
    setAcilan(null);
    // Yönlendirme (oturum bitti) fırlatılır: düğme o zaman da açılır
    const r = await eylemSonucu(() => magazaDepoBolumleriniEkle(sube, depo, { adlar: yazilan.yeni }), "kayit").finally(() => {
      calisan.current = false;
      setGidiyor(false);
    });
    if (!r.ok) {
      setHata(denemeHatasi(depoBolumuHatasi(dil, r.error)));
      return;
    }
    setHata(null);
    setMetin("");
    if (r.data.eklenen.length) setAcilan({ n: r.data.eklenen.length, ilk: r.data.eklenen[0].id });
    router.refresh();
  };

  const sayi = (etiket: string, deger: string, yaz: (v: string) => void, ad: string) => (
    <label className="flex w-24 flex-col gap-1">
      <span className="text-[13px] font-medium text-ink-soft">{etiket}</span>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={deger}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, "");
          if (v.length <= SAYI_HANESI) yaz(v);
        }}
        className={cn(fieldControl, "h-11")}
        data-numara={ad}
      />
    </label>
  );

  return (
    <div className="flex flex-col gap-3" data-toplu-bolum="">
      {acilan ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-good-soft px-4 py-3 text-sm font-medium text-ink" data-toplu-acilan={acilan.n}>
          <span className="min-w-0">{m.eklendi(acilan.n)}</span>
          {depo === null ? null : (
            <ButtonLink href={tasimaAdresi(MAGAZA_BOLUMLER_ARASI_YOLU, { depo, kaynak: null, hedef: acilan.ilk })} variant="secondary" size="lg" data-toplu-yerlestir="">
              <ArrowLeftRight size={16} aria-hidden="true" />
              {m.yerlestir}
            </ButtonLink>
          )}
        </div>
      ) : null}
      {!acik ? (
        <div>
          <Button type="button" variant="secondary" size="lg" disabled={!bos} onClick={() => setAcik(true)} data-toplu-ac="">
            <ListPlus size={18} aria-hidden="true" />
            {m.ac}
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-3 rounded-card bg-surface p-4 ring-1 ring-line"
          data-ad-yeri="toplu"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void kaydet();
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-ink-soft">{m.adlar}</span>
            <textarea
              value={metin}
              onChange={(e) => setMetin(e.target.value)}
              rows={6}
              placeholder={m.adlarIpucu}
              autoComplete="off"
              className={cn(fieldControl, "min-h-32 rounded-[18px] py-2.5")}
              data-toplu-adlar=""
            />
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[13px] font-medium text-ink-soft">{m.numarali}</legend>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1">
                <span className="text-[13px] font-medium text-ink-soft">{m.bas}</span>
                <input value={bas} onChange={(e) => setBas(e.target.value)} maxLength={BOLUM_AD_EN_COK} placeholder={depo === null ? magazaBolumleriMetinleri(dil).ornek : dm.adYerTutucu} autoComplete="off" className={cn(fieldControl, "h-11")} data-numara="bas" />
              </label>
              {sayi(m.ilk, ilk, setIlk, "ilk")}
              {sayi(m.son, son, setSon, "son")}
              <Button type="button" variant="secondary" size="lg" disabled={!uretilen.length} onClick={listeyeEkle} data-numarali-ekle={uretilen.length}>
                <Plus size={16} aria-hidden="true" />
                {m.listeyeEkle}
              </Button>
            </div>
            {uretilen.length ? <p className="text-sm text-ink-mute [overflow-wrap:anywhere]">{m.onizleme(uretilen[0], uretilen[uretilen.length - 1], uretilen.length)}</p> : null}
          </fieldset>
          {okutma ? (
            <p role="alert" className="text-sm text-bad" data-kod-alinmadi="toplu">
              {okutma}
            </p>
          ) : null}
          {yazilan.var.length ? (
            <p className="text-sm text-ink-mute [overflow-wrap:anywhere]" data-toplu-var={yazilan.var.length}>
              {m.var(yazilan.var.join(", "))}
            </p>
          ) : null}
          {yazilan.hatali.length ? (
            <ul className="flex flex-col gap-1 text-sm text-bad" data-toplu-hatali={yazilan.hatali.length}>
              {yazilan.hatali.map((x) => (
                <li key={x.ad} className="[overflow-wrap:anywhere]">
                  {x.ad}: {depoBolumuHatasi(dil, x.hata)}
                </li>
              ))}
            </ul>
          ) : null}
          {yazilan.yeni.length > bos ? <p className="text-sm text-bad">{m.sigmaz(bos)}</p> : null}
          {hata ? (
            <p role="alert" className="text-sm text-bad" data-toplu-hatasi="">
              <KodluSatir metin={hata} />
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="lg" disabled={kapali} aria-busy={gidiyor || undefined} data-toplu-kaydet={yazilan.yeni.length}>
              {gidiyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
              {gidiyor ? m.kaydediliyor : m.kaydet(yazilan.yeni.length)}
            </Button>
            <Button type="button" variant="ghost" size="lg" disabled={gidiyor} onClick={() => setAcik(false)} data-toplu-kapat="">
              <X size={16} aria-hidden="true" />
              {m.kapat}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
