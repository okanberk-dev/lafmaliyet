"use client";

import { Pin, PinOff, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil } from "@/components/dil/dil-saglayici";
import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form";
import { geride, lisansAktif, sabitlenebilirSurumler, type KanalSurumu, type KasaKurulumu, type KasaListesi } from "@/lib/asilpos/kasa-guncelleme";
import { guncellemeEtiketi, kipEngeliMetni, lisansIletisi, sabitleyenAdi } from "@/lib/asilpos/kasa-satiri";
import { isStepUpError } from "@/lib/step-up";
import { kasaSabitlemeyiKaldir, kasaSimdiGuncelle, kasaSurumuSabitle } from "@/server/actions/kasa-guncelleme";

import { lisansMetin } from "./lisans-metin";

/*
 * Konsol › Lisans ve güncelleme › Kasaların güncellemesi (O1): kasa başına satır (AsilPOS Merkez'in satırıyla aynı bilgiler)
 * ve üç işlem; her biri kendi parolanızla onaylanır (parola penceresi; sunucu requireStepUp). Sunucu her işlemde yeniden
 * denetler (asıl yönetici, parola, kasa ucu: lisans, sürüm, kip ve göç uyumu); ekran yalnız
 * olmayacak düğmeyi göstermez. Eşleşmemiş kasa (şube kodu panelde yok) ve şubenin eski kurulumu (aynı şubede daha yakın
 * zamanda görülen kasa var) bilgi olarak listelenir, düğmesi yoktur; eylem de reddeder. Merkez'in ve kasanın Türkçe gelen
 * sözleri okuyanın dilinde (src/lib/asilpos/kasa-satiri.ts).
 */

export interface KasaSatiri {
  kurulum: KasaKurulumu;
  /** Panel şubesinin adı; eşleşmeyen kasada null */
  sube: string | null;
  /** Aynı şubede daha yakın zamanda görülmüş kurulum var: düğmesiz */
  eski: boolean;
}

