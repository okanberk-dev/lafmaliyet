"use client";

import { Pin, PinOff, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/form";
import { geride, lisansAktif, type KanalSurumu, type KasaKurulumu, type KasaListesi } from "@/lib/asilpos/kasa-guncelleme";
import { dateTimeTR } from "@/lib/format";
import { kasaSabitlemeyiKaldir, kasaSimdiGuncelle, kasaSurumuSabitle } from "@/server/actions/kasa-guncelleme";

/*
 * Konsol › Lisans ve güncelleme › Kasaların güncellemesi (O1): kasa başına satır (AsilPOS Merkez'in satırıyla aynı bilgiler)
 * ve üç işlem. Sunucu her işlemde yeniden denetler (asıl yönetici, kasa ucu: lisans, sürüm, kip ve göç uyumu); ekran yalnız
 * olmayacak düğmeyi göstermez. Eşleşmemiş kasa (şube kodu panelde yok) bilgi olarak listelenir, düğmesi yoktur.
 */

export interface KasaSatiri {
  kurulum: KasaKurulumu;
  /** Panel şubesinin adı; eşleşmeyen kasada null */
  sube: string | null;
}

const MOD: Record<string, string> = { otomatik: "Otomatik", elle: "Ben gönderince" };

const surumAdi = (s: { surum?: string | null; build?: number | null }) => s.surum || (s.build ? `derleme ${s.build}` : "bilinmiyor");

function Satir({ s, enYeni, surumler }: { s: KasaSatiri; enYeni: KasaListesi["enYeni"]; surumler: KanalSurumu[] }) {
  const k = s.kurulum;
  const ad = s.sube ?? k.ad ?? k.kod ?? "Adsız kasa";
  const etiket = [s.sube, k.ad].filter(Boolean).join(" · ") || ad;
  const [soru, setSoru] = useState<null | "guncelle" | "sabitle" | "kaldir">(null);
  const [secim, setSecim] = useState<number | null>(surumler.find((v) => v.build === k.build)?.build ?? surumler[0]?.build ?? null);
  const [bekliyor, basla] = useActionTransition();
  const aktif = lisansAktif(k);
  const islem = s.sube !== null && aktif;

  function bitti(r: { ok: true; data: { metin: string } } | { ok: false; error: string }) {
    if (!r.ok) return void toast.error(r.error);
    setSoru(null);
    toast.success(r.data.metin);
  }

  return (
    <li className="flex flex-col gap-2 px-5 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{etiket}</p>
          <p className="text-[13px] text-ink-mute">
            Sürüm {surumAdi(k)}
            {k.gunAcik === true ? " · gün açık" : k.gunAcik === false ? " · gün kapalı" : ""}
            {k.mod ? ` · ${MOD[k.mod] ?? k.mod}` : ""}
            {k.lastSeen ? ` · son görülme ${dateTimeTR(new Date(k.lastSeen))}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {k.online ? <Badge tone="green">Çevrimiçi</Badge> : <Badge tone="gray">Çevrimdışı</Badge>}
          {k.sabit ? <Badge tone="amber">Sabit: {surumAdi(k.sabit)}</Badge> : geride(k, enYeni) ? <Badge tone="blue">Yeni sürüm: {enYeni!.version}</Badge> : enYeni ? <Badge tone="gray">Güncel</Badge> : null}
          {k.istekBekliyor ? <Badge tone="blue">Güncelleme istendi</Badge> : null}
          {!aktif ? <Badge tone="gray">Lisans {k.lisans?.message || "aktif değil"}</Badge> : null}
          {s.sube === null ? <Badge tone="gray">Eşleşmemiş kasa</Badge> : null}
        </div>
      </div>
      {k.kipEngeli ? <p className="text-[13px] text-warn-ink">{k.kipEngeli}</p> : null}
      {k.guncelleme?.etiket ? <p className="text-[13px] text-ink-mute">Kasadaki güncelleme: {k.guncelleme.etiket}</p> : null}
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
            <Button size="sm" onClick={() => setSoru("guncelle")} disabled={bekliyor} className="max-sm:flex-1">
              <RefreshCw className="size-3.5" aria-hidden /> Şimdi güncelle
            </Button>
          )}
          {surumler.length ? (
            <Button size="sm" variant="secondary" onClick={() => setSoru("sabitle")} disabled={bekliyor} className="max-sm:flex-1">
              <Pin className="size-3.5" aria-hidden /> Sürümü sabitle…
            </Button>
          ) : null}
        </div>
      ) : s.sube === null ? (
        <p className="text-[13px] text-ink-mute">Şube kodu panelde bir şubeyle eşleşmiyor; işlem AsilPOS Merkez&apos;den.</p>
      ) : null}

      <ConfirmDialog
        open={soru === "guncelle"}
        onClose={() => setSoru(null)}
        onConfirm={() => basla(async () => bitti(await kasaSimdiGuncelle({ kurulum: k.id, ad: etiket })))}
        pending={bekliyor}
        tone="primary"
        confirmLabel="Güncelleme iste"
        title={`${ad} kasası güncellensin mi?`}
        description={
          <p>
            Kasa bir sonraki bağlantısında (birkaç dakika) {enYeni ? `${enYeni.version} sürümünü` : "kanalın son sürümünü"} alır ve{" "}
            <strong>yalnız gün kapalıyken</strong> kurar; gün açıksa gün kapanınca. Kurulum yaklaşık bir dakika sürer, açılmazsa kasa eski sürüme döner.
          </p>
        }
      />
      <ConfirmDialog
        open={soru === "kaldir"}
        onClose={() => setSoru(null)}
        onConfirm={() => k.sabit && basla(async () => bitti(await kasaSabitlemeyiKaldir({ kurulum: k.id, at: k.sabit!.at, ad: etiket })))}
        pending={bekliyor}
        tone="primary"
        confirmLabel="Kaldır"
        title={`${ad} kasasının sabitlemesi kaldırılsın mı?`}
        description={<p>Kasa olağan güncellemeye döner: Merkez&apos;in moduna göre kanalın son sürümünü gün kapalıyken kurar.</p>}
      />
      <Dialog
        open={soru === "sabitle"}
        onClose={() => setSoru(null)}
        size="sm"
        title={`${ad} kasasının sürümünü sabitle`}
        description="Kasa bu sürümde kalır; Şimdi güncelle ve otomatik güncelleme ona yeni sürüm kurmaz. Kasa sürümü yeniden denetler (menü kipi ve veritabanı uyumu)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setSoru(null)} disabled={bekliyor}>
              Vazgeç
            </Button>
            <Button
              onClick={() => {
                const v = surumler.find((x) => x.build === secim);
                if (v) basla(async () => bitti(await kasaSurumuSabitle({ kurulum: k.id, build: v.build, ad: etiket, surum: v.surum })));
              }}
              disabled={bekliyor || secim === null}
            >
              Sabitle
            </Button>
          </>
        }
      >
        <Field label="Sürüm" htmlFor={`sabit-${k.id}`} hint="Güncelleme kanalının son 10 sürümü.">
          <Select id={`sabit-${k.id}`} value={secim ?? ""} onChange={(e) => setSecim(Number(e.target.value) || null)}>
            {surumler.map((v) => (
              <option key={v.build} value={v.build}>
                {v.surum}
                {v.build === k.build ? " (kasada şimdi)" : ""}
                {v.tarih ? ` · ${v.tarih}` : ""}
              </option>
            ))}
          </Select>
        </Field>
      </Dialog>
    </li>
  );
}

export function KasaGuncellemeListesi({ satirlar, enYeni, surumler }: { satirlar: KasaSatiri[]; enYeni: KasaListesi["enYeni"]; surumler: KanalSurumu[] }) {
  return (
    <ul className="divide-y divide-line border-t border-line">
      {satirlar.map((s) => (
        <Satir key={s.kurulum.id} s={s} enYeni={enYeni} surumler={surumler} />
      ))}
    </ul>
  );
}
