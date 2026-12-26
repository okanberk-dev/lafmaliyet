"use client";

import { KeyRound } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { KonsolNotu } from "@/components/panel/konsol-notu";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { PasswordInput } from "@/components/ui/password-input";
import { ASILPOS_SECRET_MIN } from "@/lib/asilpos/secret-rules";
import { dayMonthYearTR } from "@/lib/asilpos/switch";
import { isStepUpError } from "@/lib/step-up";
import { saveAsilposSecret } from "@/server/actions/branch-settings";
import type { SecretState } from "@/server/branch-settings";

import { kasaAnahtariMetin } from "./metin";

/*
 * Şubenin kasa anahtarı (docs/SUBE.md › Şube başına ayarlar, docs/ASILPOS.md › Şubeler): iki yerde aynı bileşen. Yönetim
 * konsolunda Şubeler ve kasalar › şube (/yonetim/sube/[id]) anahtar döndürülür ve silinir (saveAsilposSecret,
 * parolayla; yalnız konsol oturumuyla geçer). ladmin'de Şubeler › şube › AsilPOS bağlantısı (/panel/subeler/[id])
 * yalnız durumu gösterir: alan ve düğmeler yerine "Bu iş Yönetim konsolunda yapılır" (docs/planlar/yonetim-konsolu.md ›
 * K-C), asıl yöneticiye konsolun şube sayfasına bağlantı (`konsolUrl`). Konsolda ladmin'e bağlantı yok, geçiş günü aynı
 * sayfada kendi kartında. `canli`: son günlerde kasadan gün sonu gelen şubede (konsol) kartta ve parola penceresinde
 * belirgin uyarı. Metinler okuyanın dilinde (metin.ts; docs/DIL.md)
 */

/** Bileşenin çizildiği yer: ladmin (Şube ayarları) ya da Yönetim konsolu (Şube işlemleri) */
export type SubeIslemYeri = "ladmin" | "konsol";

/** AsilPOS kartının verisi: geçiş günü ve anahtarın yalnız durumu (anahtarın kendisi tarayıcıya hiç gelmez) */
export interface AsilposBranchData {
  branchId: string;
  switchDay: string | null;
  /** Panelde saklanan anahtarın durumu */
  stored: SecretState;
  /** Kullanılan anahtar nereden ("panel", "ortam"); yoksa null */
  source: "panel" | "ortam" | null;
  /** Kullanılan anahtarın sorunu (yok, kısa, sitenin anahtarıyla aynı); null: bağlantı açık */
  problem: "missing" | "short" | "same_as_site" | "same_as_other_branch" | null;
  /** Ortamda anahtarın okunduğu değişkenin adı (sahip yeni adı eklemediyse eski adı; src/lib/asilpos/env.ts posEnvName) */
  envName: string;
  /** Kütükte kasa kaynağı hâlâ ModPOS (AsilPOS'un şubesi geri düşüşle bu şube; föyün yedek çekimi sürüyor) */
  sourceModpos: boolean;
  /** Şubenin günleri sayılıyor mu (kasası AsilPOS: posTillIds); değilse yalnız kurulum yapılmış, günleri deneme */
  till: boolean;
  /**
   * Eski tek kasalı kurulumun şubesi mi (Marina, LEGACY_POS_BRANCH_ID): yalnız onda paneldeki anahtar yokken ortamdaki
   * kullanılır (src/server/asilpos/branch.ts readKeys). Öbür şubede anahtar silinirse kasa bağlantısız kalır
   */
  legacy: boolean;
  /**
   * Yalnız para birimi Türk lirası olmayan şubede: Ayarlar orada kapalıdır, "Ayarlar › AsilPOS" düğmesi yerine asıl
   * yöneticiye şubenin konsol sayfası (`gecisUrl`), öbür yöneticiye (null) düğme yok
   */
  yabanci?: { gecisUrl: string | null };
  /**
   * Menünün kaynağı (şubenin kipi; docs/ASILPOS.md › Kasanın menü ucu), hazır metin. Yalnız gösterilir: bu ekranda
   * değiştirilemez. Verilmezse satır çizilmez (konsol)
   */
  menuKaynagi?: string | null;
}