function Satir({ s, enYeni, surumler }: { s: KasaSatiri; enYeni: KasaListesi["enYeni"]; surumler: KanalSurumu[] }) {
  const k = s.kurulum;
  const dil = useDil();
  const { tarihSaat } = useBicim();
  const { satir: m, dugme, pencere } = lisansMetin(dil);
  const mod: Record<string, string> = m.mod;
  const surumAdi = (v: { surum?: string | null; build?: number | null }) => v.surum || (v.build ? m.derleme(v.build) : m.bilinmiyor);
  const gorulme = k.lastSeen ? tarihSaat(new Date(k.lastSeen)) : null;
  const ad = s.sube ?? k.ad ?? k.kod ?? m.adsizKasa;
  const etiket = [s.sube, k.ad].filter(Boolean).join(" · ") || ad;
  const [soru, setSoru] = useState<null | "guncelle" | "sabitle" | "kaldir">(null);
  const secenekler = sabitlenebilirSurumler(k, surumler);
  const [secim, setSecim] = useState<number | null>(secenekler.find((v) => v.build === k.build)?.build ?? secenekler[0]?.build ?? null);
  // Liste yenilenince seçim listeden düşmüş olabilir (kasa yeni sürüme geçti): ilk seçeneğe döner
  const secili = secenekler.some((v) => v.build === secim) ? secim : (secenekler[0]?.build ?? null);
  /** Gönderilen sabitleme: kasa bağlanıp uygulayana dek satırda "kasa bekleniyor" */
  const [gonderilen, setGonderilen] = useState<{ build: number; surum: string } | null>(null);
  const [bekliyor, basla] = useActionTransition();
  const aktif = lisansAktif(k);
  const islem = s.sube !== null && !s.eski && aktif;
  const bekleyenSabit = gonderilen && k.sabit?.build !== gonderilen.build ? gonderilen : null;
  const kimlik = <p className="mb-2 text-[13px] text-ink-mute">{pencere.kimlik(k.ad || k.kod, surumAdi(k), gorulme)}</p>;

  /**
   * Parola penceresinin sonucu: parolayla ilgili hata pencerede kalır (dönen söz), öteki hata pencereyi kapatıp bildirim
   * olur; başarıda pencere kapanır
   */
  function bitti(r: { ok: true; data: { metin: string } } | { ok: false; error: string }, sonra?: () => void): string | null {
    if (!r.ok) {
      if (isStepUpError(r.error)) return r.error;
      setSoru(null);
      toast.error(r.error);
      return null;
    }
    setSoru(null);
    sonra?.();
    toast.success(r.data.metin);
    return null;
  }
  /** Pencere işlemi beklerken satırın düğmeleri de kapalı */
  const onayla = (is: () => Promise<string | null>) =>
    new Promise<string | null>((resolve, reject) => basla(async () => is().then(resolve, reject)));

  return (
    <li className="flex flex-col gap-2 rounded-card bg-panel px-4 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{etiket}</p>
          <p className="text-[13px] text-ink-mute">
            {[m.surum(surumAdi(k)), k.gunAcik === true ? m.gunAcik : k.gunAcik === false ? m.gunKapali : null, k.mod ? (mod[k.mod] ?? k.mod) : null, gorulme && m.sonGorulme(gorulme)].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {k.online ? (
            <Badge tone="green">
              <Wifi className="size-3.5" aria-hidden="true" />
              {m.cevrimici}
            </Badge>
          ) : (
            <Badge tone="gray">
              <WifiOff className="size-3.5" aria-hidden="true" />
              {m.cevrimdisi}
            </Badge>
          )}
          {k.sabit ? <Badge tone="amber">{m.sabit(surumAdi(k.sabit))}</Badge> : geride(k, enYeni) ? <Badge tone="blue">{m.yeniSurum(enYeni!.version)}</Badge> : enYeni ? <Badge tone="gray">{m.guncel}</Badge> : null}
          {k.istekBekliyor ? <Badge tone="blue">{m.istendi}</Badge> : null}
          {/* İngilizce lisans sözü uzun: dar ekranda sarar */}
          {!aktif ? <Badge tone="gray" className={dil === "en" ? "max-w-full whitespace-normal" : undefined}>{m.lisans(lisansIletisi(k.lisans?.message ?? "", dil))}</Badge> : null}
          {s.sube === null ? <Badge tone="gray">{m.eslesmemis}</Badge> : null}
          {s.eski ? <Badge tone="gray">{m.eskiKurulum}</Badge> : null}
        </div>
      </div>
      {k.kipEngeli ? <p className="text-[13px] text-warn-ink">{kipEngeliMetni(k.kipEngeli, dil)}</p> : null}
      {k.guncelleme?.etiket ? <p className="text-[13px] text-ink-mute">{m.kasadaki(guncellemeEtiketi(k.guncelleme.etiket, dil))}</p> : null}
      {bekleyenSabit ? <p className="text-[13px] text-ink-mute">{m.gonderildi(bekleyenSabit.surum)}</p> : null}
      {k.sabit ? <p className="text-[13px] text-ink-mute">{m.sabitNotu(sabitleyenAdi(k.sabit.kim, dil), k.sabit.neden, k.sabit.donuldu)}</p> : null}
      {islem ? (
        <div className="flex flex-wrap gap-2">
          {k.sabit ? (
            <Button size="sm" variant="secondary" onClick={() => setSoru("kaldir")} disabled={bekliyor} className="max-sm:flex-1">
              <PinOff className="size-3.5" aria-hidden /> {dugme.kaldir}
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setSoru("guncelle")} disabled={bekliyor} className="max-sm:flex-1">
              <RefreshCw className="size-3.5" aria-hidden /> {dugme.guncelle}
            </Button>
          )}
          {secenekler.length ? (
            <Button size="sm" variant="ghost" onClick={() => setSoru("sabitle")} disabled={bekliyor} className="max-sm:flex-1">
              <Pin className="size-3.5" aria-hidden /> {dugme.sabitle}
            </Button>
          ) : null}
        </div>
      ) : s.sube === null ? (
        <p className="text-[13px] text-ink-mute">{m.eslesmiyor}</p>
      ) : s.eski ? (
        <p className="text-[13px] text-ink-mute">{m.eskiNotu}</p>
      ) : null}

      {soru === "guncelle" ? (
        <ConfirmPasswordDialog
          onClose={() => setSoru(null)}
          onConfirm={(password) => onayla(async () => bitti(await kasaSimdiGuncelle({ kurulum: k.id }, { password })))}
          confirmLabel={pencere.guncelle.iste}
          title={pencere.guncelle.baslik(ad)}
          description={pencere.onay}
        >
          {kimlik}
          <p className="text-sm text-ink-soft">
            {pencere.guncelle.once(enYeni?.version ?? null)}
            <strong>{pencere.guncelle.vurgu}</strong>
            {pencere.guncelle.sonra}
          </p>
        </ConfirmPasswordDialog>
      ) : null}
      {soru === "kaldir" && k.sabit ? (
        <ConfirmPasswordDialog
          onClose={() => setSoru(null)}
          onConfirm={(password) => onayla(async () => bitti(await kasaSabitlemeyiKaldir({ kurulum: k.id, at: k.sabit!.at }, { password }), () => setGonderilen(null)))}
          confirmLabel={pencere.kaldir.onay}
          title={pencere.kaldir.baslik(ad)}
          description={pencere.onay}
        >
          {kimlik}
          <p className="text-sm text-ink-soft">{pencere.kaldir.metin}</p>
        </ConfirmPasswordDialog>
      ) : null}
      {soru === "sabitle" ? (
        <ConfirmPasswordDialog
          onClose={() => setSoru(null)}
          onConfirm={async (password) => {
            const v = secenekler.find((x) => x.build === secili);
            if (!v) return pencere.sabitle.secin;
            return onayla(async () => bitti(await kasaSurumuSabitle({ kurulum: k.id, build: v.build }, { password }), () => setGonderilen({ build: v.build, surum: v.surum })));
          }}
          confirmLabel={pencere.sabitle.onay}
          title={pencere.sabitle.baslik(ad)}
          description={pencere.sabitle.aciklama}
        >
          {kimlik}
          <Field label={pencere.sabitle.surum} htmlFor={`sabit-${k.id}`} hint={pencere.sabitle.ipucu}>
            <Select id={`sabit-${k.id}`} value={secili ?? ""} onChange={(e) => setSecim(Number(e.target.value) || null)}>
              {secenekler.map((v) => (
                <option key={v.build} value={v.build}>
                  {v.surum}
                  {v.build === k.build ? ` ${pencere.sabitle.kasadaSimdi}` : ""}
                  {v.tarih ? ` · ${v.tarih}` : ""}
                </option>
              ))}
            </Select>
          </Field>
        </ConfirmPasswordDialog>
      ) : null}
    </li>
  );
}

export function KasaGuncellemeListesi({ satirlar, enYeni, surumler }: { satirlar: KasaSatiri[]; enYeni: KasaListesi["enYeni"]; surumler: KanalSurumu[] }) {
  return (
    <ul className="flex flex-col gap-2 px-3 pb-3">
      {satirlar.map((s) => (
        <Satir key={s.kurulum.id} s={s} enYeni={enYeni} surumler={surumler} />
      ))}
    </ul>
  );
}
