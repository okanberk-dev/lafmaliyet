"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { asistanKurulumMetin, modelAdi } from "@/lib/asistan-ses/kurulum-metin";
import { kodlu } from "@/lib/uyari/cumle";
import { asistanKurulumunuOnizle, asistanKurulumunuUygula } from "@/server/actions/asistan-ses";
import type { AyarGrubu } from "@/server/asistan-ses/ajan-ayarlari";
import type { KullanilanModeller, KurulumNotu, Uygulanamayan } from "@/server/asistan-ses/kurulum";
import type { KurulumOnizlemesi, UygulamaSonucu } from "@/server/asistan-ses/kurulum-dugmesi";
import type { KurulumKarti } from "@/server/asistan-ses/kurulum-sunucu";

type Sonuc = Exclude<UygulamaSonucu, { durum: "degisti" }>;
/** Pencerenin içi: onay bekleyen fark ya da sonuç. `onceden`: önizlemede zaten fark yoktu */
type Pencere = { tur: "fark"; fark: KurulumOnizlemesi; degisti: boolean } | { tur: "sonuc"; sonuc: Sonuc; onceden?: boolean };

/** Uygulanamayan ayarlar ve notlar: önizlemede de sonuçta da aynı */
function Uyarilar({ uygulanamayanlar, notlar }: { uygulanamayanlar: Uygulanamayan[]; notlar: KurulumNotu[] }) {
  const m = useMetin(asistanKurulumMetin);
  const cumle = (u: Uygulanamayan) => {
    const model = typeof u.istenen === "string" ? modelAdi(u.istenen) : null;
    if (model && u.yedeksiz) return u.neden === "hesaptaYok" ? m.uygulanamayan.yedeksiz(model) : m.uygulanamayan.yedekReddi(model);
    return model && u.neden === "hesaptaYok" ? m.uygulanamayan.hesaptaYok(m.grup[u.grup], model) : m.uygulanamayan.kabulEdilmedi(m.grup[u.grup]);
  };
  return (
    <>
      {uygulanamayanlar.length ? (
        <Notice tone="warn" size="sm" title={m.uygulanamayan.baslik} defaultOpen>
          <ul className="list-disc space-y-0.5 pl-5">
            {uygulanamayanlar.map((u) => (
              <li key={`${u.grup}-${u.neden}`}>{cumle(u)}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {notlar.map((n) => (
        <Notice key={n} tone="neutral" size="sm" title={m.not[n]} />
      ))}
    </>
  );
}

function Modeller({ k }: { k: KullanilanModeller }) {
  const m = useMetin(asistanKurulumMetin).sonuc;
  const ad = (v: string | null) => (v ? modelAdi(v) : m.bilinmiyor);
  return (
    <div>
      <p className="text-[13px] font-medium text-ink">{m.kullanilan}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-ink-soft">
        <li>{m.llm(ad(k.llm), k.yedek ? modelAdi(k.yedek) : null, k.yedekHizmetin === true)}</li>
        <li>{m.tts(ad(k.tts))}</li>
        <li>{m.dinleme(ad(k.dinleme))}</li>
        <li>{m.saklama(k.saklamaGun)}</li>
      </ul>
    </div>
  );
}

function SonucIci({ sonuc, onceden }: { sonuc: Sonuc; onceden?: boolean }) {
  const dil = useDil();
  const m = useMetin(asistanKurulumMetin);
  if (sonuc.durum === "mesgul") return <Notice tone="warn" size="sm" live="polite" title={m.sonuc.mesgul} text={m.sonuc.yazim.yok} />;
  if (sonuc.durum === "durdu") {
    const { neden, ek, uyari } = sonuc;
    const adresler = ek?.eskiAdres && ek.yeniAdres ? ([ek.eskiAdres, ek.yeniAdres] as const) : null;
    const cumle = adresler ? m.durmaAdres(...adresler) : ek?.arac ? m.durmaArac(ek.arac) : m.durma[neden];
    return (
      <>
        <Notice tone="bad" size="sm" live="assertive" title={uyari ? kodlu(cumle, uyari.kod, uyari.kayit, dil) : cumle} text={m.sonuc.yazim[sonuc.yazim]} />
        {adresler ? (
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-pretty break-words text-ink">
            {Object.values(m.adimAdres).map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-pretty break-words text-ink">{m.adim[neden]}</p>
        )}
      </>
    );
  }
  return (
    <>
      <Notice tone="good" size="sm" live="polite" title={onceden ? m.sonuc.guncel : m.sonuc.tamam} text={onceden ? undefined : m.sonuc.tamamAciklama} />
      <Uyarilar uygulanamayanlar={sonuc.uygulanamayanlar} notlar={sonuc.notlar} />
      {sonuc.kullanilan ? <Modeller k={sonuc.kullanilan} /> : null}
    </>
  );
}

/** Onay bekleyen fark: hangi asistan, elle yapılmış değişikliklere ne olacağı, değişiklikler ve ücret */
function Fark({ fark, degisti, oncekiRetler }: { fark: KurulumOnizlemesi; degisti: boolean; oncekiRetler: readonly AyarGrubu[] }) {
  const m = useMetin(asistanKurulumMetin);
  const var_ = (...kodlar: string[]) => fark.degisiklikler.some((d) => kodlar.includes(d.kod));
  const [kural, arac] = [var_("istem"), var_("aracGuncelle", "aracSokulecek")];
  const elle = kural && arac ? m.onizleme.elle.ikisi : kural ? m.onizleme.elle.kural : arac ? m.onizleme.elle.arac : null;
  return (
    <>
      {degisti ? <Notice tone="warn" size="sm" live="assertive" title={m.onizleme.degisti} /> : null}
      {elle ? <Notice tone="warn" size="sm" title={elle} /> : null}
      {fark.ajanAdi ? <p className="text-[13px] text-pretty break-words text-ink-soft">{m.onizleme.hangisi(fark.ajanAdi)}</p> : null}
      <ul className="list-disc space-y-1.5 pl-5 text-sm break-words text-ink">
        {fark.degisiklikler.map((d) => (
          <li key={d.kod}>
            {m.degisiklik[d.kod](d.eski ?? null, d.yeni ?? null, d.adet ?? 0, d.adlar ?? [])}
            {oncekiRetler.includes(d.kod as AyarGrubu) ? <span className="text-ink-mute"> ({m.onizleme.oncekiRet})</span> : null}
          </li>
        ))}
      </ul>
      {fark.ucretArtar ? <Notice tone="neutral" size="sm" title={m.onizleme.ucret.baslik} text={m.onizleme.ucret.metin} /> : null}
      <Uyarilar uygulanamayanlar={fark.uygulanamayanlar} notlar={fark.notlar} />
    </>
  );
}

/**
 * Ayarlar › Asistan'daki kurulum bölümü (docs/ASISTAN-SES.md › Kurulum): durum (güncel mi), son kurulum ve "Sesli asistanı
 * kur / güncelle". Düğme önce farkı gösterir, onaylanınca yazar, sonucu aynı pencerede söyler. Düğme yalnız asıl yöneticide;
 * ortam uygun değilse kapalı ve nedeni yazılı.
 */
export function AsistanKurulum({ durum, tarih, kisi, kullanilan, uygulanamayan, gizliDegisti, engel, yetkili }: Omit<KurulumKarti, "zaman"> & { tarih: string | null }) {
  const m = useMetin(asistanKurulumMetin);
  const [pencere, setPencere] = useState<Pencere | null>(null);
  const [acik, setAcik] = useState(false);
  const [pending, start] = useActionTransition();
  const ilk = durum === "kurulmadi";
  const goster = (p: Pencere) => {
    setPencere(p);
    setAcik(true);
  };

  function bak() {
    start(async () => {
      const res = await asistanKurulumunuOnizle();
      if (!res.ok) return void toast.error(res.error);
      const d = res.data;
      if (d.durum === "fark") goster({ tur: "fark", fark: d, degisti: false });
      else if (d.durum === "guncel") goster({ tur: "sonuc", sonuc: { ...d, durum: "tamam" }, onceden: true });
      else goster({ tur: "sonuc", sonuc: d });
    });
  }

  function yaz(fark: KurulumOnizlemesi) {
    start(async () => {
      const res = await asistanKurulumunuUygula(fark.parmakIzi);
      if (!res.ok) return void toast.error(res.error);
      const d = res.data;
      if (d.durum !== "degisti") return goster({ tur: "sonuc", sonuc: d });
      if (d.onizleme.durum === "fark") goster({ tur: "fark", fark: d.onizleme, degisti: true });
      else if (d.onizleme.durum === "durdu") goster({ tur: "sonuc", sonuc: d.onizleme });
    });
  }

  const fark = pencere?.tur === "fark" ? pencere : null;
  const kapat = () => {
    if (!pending) setAcik(false);
  };

  return (
    <section aria-label={m.baslik} className="flex flex-col gap-3 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="font-medium text-ink">{m.baslik}</h3>
        {durum === "guncellemeVar" ? (
          <Badge tone="amber" dot>
            {m.guncellemeVar}
          </Badge>
        ) : durum === "guncel" ? (
          <Badge tone="green" dot>
            {m.guncel}
          </Badge>
        ) : null}
      </div>
      <div className="space-y-0.5 text-[13px] leading-5 text-pretty text-ink-mute">
        <p>{m.aciklama}</p>
        <p>{ilk || !tarih ? m.kurulmadi : m.son(tarih, kisi)}</p>
        {kullanilan?.llm && kullanilan.tts ? <p>{m.kullanilan(modelAdi(kullanilan.llm), modelAdi(kullanilan.tts))}</p> : null}
        {uygulanamayan.length ? <p>{m.eksikAyar(uygulanamayan.map((g) => m.grup[g]).join(", "))}</p> : null}
      </div>
      {gizliDegisti ? <Notice tone="warn" size="sm" title={m.gizliDegisti.baslik} text={m.gizliDegisti.metin} /> : null}
      {yetkili ? (
        <div className="flex flex-col items-start gap-2">
          <Button
            variant={durum === "guncel" ? "secondary" : "primary"}
            className="min-h-11 max-sm:w-full"
            disabled={pending || engel !== null}
            aria-describedby={engel ? "asistan-kurulum-engel" : undefined}
            onClick={bak}
          >
            <RefreshCw size={15} aria-hidden="true" className={pending && !acik ? "animate-spin" : undefined} />
            {pending && !acik ? m.bakiliyor : ilk ? m.kur : m.guncelle}
          </Button>
          {engel ? (
            <p id="asistan-kurulum-engel" className="text-[13px] text-pretty text-ink-soft">
              {m.engel[engel]}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-[13px] text-ink-mute">{m.yalnizAsil}</p>
      )}
      <Dialog
        open={acik}
        onClose={kapat}
        title={fark ? m.onizleme.baslik : m.baslik}
        description={!fark ? undefined : pending ? m.onizleme.yaziliyor : m.onizleme.aciklama}
        footer={
          fark ? (
            <>
              <Button variant="ghost" className="min-h-11 max-sm:bg-panel" onClick={kapat} disabled={pending}>
                {m.vazgec}
              </Button>
              <Button className="min-h-11" onClick={() => yaz(fark.fark)} disabled={pending}>
                {pending ? m.yaziliyor : ilk ? m.onayKur : m.onayGuncelle}
              </Button>
            </>
          ) : (
            <Button variant="secondary" className="min-h-11" onClick={kapat} data-autofocus>
              {m.kapat}
            </Button>
          )
        }
      >
        <div className="space-y-3">
          {fark ? (
            <Fark fark={fark.fark} degisti={fark.degisti} oncekiRetler={uygulanamayan} />
          ) : pencere?.tur === "sonuc" ? (
            <SonucIci sonuc={pencere.sonuc} onceden={pencere.onceden} />
          ) : null}
        </div>
      </Dialog>
    </section>
  );
}
