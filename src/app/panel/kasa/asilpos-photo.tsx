"use client";

import { Camera } from "lucide-react";
import { toast } from "sonner";

import { PhotoPicker, PhotoStatus, usePhotoUpload } from "@/components/panel/photo-picker";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { photoSourceText, photoCheckIn, photoUnsureText, type AsilposPhotoCheck, type AsilposPhotoNeed, asilposPhotoText } from "@/lib/asilpos/foto";
import { MAX_OKC_PHOTOS, type ReadingState } from "@/lib/photo-rules";
import { attachAsilposDayPhoto, setAsilposBankPos } from "@/server/actions/cash-report";

import { useKasaParasi } from "./kasa-parasi";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaFormMetin } from "./form-metin";

/**
 * AsilPOS gününün gün sonu fotoğrafı (sahibin isteği, 24 Kasım 2026; docs/ASILPOS.md › Gün sonu otomasyonu): kasa raporu
 * AsilPOS'tan ve Pavo'dan kendiliğinden yazıldı, personelin tek işi Pavo'nun gün sonu fişinin (istenince basılan detaylı Z;
 * ayrı mali Z basan cihazda yazarkasa Z'sinin de) fotoğrafı. Fotoğraf hiçbir rakamı yazmaz (kayıt, sürüm, onay yok): rapora bağlanır, okunuşu
 * AsilPOS'un rakamlarıyla karşılaştırılır. Personel yalnız "Fotoğraf alındı" ya da "yeniden çekin" görür; fark rakam
 * gören rolün (`admin`: yönetici ve müdür), "Banka POS'a yaz" yalnız yöneticinin (`admin.canWrite`; sunucu `requireAdmin`).
 */
export function AsilposPhotoCard({
  date,
  branchId,
  state,
  storage,
  reading,
  admin = null,
}: {
  date: string;
  branchId: string;
  state: { need: AsilposPhotoNeed; attached: number; pending: number; line: string; done: boolean; auto: boolean };
  storage: boolean;
  reading: ReadingState;
  /**
   * Rakam gören rol (yönetici, müdür): fotoğraf ↔ AsilPOS karşılaştırması ve raporun Banka POS'u. `canWrite`: "Banka POS'a
   * yaz" düğmesi, yalnız yönetici (sayfa `isAdmin` ile verir; sunucu eylemi `requireAdmin`)
   */
  admin?: { check: AsilposPhotoCheck | null; bankPos: number | null; canWrite: boolean } | null;
}) {
  const dil = useDil();
  const m = useMetin(kasaFormMetin);
  const { money } = useKasaParasi();
  const up = usePhotoUpload();
  const [pending, start] = useActionTransition();
  const full = state.attached >= MAX_OKC_PHOTOS;
  // Personelden rakam istenmez (formun "rakamları elle yazın"ı burada yok); yöneticiye okumanın yolu
  const offLine = storage && admin && reading !== "on" ? m.asilposPhoto.yapayZekaIleOkuma : null;
  // Pavo istenince detaylı Z basar: tek fiş (banka gün sonu da Z de üstünde); ayrı mali Z basan cihazda Z de
  // Tuzla'nın Beko'sunda (tokenkablo) Pavo yok: yalnız Beko yazarkasadan elle alınan Z raporu
  const what = state.need.beko ? m.asilposPhoto.bekoYazarkasadanAlinanZ : state.need.z ? m.asilposPhoto.pavoGunSonuFisi : m.asilposPhoto.pavoGunSonuFisi2;

  async function pick(file: File) {
    // Fotoğraf her zaman okunur: yapay zekâ kapalı / kurulu değil / sınırda ise sunucu kodla okur (OCR; src/server/photo-read/asilpos.ts)
    // Uzun fiş birleştirilemezse parçalar ayrı fotoğraf olarak bağlanır (bölümün kalan yeri kadar)
    const room = Math.max(1, MAX_OKC_PHOTOS - state.attached);
    const res = await up.upload(file, { kind: "kasa-okc", day: date, read: true, room, onMore: (more) => attach(more.photo.id) });
    if (res) attach(res.photo.id);
  }

  function attach(photoId: number) {
    start(async () => {
      const out = await attachAsilposDayPhoto({ date, branchId, photoId });
      if (!out.ok) return void toast.error(out.error);
      toast.success(out.data.status === "pending" ? m.asilposPhoto.fotografAlindiRaporGelince : out.data.line);
    });
  }

  function writeBank(amount: number) {
    start(async () => {
      const out = await setAsilposBankPos({ date, branchId, amount });
      if (!out.ok) return void toast.error(out.error);
      toast.success(m.asilposPhoto.bankaPosYazildi(money(amount)));
    });
  }

  const tone = state.line === asilposPhotoText(dil).retry ? "warn" : state.done ? "good" : "neutral";
  const check = admin?.check ? photoCheckIn(admin.check, dil) : null;
  return (
    <Card>
      {/* Personelde açıklama yok: sayfanın alt başlığı ve kartın satırı ne yapılacağını söylüyor (aynı cümle üç kez okunuyordu) */}
      <CardHeader
        icon={<Camera />}
        title={m.asilposPhoto.gunSonuFotografi}
        description={admin ? (state.auto || state.pending ? m.asilposPhoto.rakamlarAsilposPersonelYalniz(what) : m.asilposPhoto.asilposSayimYokRapor) : undefined}
      />
      <div className="space-y-3 px-5 pb-5 text-sm">
        <Notice tone={tone} size="sm" title={state.line} text={state.attached ? m.asilposPhoto.fotograf(state.attached, state.pending && !state.auto ? m.asilposPhoto.raporBekleniyor : "") : undefined} />
        {storage && !full ? (
          <>
            <PhotoPicker onPick={(f) => void pick(f)} read disabled={up.busy || pending} />
            <PhotoStatus phase={up.phase} />
            {offLine ? <p className="text-[13px] leading-5 text-ink-mute">{offLine}</p> : null}
          </>
        ) : !storage ? (
          <p className="text-[13px] text-ink-mute">{m.asilposPhoto.fotografDeposuBuOrtamda}</p>
        ) : null}
        {admin ? <AdminCheck check={check} bankPos={admin.bankPos} onWrite={admin.canWrite ? writeBank : null} busy={pending} /> : null}
      </div>
    </Card>
  );
}