/**
 * Şube ayarları › AsilPOS (şube ayarı SUBE_AYAR_GRUBU; docs/SUBE.md › Şube başına ayarlar): kasası AsilPOS olan ya da
 * AsilPOS kurulumu yapılmış şubede. ladmin'de geçiş günü yalnız gösterilir (değiştirmek konsolda). Konsolda geçiş günü
 * aynı sayfada kendi kartında. Anahtar panelde şifreli saklanır, AsilPOS'taki LAFMALIYET_SYNC_SECRET ile aynı olmalıdır;
 * her şubenin kasası kendi anahtarını kullanır (çok şube). Ortamdaki ASILPOS_SYNC_SECRET yalnız eski kurulumun şubesine
 * (Marina) hizmet eder, onun da saklanan anahtarı yokken (`legacy`); öbür şubede anahtar silinirse kasa bağlantısız
 * kalır. Saklanan anahtar bir daha gösterilmez; yalnız "kayıtlı" der, değiştirilir ya da silinir. "Diğer şubeyle aynı"
 * yok: anahtar şubeyi tanıtır. Değiştirmek ve silmek yalnız konsolda (`yer="konsol"`; sunucu da yalnız konsol oturumunu
 * kabul eder): ladmin'de alan ve düğmeler yok, yerinde tek cümle.
 */
export function AsilposBranchCard({
  data,
  yer = "ladmin",
  konsolUrl = null,
  canli = null,
  durum = null,
}: {
  data: AsilposBranchData;
  yer?: SubeIslemYeri;
  /** ladmin: şubenin Yönetim konsolundaki sayfası (yalnız asıl yöneticiye; öteki yöneticiye null) */
  konsolUrl?: string | null;
  /** Canlı şubenin uyarı başlığı (canliBaslik); kartta ve parola penceresinde */
  canli?: string | null;
  /** Kasanın durumu, retleri ve gelen günleri (sunucuda çizilir): yalnız Ayarlar'ın kapalı olduğu şubede */
  durum?: ReactNode;
}) {
  const m = useMetin(kasaAnahtariMetin);
  const dil = useDil();
  const [secret, setSecret] = useState("");
  /** Parola penceresi: yeni anahtarı kaydet ya da paneldekini sil */
  const [ask, setAsk] = useState<"save" | "drop" | null>(null);
  const short = secret.trim().length > 0 && secret.trim().length < ASILPOS_SECRET_MIN;
  const canliNotu = canli ? <Notice tone="bad" size="sm" title={canli} text={m.canliUyari} /> : null;

  async function save(value: string | null, password: string): Promise<string | null> {
    const res = await saveAsilposSecret({ branchId: data.branchId, secret: value }, { password });
    if (!res.ok) {
      // Parola hataları pencerede kalır; öteki hatalar bildirimle
      if (isStepUpError(res.error)) return res.error;
      setAsk(null);
      toast.error(res.error);
      return null;
    }
    setSecret("");
    setAsk(null);
    toast.success(res.data.saved ? m.sonuc.kaydedildi : m.sonuc.silindi, {
      description: res.data.saved ? m.sonuc.ayniOlmali : data.legacy ? m.sonuc.sunucudaki : m.sonuc.baglantisiz,
    });
    return null;
  }

  const status =
    data.problem === null
      ? { tone: "green" as const, text: data.source === "panel" ? m.durum.panelde : m.durum.sunucuda }
      : { tone: data.problem === "missing" ? ("gray" as const) : ("amber" as const), text: data.problem === "missing" ? m.durum.yok : m.durum.kullanilmiyor };

  return (
    <Card id="asilpos" className="scroll-mt-20">
      <CardHeader icon={<KeyRound />} title={m.baslik} description={m.aciklama} />
      <div className="space-y-3 px-5 pb-5">
        {canliNotu}
        {yer === "ladmin" ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
            <span className="min-w-0 flex-1 basis-48 text-ink">
              <span className="text-ink-mute">{m.gecis.etiket}</span> {data.switchDay ? dayMonthYearTR(data.switchDay, dil) : m.gecis.yok}
            </span>
            {data.yabanci ? (
              data.yabanci.gecisUrl ? (
                <ButtonLink href={data.yabanci.gecisUrl} variant="secondary" size="sm" className="max-sm:w-full">
                  {data.switchDay ? m.gecis.konsol : m.gecis.gir}
                </ButtonLink>
              ) : null
            ) : (
              <ButtonLink href={`/panel/ayarlar?sube=${encodeURIComponent(data.branchId)}#asilpos`} variant="secondary" size="sm" className="max-sm:w-full">
                {m.gecis.ayarlar}
              </ButtonLink>
            )}
          </div>
        ) : null}
        {durum}
        {/* Menünün kaynağı (kip): yalnız okunur satır; değiştirme geçiş ekranıyla gelecek */}
        {yer === "ladmin" && data.menuKaynagi ? (
          <p className="rounded-card bg-surface px-4 py-3 text-sm text-ink ring-1 ring-line">
            <span className="text-ink-mute">{m.menuKaynagi}</span> {data.menuKaynagi}
          </p>
        ) : null}
        {data.sourceModpos ? (
          <Notice
            tone="neutral"
            size="sm"
            title={m.eskiKasa[yer].baslik}
            text={data.till ? m.eskiKasa.sayiliyor : m.eskiKasa[yer].deneme}
          />
        ) : null}
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={status.tone} dot>
            {status.text}
          </Badge>
          {data.problem ? <span className="text-[13px] text-ink-mute">{m.sorun[data.problem]}</span> : null}
        </p>
        {data.stored === "unreadable" ? (
          <Notice
            tone="warn"
            size="sm"
            title={m.okunamiyor.baslik}
            text={`${m.okunamiyor.metin} ${data.legacy ? m.okunamiyor.sunucudaki : m.okunamiyor.reddedilir}`}
            tech={m.okunamiyor.teknik}
          />
        ) : null}
        {yer === "konsol" ? (
          <Field
            label={data.stored === "saved" ? m.alan.degistir : m.alan.sakla}
            htmlFor="asilpos-anahtar"
            hint={m.alan.ipucu(ASILPOS_SECRET_MIN)}
            error={short ? m.alan.kisa(ASILPOS_SECRET_MIN) : undefined}
          >
            <PasswordInput
              id="asilpos-anahtar"
              toggleLabels={{ show: m.alan.goster, hide: m.alan.gizle }}
              autoComplete="new-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              spellCheck={false}
              autoCapitalize="none"
              aria-invalid={short ? true : undefined}
            />
          </Field>
        ) : null}
        {data.legacy ? (
          <Notice tone="neutral" size="sm" title={m.nereden.baslik} text={m.nereden.sunucuDa} tech={m.nereden.teknik(data.envName)} />
        ) : (
          <Notice tone="neutral" size="sm" title={m.nereden.baslik} text={m.nereden.yalnizPanel} />
        )}
        {yer === "konsol" ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setAsk("save")} disabled={!secret.trim() || short} className="max-sm:w-full">
              {m.kaydet}
            </Button>
            {data.stored !== "none" ? (
              <Button variant="secondary" onClick={() => setAsk("drop")} className="max-sm:w-full">
                {m.sil}
              </Button>
            ) : null}
          </div>
        ) : (
          <KonsolNotu href={konsolUrl} konu={m.konsolda} />
        )}
      </div>
      {ask ? (
        <ConfirmPasswordDialog
          title={ask === "save" ? m.pencere.kaydetBaslik : m.pencere.silBaslik}
          description={ask === "save" ? m.pencere.kaydet : data.legacy ? m.pencere.silSunucudaki : m.pencere.silBaglantisiz}
          confirmLabel={ask === "save" ? m.kaydet : m.pencere.onayla}
          danger={ask === "drop"}
          onClose={() => setAsk(null)}
          onConfirm={(password) => save(ask === "save" ? secret.trim() : null, password)}
        >
          {canliNotu}
        </ConfirmPasswordDialog>
      ) : null}
    </Card>
  );
}

