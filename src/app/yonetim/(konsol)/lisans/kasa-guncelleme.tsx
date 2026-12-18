"use client";

import { Pin, PinOff, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form";
import { geride, lisansAktif, sabitlenebilirSurumler, type KanalSurumu, type KasaKurulumu, type KasaListesi } from "@/lib/asilpos/kasa-guncelleme";
import { dateTimeTR } from "@/lib/format";
import { isStepUpError } from "@/lib/step-up";
import { kasaSabitlemeyiKaldir, kasaSimdiGuncelle, kasaSurumuSabitle } from "@/server/actions/kasa-guncelleme";

/*
 * Konsol › Lisans ve güncelleme › Kasaların güncellemesi (O1): kasa başına satır (AsilPOS Merkez'in satırıyla aynı bilgiler)
 * ve üç işlem; her biri kendi parolanızla onaylanır (parola penceresi; sunucu requireStepUp). Sunucu her işlemde yeniden
 * denetler (asıl yönetici, parola, kasa ucu: lisans, sürüm, kip ve göç uyumu); ekran yalnız
 * olmayacak düğmeyi göstermez. Eşleşmemiş kasa (şube kodu panelde yok) ve şubenin eski kurulumu (aynı şubede daha yakın
 * zamanda görülen kasa var) bilgi olarak listelenir, düğmesi yoktur; eylem de reddeder.
 */

export interface KasaSatiri {
  kurulum: KasaKurulumu;
  /** Panel şubesinin adı; eşleşmeyen kasada null */
  sube: string | null;
  /** Aynı şubede daha yakın zamanda görülmüş kurulum var: düğmesiz */
  eski: boolean;
}

const MOD: Record<string, string> = { otomatik: "Otomatik", elle: "Ben gönderince" };

const surumAdi = (s: { surum?: string | null; build?: number | null }) => s.surum || (s.build ? `derleme ${s.build}` : "bilinmiyor");

function Satir({ s, enYeni, surumler }: { s: KasaSatiri; enYeni: KasaListesi["enYeni"]; surumler: KanalSurumu[] }) {
  const k = s.kurulum;
  const ad = s.sube ?? k.ad ?? k.kod ?? "Adsız kasa";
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
  const kimlik = (
    <p className="mb-2 text-[13px] text-ink-mute">
      Kasa: {k.ad || k.kod || "adsız"} · sürüm {surumAdi(k)} · {k.lastSeen ? `son görülme ${dateTimeTR(new Date(k.lastSeen))}` : "hiç görülmedi"}
    </p>
  );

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
            Sürüm {surumAdi(k)}
            {k.gunAcik === true ? " · gün açık" : k.gunAcik === false ? " · gün kapalı" : ""}
            {k.mod ? ` · ${MOD[k.mod] ?? k.mod}` : ""}
            {k.lastSeen ? ` · son görülme ${dateTimeTR(new Date(k.lastSeen))}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {k.online ? (
            <Badge tone="green">
              <Wifi className="size-3.5" aria-hidden="true" />
              Çevrimiçi
            </Badge>
          ) : (
            <Badge tone="gray">
              <WifiOff className="size-3.5" aria-hidden="true" />
              Çevrimdışı
            </Badge>
          )}
          {k.sabit ? <Badge tone="amber">Sabit: {surumAdi(k.sabit)}</Badge> : geride(k, enYeni) ? <Badge tone="blue">Yeni sürüm: {enYeni!.version}</Badge> : enYeni ? <Badge tone="gray">Güncel</Badge> : null}
          {k.istekBekliyor ? <Badge tone="blue">Güncelleme istendi</Badge> : null}
          {!aktif ? <Badge tone="gray">Lisans {k.lisans?.message || "aktif değil"}</Badge> : null}
          {s.sube === null ? <Badge tone="gray">Eşleşmemiş kasa</Badge> : null}
          {s.eski ? <Badge tone="gray">Eski kurulum</Badge> : null}
        </div>
      </div>
      {k.kipEngeli ? <p className="text-[13px] text-warn-ink">{k.kipEngeli}</p> : null}
      {k.guncelleme?.etiket ? <p className="text-[13px] text-ink-mute">Kasadaki güncelleme: {k.guncelleme.etiket}</p> : null}
      {bekleyenSabit ? <p className="text-[13px] text-ink-mute">Sabitleme gönderildi ({bekleyenSabit.surum}), kasa bekleniyor: kasa bir sonraki bağlantısında uygular.</p> : null}
      {k.sabit ? (
        <p className="text-[13px] text-ink-mute">
          {k.sabit.kim ? `${k.sabit.kim} sabitledi` : "Sabitlendi"}
          {k.sabit.neden ? ` (${k.sabit.neden})` : ""}
          {k.sabit.donuldu ? "; kasa bu sürümde çalışıyor." : "; kasa bu sürüme gün kapalıyken geçer."}
        </p>
      ) : null}
      {islem ? (
        <div className="flex flex-wrap gap-2">
          {k.sabit ? (
            <Button size="sm" variant="secondary" onClick={() => setSoru("kaldir")} disabled={bekliyor} className="max-sm:flex-1">
              <PinOff className="size-3.5" aria-hidden /> Sabitlemeyi kaldır
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setSoru("guncelle")} disabled={bekliyor} className="max-sm:flex-1">
              <RefreshCw className="size-3.5" aria-hidden /> Şimdi güncelle
            </Button>
          )}
          {secenekler.length ? (
            <Button size="sm" variant="ghost" onClick={() => setSoru("sabitle")} disabled={bekliyor} className="max-sm:flex-1">
              <Pin className="size-3.5" aria-hidden /> Sürümü sabitle…
            </Button>
          ) : null}
        </div>
      ) : s.sube === null ? (
        <p className="text-[13px] text-ink-mute">Şube kodu panelde bir şubeyle eşleşmiyor; işlem AsilPOS Merkez&apos;den.</p>
      ) : s.eski ? (
        <p className="text-[13px] text-ink-mute">Bu şubede daha yakın zamanda görülen bir kasa var; işlemler onun satırında. Bu kurulum artık kullanılmıyorsa AsilPOS Merkez&apos;den kaldırın.</p>
      ) : null}

      {soru === "guncelle" ? (
        <ConfirmPasswordDialog
          onClose={() => setSoru(null)}
          onConfirm={(password) => onayla(async () => bitti(await kasaSimdiGuncelle({ kurulum: k.id }, { password })))}
          confirmLabel="Güncelleme iste"
          title={`${ad} kasası güncellensin mi?`}
          description="Onaylamak için parolanızı girin."
        >
          {kimlik}
          <p className="text-sm text-ink-soft">
            Kasa bir sonraki bağlantısında (birkaç dakika) {enYeni ? `${enYeni.version} sürümünü` : "kanalın son sürümünü"} alır ve <strong>yalnız gün kapalıyken</strong> kurar;
            gün açıksa gün kapanınca. Kurulum yaklaşık bir dakika sürer, açılmazsa kasa eski sürüme döner.
          </p>
        </ConfirmPasswordDialog>
      ) : null}
      {soru === "kaldir" && k.sabit ? (
        <ConfirmPasswordDialog
          onClose={() => setSoru(null)}
          onConfirm={(password) => onayla(async () => bitti(await kasaSabitlemeyiKaldir({ kurulum: k.id, at: k.sabit!.at }, { password }), () => setGonderilen(null)))}
          confirmLabel="Kaldır"
          title={`${ad} kasasının sabitlemesi kaldırılsın mı?`}
          description="Onaylamak için parolanızı girin."
        >
          {kimlik}
          <p className="text-sm text-ink-soft">Kasa olağan güncellemeye döner: Merkez&apos;in moduna göre kanalın son sürümünü gün kapalıyken kurar.</p>
        </ConfirmPasswordDialog>
      ) : null}
      {soru === "sabitle" ? (
        <ConfirmPasswordDialog
          onClose={() => setSoru(null)}
          onConfirm={async (password) => {
            const v = secenekler.find((x) => x.build === secili);
            if (!v) return "Sürüm seçin";
            return onayla(async () => bitti(await kasaSurumuSabitle({ kurulum: k.id, build: v.build }, { password }), () => setGonderilen({ build: v.build, surum: v.surum })));
          }}
          confirmLabel="Sabitle"
          title={`${ad} kasasının sürümünü sabitle`}
          description="Kasa bu sürümde kalır; Şimdi güncelle ve otomatik güncelleme ona yeni sürüm kurmaz. Kasa sürümü yeniden denetler (menü kipi ve veritabanı uyumu). Kasa bağlıyken yapılır."
        >
          {kimlik}
          <Field label="Sürüm" htmlFor={`sabit-${k.id}`} hint="Güncelleme kanalının son 10 sürümünden kasadaki ve daha yeni olanlar (eski sürüme sabitlemeyle inilmez; geri dönüş kasanın Sürüm kartında).">
            <Select id={`sabit-${k.id}`} value={secili ?? ""} onChange={(e) => setSecim(Number(e.target.value) || null)}>
              {secenekler.map((v) => (
                <option key={v.build} value={v.build}>
                  {v.surum}
                  {v.build === k.build ? " (kasada şimdi)" : ""}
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