/**
 * Rakam gören rolün fiş ↔ AsilPOS satırları (düz Türkçe: "Fiş AsilPOS'la aynı"); Banka POS boşken okunan toplam ve (yalnız
 * yöneticide, `onWrite`) "Banka POS'a yaz"
 */
function AdminCheck({ check, bankPos, onWrite, busy }: { check: AsilposPhotoCheck | null; bankPos: number | null; onWrite: ((amount: number) => void) | null; busy: boolean }) {
  const dil = useDil();
  const m = useMetin(kasaFormMetin);
  const { money } = useKasaParasi();
  if (!check) return <p className="text-[13px] text-ink-mute">{m.asilposPhoto.fisFotografiYok}</p>;
  const head =
    check.state === "uyumlu"
      ? m.asilposPhoto.fisAsilposAyni
      : check.state === "fark"
        ? m.asilposPhoto.fisAsilposFarkli
        : check.state === "okunamadi"
          ? m.asilposPhoto.fotografOkunamadiYaDa
          : check.state === "belirsiz"
            ? m.asilposPhoto.yoneticiBaksin(photoUnsureText(check, dil))
            : m.asilposPhoto.fotografHenuzOkunmadi;
  return (
    <section aria-label={m.asilposPhoto.fisVeAsilpos} className="space-y-2">
      <Notice tone={check.state === "fark" ? "bad" : check.state === "uyumlu" ? "good" : "warn"} size="sm" title={head} text={check.state === "okunmadi" ? undefined : m.asilposPhoto.okuyan(photoSourceText(check, dil))} />
      {check.rows.length ? (
        <ul className="divide-y divide-line">
          {check.rows.map((r) => (
            <li key={r.label} className="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5">
              <span className="min-w-0 break-words text-ink">{r.label}</span>
              <span className={r.ok ? "shrink-0 text-right text-ink tabular" : "shrink-0 text-right font-semibold text-bad-ink tabular"}>
                {m.asilposPhoto.fotograftaAsilpos(r.photo, r.asilpos)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {check.zNoFromPhoto ? <p className="text-[13px] text-ink-mute">{m.asilposPhoto.yazarkasaZNoFotograftan(check.zNoFromPhoto)}</p> : null}
      {bankPos === null && check.readBankPos !== null ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-ink">{m.asilposPhoto.fotografta(money(check.readBankPos))}</span>
          {onWrite ? (
            <Button size="sm" variant="secondary" onClick={() => onWrite(check.readBankPos!)} disabled={busy}>
              {m.asilposPhoto.bankaPosYaz}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
