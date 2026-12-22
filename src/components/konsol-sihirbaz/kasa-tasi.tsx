"use client";

import { Copy, MonitorDown, RefreshCw, Send, Unlink, Wifi, WifiOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import type { InstallAction, ReleaseAction, SerbestBilgisi } from "@/components/sube-ekleme/sube-ekleme-client";
import { UzaktanAnahtariNotu } from "@/components/sube-islemleri/uzaktan-anahtari";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { PasswordInput } from "@/components/ui/password-input";
import { useWizard, WizardPanel, type WizardStep } from "@/components/ui/wizard";
import { canliBaslik } from "@/lib/asilpos/kasa-acilis";
import { gunMetni, kasaDurumMetni, YENI_KURULUM_ONEKI, type KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import { dayMonthYearTR } from "@/lib/asilpos/switch";
import { epostaGecerli } from "@/lib/branches";
import { dateTimeTR } from "@/lib/format";
import { adOnayiTutar, izinliAdim, tasimaKasaDurumu, type Birakma } from "@/lib/konsol-sihirbazlari";
import { isStepUpError } from "@/lib/step-up";
import { KONSOL_LISANS_YOLU, konsolSubeYolu } from "@/lib/yonetim-host";
import type { KurulumSonucu } from "@/server/actions/branches";

import { AdimBasi, BilgiListesi, SecimKartlari, SihirbazCercevesi } from "./ortak";

/*
 * Konsol › Sihirbazlar › Kasayı yeni bilgisayara taşı (docs/ASILPOS.md › Kasa açılışı, › Kasayı serbest bırak): şube →
 * ne olacak → eski kasayı durdur → yeni bilgisayara kurulum bağlantısı → yeni bilgisayarda → bağlantı durumu. Var olan
 * eylemler: releaseBranchTill (asıl yönetici, konsol oturumu, şubenin adı ve kendi parolanız; requireStepUp) ve
 * sendBranchInstall (asıl yönetici; kurulu kasa varken sunucu onay ister, confirmReplace). Güvenli sıra: eski
 * bilgisayarda gün kapatılır, sonra eski kasa serbest bırakılır (anahtarı yenilenir, panele yazamaz), sonra yeni
 * kurulum bağlantısı gider; iki kasa aynı anda şubenin anahtarını taşımaz. Kasası kurulu olmayan şubede durdurma adımı
 * geçilir.
 */

export interface KasaBaglantisi {
  online: boolean;
  lastSeen: number | null;
  surum: string | null;
}

export interface TasimaSubesi {
  id: string;
  name: string;
}

const ADIMLAR: readonly WizardStep[] = [
  { id: "sube", title: "Şube" },
  { id: "ne", title: "Ne olacak" },
  { id: "eski", title: "Eski kasa" },
  { id: "yeni", title: "Kurulum bağlantısı" },
  { id: "kurulum", title: "Yeni bilgisayarda" },
  { id: "durum", title: "Bağlantı" },
];

export function KasaTasiSihirbazi({
  subeler,
  durum,
  emails,
  serbest,
  baglanti,
  uzaktanHatasi,
  girisHesabi,
  releaseAction,
  installAction,
}: {
  subeler: TasimaSubesi[];
  durum: Record<string, KasaDurumu>;
  emails: Record<string, string | null>;
  serbest: Record<string, SerbestBilgisi>;
  /** Şubenin güncel kasası AsilPOS Uzaktan'a göre; Uzaktan'a ulaşılamadıysa boş */
  baglanti: Record<string, KasaBaglantisi>;
  uzaktanHatasi: string | null;
  girisHesabi: string;
  releaseAction: ReleaseAction;
  installAction: InstallAction;
}) {
  const router = useRouter();
  const wizard = useWizard(ADIMLAR);
  const [secili, setSecili] = useState<string | null>(subeler.length === 1 ? subeler[0]!.id : null);
  const [anlasildi, setAnlasildi] = useState(false);
  /** Bu oturumda serbest bırakılan kasa (şube, bırakmadan önceki kaydın anı, etkisi görüldü mü): src/lib/konsol-sihirbazlari.ts tasimaKasaDurumu */
  const [birakma, setBirakma] = useState<(Birakma & { subeId: string }) | null>(null);
  const [ad, setAd] = useState("");
  const [parola, setParola] = useState("");
  const [parolaHatasi, setParolaHatasi] = useState<string | null>(null);
  const [eposta, setEposta] = useState<string | null>(null);
  const [onay, setOnay] = useState<string | null>(null);
  const [sonuc, setSonuc] = useState<KurulumSonucu | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const sube = subeler.find((b) => b.id === secili) ?? null;
  const sunucu: KasaDurumu = (sube && durum[sube.id]) || { durum: "yok" };
  const bu = birakma && birakma.subeId === sube?.id ? birakma : null;
  const { gorunen: d, yeniKasa, etkiGoruldu } = tasimaKasaDurumu(sunucu, bu);
  // Yenilenen veri bırakmanın etkisini gösterdi: maske kalkar, bundan sonra kurulu görünen kasa yeni kasadır
  if (bu && etkiGoruldu && !bu.etkiGoruldu) setBirakma({ ...bu, etkiGoruldu: true });
  const birakildi = bu !== null;
  const kurulu = d.durum === "kurulu" && !yeniKasa;
  const bilgi = (sube && serbest[sube.id]) || { canli: false, anahtarOrtamda: false };
  const adres = eposta ?? (sube ? (emails[sube.id] ?? "") : "");
  const adresHatasi = !adres.trim() ? "Şubenin e-postasını yazın" : !epostaGecerli(adres) ? "E-posta adresi geçersiz" : null;
  const izinli = izinliAdim([sube !== null, anlasildi, !kurulu, sonuc !== null || d.durum === "bekliyor" || yeniKasa, true]);

  function subeSec(id: string) {
    if (id === secili) return;
    setSecili(id);
    setAnlasildi(false);
    setAd("");
    setParola("");
    setParolaHatasi(null);
    setEposta(null);
    setSonuc(null);
  }

  function durdur() {
    if (!sube || !adOnayiTutar(ad, sube.name) || !parola) return;
    setParolaHatasi(null);
    const password = parola;
    basla(async () => {
      const r = await releaseAction({ id: sube.id, ad }, { password });
      if (!r.ok) {
        if (isStepUpError(r.error)) return void setParolaHatasi(r.error);
        return void toast.error(r.error);
      }
      setParola("");
      setBirakma({ subeId: sube.id, kuruldu: sunucu.durum === "kurulu" ? (sunucu.kuruldu ?? null) : null, etkiGoruldu: false });
      toast.success(`${sube.name}: eski kasa durduruldu`, { description: "Şimdi yeni bilgisayara kurulum bağlantısı gönderin." });
      router.refresh();
    });
  }

  function gonder(confirmReplace = false) {
    if (!sube || adresHatasi) return;
    basla(async () => {
      const r = await installAction({ id: sube.id, email: adres.trim(), ...(confirmReplace ? { confirmReplace: true } : {}) });
      if (!r.ok) {
        // Arada bu şubeye bir kasa bağlandı: sunucu onay ister (yeni kurulum eskisinin yerine geçer)
        if (!confirmReplace && r.error.startsWith(YENI_KURULUM_ONEKI)) return void setOnay(r.error.slice(YENI_KURULUM_ONEKI.length).trim());
        return void toast.error(r.error);
      }
      setOnay(null);
      setSonuc(r.data);
      toast.success(r.data.mailError ? "Bağlantı hazır; e-posta gitmedi" : `Kurulum bağlantısı ${r.data.email} adresine gönderildi`);
      router.refresh();
    });
  }

  const adim = wizard.step.id;
  const ileriNotu =
    adim === "sube"
      ? "Bir şube seçin"
      : adim === "ne"
        ? "Okuduğunuzu işaretleyin"
        : adim === "eski"
          ? "Önce eski kasayı durdurun"
          : adim === "yeni"
            ? "Önce kurulum bağlantısını gönderin"
            : null;
  const b = sube ? baglanti[sube.id] : undefined;

  return (
    <>
      <SihirbazCercevesi wizard={wizard} adimlar={ADIMLAR} izinli={izinli} onIleri={wizard.next} kilitli={bekliyor} ileriNotu={ileriNotu}>
        <WizardPanel id="sube" title="Şube" active={adim === "sube"} className="space-y-4">
          <AdimBasi baslik="Hangi şubenin kasası taşınıyor?" aciklama="Yalnız açık fiziksel şubeler. Kasanın bugünkü durumu kartın altında." />
          {subeler.length ? (
            <SecimKartlari
              name="kt-sube"
              etiket="Şube"
              secili={secili}
              onSec={subeSec}
              secenekler={subeler.map((s) => ({ id: s.id, baslik: s.name, alt: kasaDurumMetni(durum[s.id] ?? { durum: "yok" }) }))}
            />
          ) : (
            <Notice tone="neutral" size="sm" title="Açık fiziksel şube yok" text="Önce Şubeler ve kasalar'da bir şube açın ya da yeniden açın." />
          )}
        </WizardPanel>

        <WizardPanel id="ne" title="Ne olacak" active={adim === "ne"} className="space-y-4">
          <AdimBasi baslik="Taşırken ne olacak" aciklama="Sıra önemli: eski kasa durmadan yeni kasa kurulmaz, iki kasa aynı anda şubeye yazmaz." />
          {bilgi.canli && sube ? <Notice tone="bad" size="sm" title={canliBaslik(sube.name)} text="Bu kasa bugün kullanılıyor olabilir. Taşımayı gün kapandıktan sonra yapın." /> : null}
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-ink-soft">
            <li>Eski bilgisayarda günü kapatın; gün sonu panele gelsin. {d.durum === "kurulu" ? `Son gelen gün: ${d.sonGun ? dayMonthYearTR(d.sonGun) : "henüz yok"}.` : null}</li>
            <li>Eski kasa durdurulur: şubenin kasa anahtarı yenilenir, eski bilgisayar panele bir daha yazamaz. Geri alınmaz.</li>
            <li>Yeni bilgisayara kurulum bağlantısı gider. Kasa kurulunca şubeye bağlanır; menü, fiyatlar ve personel panelden gelir.</li>
            <li>Eski kasanın kendi kayıtları (geçmiş adisyonlar, raporlar) yeni bilgisayarda buluttan geri yüklenir: kasada patron, gün kapalıyken &ldquo;Buluttan geri yükle&rdquo;.</li>
          </ol>
          {bilgi.anahtarOrtamda ? (
            <Notice tone="warn" size="sm" title="Bu şubenin anahtarı sunucunun ortam değişkeninde (eski kurulum)" text="Yeni anahtar panelde saklanır ve ortamdakinin önüne geçer." />
          ) : null}
          <Checkbox label="Eski bilgisayarda gün kapalı ya da eski bilgisayar artık çalışmıyor" checked={anlasildi} onChange={(e) => setAnlasildi(e.target.checked)} />
        </WizardPanel>

        <WizardPanel id="eski" title="Eski kasa" active={adim === "eski"} className="space-y-4">
          <AdimBasi baslik="Eski kasayı durdurun" aciklama="Şubenin adını yazın ve kendi parolanızla onaylayın. Bekleyen kurulum bağlantıları da iptal olur." />
          {sube && kurulu ? (
            <div className="space-y-4 rounded-card bg-surface p-4 ring-1 ring-line">
              <p className="text-[13px] text-ink-mute">{kasaDurumMetni(d)}</p>
              <Field label={`Onay için şubenin adını yazın: ${sube.name}`} htmlFor="kt-ad">
                <Input id="kt-ad" value={ad} autoComplete="off" onChange={(e) => setAd(e.target.value)} />
              </Field>
              <Field label="Parolanız" htmlFor="kt-parola" error={parolaHatasi}>
                <PasswordInput
                  id="kt-parola"
                  autoComplete="current-password"
                  value={parola}
                  onChange={(e) => setParola(e.target.value)}
                  aria-invalid={parolaHatasi ? true : undefined}
                  className="h-11 pointer-coarse:h-11"
                />
              </Field>
              <Button type="button" variant="danger" onClick={durdur} disabled={bekliyor || !adOnayiTutar(ad, sube.name) || !parola} className="max-sm:w-full">
                <Unlink className="size-4" aria-hidden="true" />
                {bekliyor ? "Bekleyin…" : "Eski kasayı durdur"}
              </Button>
            </div>
          ) : (
            <Notice
              tone="good"
              size="sm"
              title={yeniKasa ? "Yeni kasa bağlandı" : birakildi ? "Eski kasa durduruldu" : "Bu şubede kurulu kasa yok"}
              text={
                yeniKasa
                  ? "Eski kasa durduruldu, yeni kasa şubeye bağlandı. Bağlantı adımında durumuna bakın."
                  : birakildi
                    ? "Eski bilgisayar artık panele yazamaz. İleri ile yeni bilgisayara geçin."
                    : "Durdurulacak bir şey yok; doğrudan yeni bilgisayara geçin."
              }
            />
          )}
        </WizardPanel>

        <WizardPanel id="yeni" title="Kurulum bağlantısı" active={adim === "yeni"} className="space-y-4">
          <AdimBasi baslik="Yeni bilgisayara kurulum bağlantısı" aciklama="Bağlantı 14 gün geçerli ve tek kurulumluktur; yenisi eskisini iptal eder." />
          {d.durum === "bekliyor" && !sonuc ? (
            <Notice tone="neutral" size="sm" title={`Bekleyen bir bağlantı var: son geçerlilik ${gunMetni(d.sonGecerlilik)}`} text="Elinizde yoksa yenisini gönderin; ya da İleri ile devam edin." />
          ) : null}
          <Field label="Şubenin e-postası" htmlFor="kt-eposta" error={adres.trim() ? adresHatasi : null} hint="Bağlantı buraya gider; şubenin panel hesabı yoksa bu adresle açılır.">
            <Input id="kt-eposta" type="email" inputMode="email" autoComplete="off" value={adres} onChange={(e) => setEposta(e.target.value)} />
          </Field>
          <Button type="button" variant={sonuc ? "secondary" : "primary"} onClick={() => gonder()} disabled={bekliyor || !!adresHatasi} className="max-sm:w-full">
            <Send className="size-4" aria-hidden="true" />
            {bekliyor ? "Gönderiliyor…" : sonuc ? "Yeniden gönder" : "Bağlantıyı gönder"}
          </Button>
          {sonuc ? <SonucKutusu sonuc={sonuc} /> : null}
        </WizardPanel>

        <WizardPanel id="kurulum" title="Yeni bilgisayarda" active={adim === "kurulum"} className="space-y-4">
          <AdimBasi baslik="Yeni bilgisayarda yapılacaklar" aciklama="Kasanın başındaki kişiye bu adımları iletin." />
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-ink-soft">
            <li>Bağlantıyı yeni kasa bilgisayarında açın ve dosyayı indirin.</li>
            <li>İnen dosyayı çalıştırın; AsilPOS kurulur, açılır ve bu şubeye kendiliğinden bağlanır.</li>
            <li>Eski kayıtlar gerekiyorsa kasada patron, gün kapalıyken &ldquo;Buluttan geri yükle&rdquo; ile eski bilgisayarın son yedeğini seçer.</li>
            <li>Kasa Asil yönetim paneli girişi isterse {girisHesabi} hesabıyla girin ve şubeyi seçin.</li>
          </ol>
          <Notice tone="neutral" size="sm" title="İlk personel" text="Şubede ilk personel ayarlıysa yeni kasa ilk açılışta onları alır. Değiştirmek Şubeler ve kasalar'da." />
        </WizardPanel>

        <WizardPanel id="durum" title="Bağlantı" active={adim === "durum"} className="space-y-4">
          <AdimBasi baslik="Kasanın bağlantısı" aciklama="Yeni kasa bağlanınca burada Kasa kurulu görünür. Durumu yenileyerek bakın." />
          {sube ? (
            <BilgiListesi
              satirlar={[
                ["Şube", sube.name],
                ["Kasa", yeniKasa ? `Yeni kasa bağlandı · ${kasaDurumMetni(d)}` : kasaDurumMetni(d)],
                [
                  "AsilPOS Uzaktan",
                  b ? (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {b.online ? (
                        <Badge tone="green">
                          <Wifi className="size-3.5" aria-hidden="true" /> Çevrimiçi
                        </Badge>
                      ) : (
                        <Badge tone="gray">
                          <WifiOff className="size-3.5" aria-hidden="true" /> Çevrimdışı
                        </Badge>
                      )}
                      <span className="font-normal text-ink-mute">
                        {b.surum ? `sürüm ${b.surum}` : "sürüm bilinmiyor"}
                        {b.lastSeen ? ` · son görülme ${dateTimeTR(new Date(b.lastSeen))}` : ""}
                      </span>
                    </span>
                  ) : uzaktanHatasi ? (
                    `Bilgi alınamadı: ${uzaktanHatasi}`
                  ) : (
                    "Bu şubede kayıtlı kasa yok"
                  ),
                ],
              ]}
            />
          ) : null}
          <p className="text-[13px] text-ink-mute">
            Eski bilgisayar AsilPOS Merkez&apos;de eski kurulum olarak kalır; <Link href={KONSOL_LISANS_YOLU} className="font-medium text-accent-ink underline underline-offset-2">Lisans ve güncelleme</Link>
            &apos;den bakabilirsiniz.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => router.refresh()} className="max-sm:w-full">
              <RefreshCw className="size-4" aria-hidden="true" /> Durumu yenile
            </Button>
            {sube ? (
              <ButtonLink href={konsolSubeYolu(sube.id)} variant="secondary" className="max-sm:w-full">
                <MonitorDown className="size-4" aria-hidden="true" /> Şube işlemleri
              </ButtonLink>
            ) : null}
          </div>
        </WizardPanel>
      </SihirbazCercevesi>

      <ConfirmDialog
        open={onay !== null}
        onClose={() => setOnay(null)}
        onConfirm={() => gonder(true)}
        pending={bekliyor}
        title={`${sube?.name ?? "Şube"}: yeni kurulum`}
        description={onay ?? ""}
        confirmLabel="Yine de kur"
        tone="primary"
      />
    </>
  );
}

/** Gönderilen bağlantı: e-postanın gidip gitmediği, bağlantı ve son geçerliliği, kopyala */
function SonucKutusu({ sonuc }: { sonuc: KurulumSonucu }) {
  return (
    <div className="space-y-3">
      {sonuc.mailError ? (
        <Notice tone="warn" size="sm" title="E-posta gitmedi" text={`Bağlantıyı kopyalayıp kendiniz iletin. Neden: ${sonuc.mailError}`} />
      ) : (
        <Notice tone="good" size="sm" title={`Bağlantı ${sonuc.email} adresine gönderildi`} text={`Son geçerlilik ${gunMetni(sonuc.expiresAt)}.`} />
      )}
      <UzaktanAnahtariNotu uzaktan={sonuc.uzaktan} ekran="kurulum" />
      <code className="block rounded-lg bg-sunken p-3 text-[12px] break-all text-ink">{sonuc.link}</code>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="max-sm:w-full"
        onClick={() => {
          void navigator.clipboard?.writeText(sonuc.link).then(
            () => toast.success("Bağlantı kopyalandı"),
            () => toast.error("Kopyalanamadı"),
          );
        }}
      >
        <Copy className="size-4" aria-hidden="true" /> Bağlantıyı kopyala
      </Button>
    </div>
  );
}