/**
 * Kasası artık AsilPOS olmayan (ve kurulumu olmayan) şubede kalan, panelde saklanmış AsilPOS anahtarı: kullanılmaz ama
 * kasa kaynağı AsilPOS'a dönerse yine geçerli olurdu. Konsolda yalnız silinir (parolayla); öbür şubelerin anahtarları
 * değişmez. ladmin'de düğme yerine "Bu iş Yönetim konsolunda yapılır"
 */
export function AsilposOldSecretCard({ branchId, yer = "ladmin", konsolUrl = null }: { branchId: string; yer?: SubeIslemYeri; konsolUrl?: string | null }) {
  const m = useMetin(kasaAnahtariMetin);
  const [open, setOpen] = useState(false);
  return (
    <Card id="asilpos" className="scroll-mt-20">
      <CardHeader icon={<KeyRound />} title={m.eski.baslik} description={m.eski.aciklama} />
      <div className="space-y-2 px-5 pb-5">
        {yer === "konsol" ? (
          <Button variant="secondary" onClick={() => setOpen(true)} className="max-sm:w-full">
            {m.eski.sil}
          </Button>
        ) : (
          <KonsolNotu href={konsolUrl} konu={m.eski.konsolda} />
        )}
      </div>
      {open ? (
        <ConfirmPasswordDialog
          title={m.eski.pencereBaslik}
          description={m.eski.pencere}
          confirmLabel={m.pencere.onayla}
          danger
          onClose={() => setOpen(false)}
          onConfirm={async (password) => {
            const res = await saveAsilposSecret({ branchId, secret: null }, { password });
            if (!res.ok) {
              if (isStepUpError(res.error)) return res.error;
              setOpen(false);
              toast.error(res.error);
              return null;
            }
            setOpen(false);
            toast.success(m.eski.silindi);
            return null;
          }}
        />
      ) : null}
    </Card>
  );
}
