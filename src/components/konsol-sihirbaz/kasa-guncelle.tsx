"use client";

import { Pin, RefreshCw, Send, Wifi, WifiOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { useWizard, WizardPanel, type WizardStep } from "@/components/ui/wizard";
import type { KanalSurumu, KasaListesi } from "@/lib/asilpos/kasa-guncelleme";
import { isStepUpError, type StepUpConfirm } from "@/lib/step-up";
import { gecerliSonuclar, guncellemeAnahtari, izinliAdim, ortakSabitSurumler, type GuncellemeSatiri, type GuncellemeSonuclari } from "@/lib/konsol-sihirbazlari";
import { KONSOL_LISANS_YOLU } from "@/lib/yonetim-host";
import type { ActionResult } from "@/server/actions/util";

import { AdimBasi, BilgiListesi, SecimKartlari, SihirbazCercevesi } from "./ortak";

/*
 * Konsol › Sihirbazlar › Kasaları güncelle (O1; Lisans ve güncelleme'deki kasa satırlarının çoklu hâli): kasaları seç →
 * şimdi güncelle ya da bir sürüme sabitle → gözden geçir ve gönder. Var olan eylemler: kasaSimdiGuncelle ve
 * kasaSurumuSabitle (asıl yönetici, konsol oturumu: requireAnaAdmin("kasaGuncelleme"); her çağrıda parola onayı,
 * requireStepUp; hedef kasa Merkez'in listesinden sunucuda yeniden denetlenir). Parola bir kez sorulur, kasalara sırayla
 * gider; parolayla ilgili hata pencerede kalır ve sıra durur, öteki hata yalnız o kasanın satırına yazılır. Sürümü sabit
 * kasa seçilmez: sabitlemesi Lisans ve güncelleme'de kaldırılır.
 */

type IslemSonucu = ActionResult<{ metin: string }>;
export type GuncelleAction = (input: { kurulum: string }, confirm?: StepUpConfirm) => Promise<IslemSonucu>;
export type SabitleAction = (input: { kurulum: string; build: number }, confirm?: StepUpConfirm) => Promise<IslemSonucu>;

const ADIMLAR: readonly WizardStep[] = [
  { id: "kasalar", title: "Kasalar" },
  { id: "islem", title: "İşlem" },
  { id: "gonder", title: "Gönder" },
];

type Islem = "guncelle" | "sabitle";

export function KasaGuncelleSihirbazi({
  satirlar,
  enYeni,
  surumler,
  hata,
  guncelleAction,
  sabitleAction,
}: {
  satirlar: GuncellemeSatiri[];
  enYeni: KasaListesi["enYeni"];
  surumler: KanalSurumu[];
  /** AsilPOS Uzaktan'a ulaşılamadıysa nedeni */
  hata: string | null;
  guncelleAction: GuncelleAction;
  sabitleAction: SabitleAction;
}) {
  const router = useRouter();
  const wizard = useWizard(ADIMLAR);
  const [secim, setSecim] = useState<string[]>([]);
  const [islem, setIslem] = useState<Islem>("guncelle");
  const [build, setBuild] = useState<number | null>(null);
  const [soru, setSoru] = useState(false);
  /** Gönderimin sonuçları, işleme ve sabitlenen sürüme bağlı (guncellemeAnahtari): işlem ya da sürüm değişince gösterilmez */
  const [kayit, setKayit] = useState<GuncellemeSonuclari>({ anahtar: "", kasalar: {} });
  const [bekliyor, basla] = useActionTransition();

  const secili = satirlar.filter((s) => s.uygun && secim.includes(s.id));
  const ortak = ortakSabitSurumler(
    secili.map((s) => s.kurulum),
    surumler,
  );
  const hedefBuild = ortak.some((v) => v.build === build) ? build : (ortak[0]?.build ?? null);
  const hedefSurum = ortak.find((v) => v.build === hedefBuild) ?? null;
  const anahtar = guncellemeAnahtari(islem, hedefBuild);
  const sonuclar = gecerliSonuclar(kayit, anahtar);
  /** İşlemin gideceği kasalar: güncellemede yalnız geride olanlar, daha önce başarıyla gönderilenler hariç */
  const hedefler = (islem === "guncelle" ? secili.filter((s) => s.geride) : secili).filter((s) => !sonuclar[s.id]?.ok);
  const islemHazir = islem === "guncelle" ? secili.some((s) => s.geride) : hedefBuild !== null;
  const izinli = izinliAdim([secili.length > 0, islemHazir]);
  const adim = wizard.step.id;

  function sec(id: string, acik: boolean) {
    setSecim((x) => (acik ? [...x, id] : x.filter((y) => y !== id)));
    // Yalnız bu kasanın sonucu düşer; öteki kasaların gönderimi geçerli kalır
    setKayit((k) => {
      const { [id]: _dusen, ...kalan } = k.kasalar;
      return { ...k, kasalar: kalan };
    });
  }

  /** Parola bir kez: kasalara sırayla. Parola hatası pencerede kalır (dönen metin), sıra durur */
  async function gonder(password: string): Promise<string | null> {
    const yeni: GuncellemeSonuclari["kasalar"] = { ...sonuclar };
    for (const s of hedefler) {
      const r =
        islem === "guncelle" ? await guncelleAction({ kurulum: s.id }, { password }) : await sabitleAction({ kurulum: s.id, build: hedefBuild! }, { password });
      if (!r.ok && isStepUpError(r.error)) {
        setKayit({ anahtar, kasalar: yeni });
        return r.error;
      }
      yeni[s.id] = r.ok ? { ok: true, metin: r.data.metin } : { ok: false, metin: r.error };
    }
    setKayit({ anahtar, kasalar: yeni });
    setSoru(false);
    const hatali = hedefler.filter((s) => !yeni[s.id]?.ok).length;
    if (hatali) toast.error(`${hatali} kasaya gönderilemedi`, { description: "Nedeni kasanın satırında." });
    else toast.success(islem === "guncelle" ? "Güncelleme istendi" : "Sabitleme gönderildi");
    router.refresh();
    return null;
  }

  const onayla = (password: string) => new Promise<string | null>((resolve, reject) => basla(async () => gonder(password).then(resolve, reject)));

  if (hata) {
    return <Notice tone="warn" title="Kasaların listesi alınamadı" text={hata} />;
  }

  return (
    <>
      <SihirbazCercevesi
        wizard={wizard}
        adimlar={ADIMLAR}
        izinli={izinli}
        onIleri={wizard.next}
        onBitir={() => hedefler.length && setSoru(true)}
        kilitli={bekliyor}
        ileriNotu={adim === "kasalar" ? "En az bir kasa seçin" : islem === "guncelle" ? "Seçilen kasalar zaten güncel; sürüm sabitlemeyi seçin" : "Seçilen kasaların ortak sürümü yok"}
        son={
          <Button type="submit" disabled={bekliyor || !hedefler.length} className="max-sm:h-11 max-sm:flex-1">
            <Send className="size-4" aria-hidden="true" />
            {hedefler.length ? `${hedefler.length} kasaya gönder` : "Gönderildi"}
          </Button>
        }
      >
        <WizardPanel id="kasalar" title="Kasalar" active={adim === "kasalar"} className="space-y-4">
          <AdimBasi
            baslik="Hangi kasalar güncellensin?"
            aciklama={enYeni ? `Kanalın son sürümü ${enYeni.version}. Kasalar yeni sürümü yalnız gün kapalıyken kurar.` : "Kanalın son sürümü bilinmiyor."}
          />
          {satirlar.length ? (
            <ul className="flex flex-col gap-2">
              {satirlar.map((s) => (
                <li key={s.id} className="rounded-2xl bg-surface px-4 py-3 ring-1 ring-line">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
                    {s.uygun ? (
                      <Checkbox label={<span className="font-semibold">{s.etiket}</span>} checked={secim.includes(s.id)} onChange={(e) => sec(s.id, e.target.checked)} />
                    ) : (
                      <p className="text-sm font-semibold text-ink-mute">{s.etiket}</p>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {s.online ? (
                        <Badge tone="green">
                          <Wifi className="size-3.5" aria-hidden="true" /> Çevrimiçi
                        </Badge>
                      ) : (
                        <Badge tone="gray">
                          <WifiOff className="size-3.5" aria-hidden="true" /> Çevrimdışı
                        </Badge>
                      )}
                      {s.geride && enYeni ? <Badge tone="blue">Yeni sürüm: {enYeni.version}</Badge> : s.uygun && enYeni ? <Badge tone="gray">Güncel</Badge> : null}
                    </div>
                  </div>
                  <p className="mt-1 text-[13px] text-ink-mute">
                    Sürüm {s.surum}
                    {s.gunAcik === true ? " · gün açık" : s.gunAcik === false ? " · gün kapalı" : ""}
                    {s.neden ? ` · ${s.neden}` : ""}
                  </p>
                  {sonuclar[s.id] ? <p className={sonuclar[s.id]!.ok ? "mt-1 text-[13px] text-good" : "mt-1 text-[13px] text-bad"}>{sonuclar[s.id]!.metin}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <Notice tone="neutral" size="sm" title="AsilPOS Merkez'de kayıtlı kasa yok" text="Kasa ilk kez bağlanınca burada görünür." />
          )}
          {satirlar.some((s) => s.kurulum.sabit) ? (
            <p className="text-[13px] text-ink-mute">
              Sürümü sabit kasanın sabitlemesi{" "}
              <Link href={KONSOL_LISANS_YOLU} className="font-medium text-ink underline underline-offset-2">
                Lisans ve güncelleme
              </Link>
              &apos;de kaldırılır.
            </p>
          ) : null}
        </WizardPanel>

        <WizardPanel id="islem" title="İşlem" active={adim === "islem"} className="space-y-4">
          <AdimBasi baslik="Ne gönderilsin?" aciklama="İki işlem de kasaya bir sonraki bağlantısında (birkaç dakika) ulaşır." />
          <SecimKartlari
            name="kg-islem"
            etiket="İşlem"
            sutun={1}
            secili={islem}
            onSec={(id) => setIslem(id as Islem)}
            secenekler={[
              {
                id: "guncelle",
                baslik: "Şimdi güncelle",
                alt: `${enYeni ? `${enYeni.version} sürümü` : "Kanalın son sürümü"}; kasa gün kapalıyken kurar, açılmazsa eski sürüme döner.`,
                kapali: secili.some((s) => s.geride) ? null : "Seçilen kasalar zaten güncel",
              },
              {
                id: "sabitle",
                baslik: "Sürümü sabitle",
                alt: "Kasa seçilen sürümde kalır; o sürümde değilse gün kapalıyken onu kurar.",
                kapali: ortak.length ? null : "Seçilen kasaların ortak sürümü yok",
              },
            ]}
          />
          {islem === "sabitle" && ortak.length ? (
            <Field label="Sürüm" htmlFor="kg-surum" hint="Kasadakinden eski sürüme sabitlemeyle inilmez.">
              <Select id="kg-surum" value={hedefBuild ?? ""} onChange={(e) => setBuild(Number(e.target.value))}>
                {ortak.map((v) => (
                  <option key={v.build} value={v.build}>
                    {v.surum}
                    {v.tarih ? ` · ${v.tarih}` : ""}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </WizardPanel>

        <WizardPanel id="gonder" title="Gönder" active={adim === "gonder"} className="space-y-4">
          <AdimBasi baslik="Gözden geçirin" aciklama="Göndermek için parolanız bir kez sorulur." />
          <BilgiListesi
            satirlar={[
              ["İşlem", islem === "guncelle" ? `Şimdi güncelle${enYeni ? ` (${enYeni.version})` : ""}` : `Sürümü sabitle (${hedefSurum?.surum ?? "seçilmedi"})`],
              ...secili.map((s): [string, ReactNode] => [
                s.etiket,
                sonuclar[s.id] ? (
                  <span className={sonuclar[s.id]!.ok ? "text-good" : "text-bad"}>{sonuclar[s.id]!.metin}</span>
                ) : islem === "guncelle" && !s.geride ? (
                  "Zaten güncel, gönderilmez"
                ) : (
                  `Şimdi ${s.surum}`
                ),
              ]),
            ]}
          />
          {secili.some((s) => s.gunAcik) ? <Notice tone="neutral" size="sm" title="Günü açık kasa var" text="O kasa güncellemeyi gün kapanınca kurar; satış sürerken bir şey değişmez." /> : null}
        </WizardPanel>
      </SihirbazCercevesi>

      {soru ? (
        <ConfirmPasswordDialog
          onClose={() => setSoru(false)}
          onConfirm={onayla}
          confirmLabel={islem === "guncelle" ? "Güncelleme iste" : "Sabitle"}
          title={`${hedefler.length} kasa: ${islem === "guncelle" ? "şimdi güncelle" : "sürümü sabitle"}`}
          description="Onaylamak için parolanızı girin."
        >
          <p className="text-sm text-ink-soft">
            {islem === "guncelle" ? (
              <>
                <RefreshCw className="mr-1 inline size-3.5" aria-hidden="true" />
                Kasalar yeni sürümü <strong>yalnız gün kapalıyken</strong> kurar.
              </>
            ) : (
              <>
                <Pin className="mr-1 inline size-3.5" aria-hidden="true" />
                Kasalar {hedefSurum?.surum} sürümünde kalır.
              </>
            )}
          </p>
        </ConfirmPasswordDialog>
      ) : null}
    </>
  );
}
