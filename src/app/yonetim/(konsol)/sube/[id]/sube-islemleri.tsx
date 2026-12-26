"use client";

import { ArchiveRestore, Download, Power, Shuffle, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { silinenlerMetin } from "@/components/sube-islemleri/metin";
import { GeriAlDugmesi, KaliciSilDugmesi } from "@/components/sube-islemleri/silinenler";
import { useActionTransition } from "@/components/ui/action-error";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import {
  BRANCH_KIND_LABEL,
  BRANCH_KINDS,
  BRANCH_POS_SOURCE_LABEL,
  posSourceOptions,
  branchChangeError,
  FIXED_BRANCH_IDS,
  type BranchKind,
  type BranchPosSource,
  type BranchRow,
} from "@/lib/branches";
import { dilYereli, type Dil } from "@/lib/dil";
import { POS_OFF_CONFIRM_PREFIX } from "@/lib/pos/tills";
import { AD_TUTMUYOR, adOnayiTutar, ONCE_KAPATIN, SILINENLER_GUN, silinenSureMetni, silmeYolu } from "@/lib/sube-silme";
import { kapananSubeUyarisi } from "@/lib/yonetici-kapsami";
import { KONSOL_SUBELER_YOLU, konsolSubeKayitlariYolu } from "@/lib/yonetim-host";
import { deleteBranch, moveBranchToTrash, updateBranch } from "@/server/actions/branches";

/*
 * Yönetim konsolu › Şubeler ve kasalar › şube (docs/SUBE.md › Şube işlemleri): açık / kapalı durumu, tür ve kasa
 * programı, silme. Var olan sunucu eylemleri (updateBranch yalnız bu alanlarla, deleteBranch); kurallar saf dosyadan
 * (branchChangeError) okunur, ekran sunucuyla aynı şeyi önceden söyler, sunucu yine denetler. Her yıkıcı işlem onay
 * penceresiyle; canlı şubede (son günlerde kasadan gün sonu geldi) pencerede kırmızı uyarı. AsilPOS'tan çıkışın onayı
 * sunucudan (posOffConfirmText), ladmin'dekiyle aynı. ModPOS yeniden seçilemez (posSourceOptions; kayıtlı eski değer görünür).
 */

/** Canlı şubenin pencere uyarısı (başlık canliBaslik, sunucu sayfasında hesaplanır) */
function CanliNotu({ canli }: { canli: string | null }) {
  return canli ? <Notice tone="bad" size="sm" title={canli} text="Bu şubenin kasası çalışıyor. Bu işlem bugünkü kasayı etkileyebilir; emin değilseniz vazgeçin." /> : null;
}

const others = (rows: readonly BranchRow[], id: string) => rows.filter((b) => b.id !== id);

/** Açık / kapalı: kapatmak ve yeniden açmak (sabit kayıt ve son açık şube kapatılmaz) */
export function DurumKarti({
  branch,
  rows,
  canli,
  girisYapamayacaklar,
}: {
  branch: BranchRow;
  rows: BranchRow[];
  canli: string | null;
  /** Şube kapanınca açık şubesi kalmayan yöneticilerin adları */
  girisYapamayacaklar: string[];
}) {
  const [soru, setSoru] = useState(false);
  const [bekliyor, basla] = useActionTransition();
  const kapat = branch.active;
  const yoneticiUyarisi = kapananSubeUyarisi(girisYapamayacaklar);
  const hata = branchChangeError(branch, { kind: branch.kind, posSource: branch.posSource, active: !branch.active }, others(rows, branch.id));

  function uygula() {
    basla(async () => {
      const r = await updateBranch({ id: branch.id, active: !branch.active });
      if (!r.ok) return void toast.error(r.error);
      setSoru(false);
      toast.success(kapat ? `${branch.name} kapatıldı` : `${branch.name} yeniden açıldı`);
    });
  }

  return (
    <Card id="durum">
      <CardHeader
        icon={<Power />}
        title="Açık / kapalı"
        description={kapat ? "Şube açık: seçicide, listelerde ve toplamlarda görünür." : "Şube kapalı: seçicide ve toplamlarda görünmez, kayıtları durur."}
      />
      <div className="space-y-2 px-5 pb-5">
        {/* Kapatma geri alınabilir (yeniden açılır): kırmızı dolgu yalnız silmede; onay penceresi kırmızı */}
        <Button variant={kapat ? "secondary" : "primary"} onClick={() => setSoru(true)} disabled={bekliyor || !!hata} className="max-sm:w-full">
          <Power className="size-4" aria-hidden="true" />
          {kapat ? "Şubeyi kapat" : "Şubeyi yeniden aç"}
        </Button>
        {hata ? <p className="text-[13px] text-ink-mute">{hata}</p> : null}
      </div>
      <ConfirmDialog
        open={soru}
        onClose={() => setSoru(false)}
        onConfirm={uygula}
        pending={bekliyor}
        tone={kapat ? "danger" : "primary"}
        confirmLabel={kapat ? "Kapat" : "Yeniden aç"}
        title={kapat ? `${branch.name} kapatılsın mı?` : `${branch.name} yeniden açılsın mı?`}
        description={
          <div className="space-y-3">
            {kapat ? <CanliNotu canli={canli} /> : null}
            {kapat && yoneticiUyarisi ? <Notice tone="warn" size="sm" title={yoneticiUyarisi} /> : null}
            <p>
              {kapat
                ? "Şube seçicide ve toplamlarda görünmez; kayıtları silinmez, sonra yeniden açılabilir. Bekleyen kasa kurulum bağlantıları iptal olur, kurulu kasanın anahtarı değişmez."
                : "Şube yeniden seçicide ve toplamlarda görünür; kayıtları olduğu gibi durur."}
            </p>
          </div>
        }
      />
    </Card>
  );
}

/** Kasa programının değişince ne olacağı (onay penceresinde) */
function programEtkisi(from: BranchPosSource, to: BranchPosSource): string | null {
  if (from === to) return null;
  if (to === "asilpos") return "AsilPOS'un gün sonları geçiş günü seçilince sayılır; o güne dek deneme sayılır.";
  return "Online kanalın kasası olmaz: gün sonu gelmez.";
}

/** Tür ve kasa programı (sabit kaydın türü değişmez; online kanalın kasası olmaz) */
export function KasaProgramiKarti({ branch, rows, canli }: { branch: BranchRow; rows: BranchRow[]; canli: string | null }) {
  // Sayfa kartı şubenin tür ve kasa programıyla anahtarlar (key): kayıttan sonra sunucunun yeni değeriyle yeniden kurulur
  const [t, setT] = useState<{ kind: BranchKind; posSource: BranchPosSource }>({ kind: branch.kind, posSource: branch.posSource });
  const [soru, setSoru] = useState(false);
  /** Sunucunun sorduğu AsilPOS'tan çıkış onayı (posOffConfirmText) */
  const [posOff, setPosOff] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();
  const sabit = FIXED_BRANCH_IDS.includes(branch.id);
  const degisti = t.kind !== branch.kind || t.posSource !== branch.posSource;
  const hata = degisti ? branchChangeError(branch, { kind: t.kind, posSource: t.posSource, active: branch.active }, others(rows, branch.id)) : null;

  /** Tür değişince kasa programı kendiliğinden uyar: online kanalın kasası olmaz (ladmin'in penceresiyle aynı) */
  function turDegis(kind: BranchKind) {
    setT((o) => ({ kind, posSource: kind === "online" ? "yok" : o.posSource === "yok" ? "asilpos" : o.posSource }));
  }

  function kaydet(confirmPosOff = false) {
    basla(async () => {
      const r = await updateBranch({ id: branch.id, kind: t.kind, posSource: t.posSource, ...(confirmPosOff ? { confirmPosOff } : {}) });
      if (!r.ok) {
        // Kasası AsilPOS olan şube AsilPOS'tan çıkıyor ve AsilPOS'u kullanıyor: geçiş günü silinecek, sunucu onay ister
        if (!confirmPosOff && r.error.startsWith(POS_OFF_CONFIRM_PREFIX)) {
          setSoru(false);
          return void setPosOff(r.error.slice(POS_OFF_CONFIRM_PREFIX.length).trim());
        }
        return void toast.error(r.error);
      }
      setSoru(false);
      setPosOff(null);
      toast.success(`${branch.name}: kasa programı ${BRANCH_POS_SOURCE_LABEL[t.posSource]}`);
    });
  }

  const etki = programEtkisi(branch.posSource, t.posSource);
  return (
    <Card>
      <CardHeader icon={<Shuffle />} title="Tür ve kasa programı" description="Gün sonunun hangi programdan geldiği. Değiştirmek geçmiş kayıtları silmez." />
      <div className="space-y-4 px-5 pb-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tür" htmlFor="ks-tur" hint={sabit ? "Bu kaydın türü değiştirilemez." : undefined}>
            <Select id="ks-tur" value={t.kind} disabled={sabit || bekliyor} onChange={(e) => turDegis(e.target.value as BranchKind)}>
              {BRANCH_KINDS.map((k) => (
                <option key={k} value={k}>
                  {BRANCH_KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Kasa programı" htmlFor="ks-kasa" error={hata}>
            <Select id="ks-kasa" value={t.posSource} disabled={t.kind === "online" || bekliyor} onChange={(e) => setT((o) => ({ ...o, posSource: e.target.value as BranchPosSource }))}>
              {posSourceOptions(branch.posSource).map((p) => (
                <option key={p} value={p}>
                  {BRANCH_POS_SOURCE_LABEL[p]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setSoru(true)} disabled={bekliyor || !degisti || !!hata} className="max-sm:w-full">
            Kaydet
          </Button>
          {degisti ? (
            <Button variant="ghost" onClick={() => setT({ kind: branch.kind, posSource: branch.posSource })} disabled={bekliyor} className="max-sm:w-full">
              Vazgeç
            </Button>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        open={soru}
        onClose={() => setSoru(false)}
        onConfirm={() => kaydet()}
        pending={bekliyor}
        confirmLabel="Değiştir"
        title="Kasa programı değişsin mi?"
        description={
          <div className="space-y-3">
            <CanliNotu canli={canli} />
            <p>
              {t.kind !== branch.kind ? `Tür: ${BRANCH_KIND_LABEL[branch.kind]} → ${BRANCH_KIND_LABEL[t.kind]}. ` : null}
              Kasa programı: {BRANCH_POS_SOURCE_LABEL[branch.posSource]} → {BRANCH_POS_SOURCE_LABEL[t.posSource]}.
            </p>
            {etki ? <p>{etki}</p> : null}
          </div>
        }
      />
      <ConfirmDialog
        open={posOff !== null}
        onClose={() => setPosOff(null)}
        onConfirm={() => kaydet(true)}
        pending={bekliyor}
        confirmLabel="AsilPOS'tan çık"
        title="Kasa AsilPOS'tan çıksın mı?"
        description={posOff ?? ""}
      />
    </Card>
  );
}

/** Silme penceresinin ve kartının ortak metni: Silinenler'e taşınan şubeye ne olur */
export const SILINENLER_ETKISI = silinenlerMetin.tr.kart.etkisi(SILINENLER_GUN);

/**
 * Silme (docs/SUBE.md › Şube işlemleri › Silme; kural src/lib/sube-silme.ts silmeYolu). Hiç kaydı olmayan şube bugünkü
 * gibi tek onayla hemen silinir. Kaydı olan şubede üç adım: (1) kayıtları indir (dosya; sunucu zorlamaz, ekran indirmeden
 * taşıtmaz), (2) şubenin adını yaz, (3) Silinenler'e taşı. Şube açıksa düğme kapalı ("Önce şubeyi kapatın", Açık / kapalı
 * kartına bağlantı). Sabit kayıtta ve ayarı başka şubece kullanılan şubede nedeni
 */
export function SilKarti({ branch, silinemez, kayit, canli }: { branch: BranchRow; silinemez: string | null; kayit: number; canli: string | null }) {
  const router = useRouter();
  const [soru, setSoru] = useState(false);
  /** Sunucu "kaydı var" dediyse (sayfa açıkken kayıt geldi) ekran taşıma adımlarına geçer */
  const [tasima, setTasima] = useState(silmeYolu(branch, kayit) === "tasima");
  const [indirildi, setIndirildi] = useState(false);
  const [ad, setAd] = useState("");
  const [bekliyor, basla] = useActionTransition();
  const adTutar = adOnayiTutar(ad, branch.name);

  function sil() {
    basla(async () => {
      const r = await deleteBranch({ id: branch.id });
      if (!r.ok) return void toast.error(r.error);
      setSoru(false);
      if (!r.data.silindi) {
        setTasima(true);
        return void toast.info(`${branch.name} şubesinin kaydı var: önce kayıtları indirin, sonra Silinenler'e taşıyın`);
      }
      toast.success(`${branch.name} silindi`);
      router.push(KONSOL_SUBELER_YOLU);
    });
  }

  function tasi() {
    basla(async () => {
      const r = await moveBranchToTrash({ id: branch.id, confirmName: ad });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${branch.name} Silinenler'e taşındı`);
      router.push(`${KONSOL_SUBELER_YOLU}#silinenler`);
    });
  }

  if (silinemez || !tasima) {
    return (
      <Card>
        <CardHeader icon={<Trash2 />} title="Şubeyi sil" description="Hiç kaydı olmayan şube hemen silinir (yanlış açılan kayıt için)." />
        <div className="space-y-2 px-5 pb-5">
          <Button variant="danger" onClick={() => setSoru(true)} disabled={bekliyor || silinemez !== null} className="max-sm:w-full">
            Şubeyi sil
          </Button>
          {silinemez ? <p className="text-[13px] text-ink-mute">{silinemez}</p> : null}
        </div>
        <ConfirmDialog
          open={soru}
          onClose={() => setSoru(false)}
          onConfirm={sil}
          pending={bekliyor}
          title={`${branch.name} silinsin mi?`}
          description={
            <div className="space-y-3">
              <CanliNotu canli={canli} />
              <p>Şube kaydı silinir; geri alınamaz.</p>
            </div>
          }
        />
      </Card>
    );
  }

  const acik = branch.active;
  return (
    <Card>
      <CardHeader icon={<Trash2 />} title="Şubeyi sil" description={`Bu şubeye yazılmış ${kayit.toLocaleString("tr-TR")} kayıt var: şube Silinenler'e taşınır.`} />
      <div className="space-y-4 px-5 pb-5">
        <p className="text-[13px] leading-5 text-ink-mute">{SILINENLER_ETKISI}</p>
        {acik ? (
          <Notice
            tone="warn"
            size="sm"
            title={ONCE_KAPATIN}
            text="Açık şube Silinenler'e taşınmaz. Kapatınca kasa kurulum bağlantıları iptal olur."
            action={
              <ButtonLink href="#durum" size="sm" variant="secondary">
                Açık / kapalı
              </ButtonLink>
            }
          />
        ) : null}
        <ol className="space-y-4">
          <li className="space-y-2">
            <p className="text-sm font-medium text-ink">1. Kayıtları indirin</p>
            {/* Dosya akışla iner (rota işleyicisi); indirme işlem geçmişine yazılır. Sunucu indirmeyi zorlamaz, ekran ister */}
            <a href={konsolSubeKayitlariYolu(branch.id)} download onClick={() => setIndirildi(true)} className={buttonClass("secondary", "md", "max-sm:w-full")}>
              <Download className="size-4" aria-hidden="true" /> Kayıtları indir
            </a>
            {indirildi ? <p className="text-[13px] text-ink-mute">Dosya iniyor. Bilgisayarınızda açılıp açılmadığına bakın.</p> : null}
          </li>
          <li>
            <Field label="2. Şubenin adını yazın" htmlFor="sil-ad" hint={`Onay için “${branch.name}” yazın.`} error={ad.trim() && !adTutar ? AD_TUTMUYOR : undefined}>
              <Input id="sil-ad" value={ad} autoComplete="off" disabled={acik || bekliyor} onChange={(e) => setAd(e.target.value)} />
            </Field>
          </li>
          <li className="space-y-2">
            <p className="text-sm font-medium text-ink">{"3. Silinenler'e taşıyın"}</p>
            <Button variant="danger" onClick={tasi} disabled={acik || !indirildi || !adTutar || bekliyor} className="max-sm:w-full">
              <Trash2 className="size-4" aria-hidden="true" /> {"Silinenler'e taşı"}
            </Button>
            {!acik && !indirildi ? <p className="text-[13px] text-ink-mute">Önce kayıtları indirin.</p> : null}
          </li>
        </ol>
      </div>
    </Card>
  );
}

/**
 * Silinenler'deki şubenin sayfası (yalnız bu kart): ne zaman silindiği, kalan gün, geri al (şube kapalı döner), kayıtları
 * yeniden indir, kalıcı sil (önizleme ve engellerle; docs/SUBE.md › Kalıcı silme). Okuyanın dilinde (docs/DIL.md)
 */
export function SilinenKarti({ branch, deletedBy }: { branch: BranchRow & { deletedAt: Date }; deletedBy?: string | null }) {
  const m = useMetin(silinenlerMetin).kart;
  const dil = useDil();
  return (
    <Card>
      <CardHeader
        icon={<ArchiveRestore />}
        title={m.baslik}
        description={m.tasindi(tarihSaat(branch.deletedAt, dil), deletedBy ?? null, silinenSureMetni(branch.deletedAt, undefined, dil))}
      />
      <div className="space-y-3 px-5 pb-5">
        <p className="text-[13px] leading-5 text-ink-mute">{m.etkisi(SILINENLER_GUN)}</p>
        <div className="flex flex-wrap gap-2">
          <GeriAlDugmesi id={branch.id} name={branch.name} />
          <KaliciSilDugmesi id={branch.id} name={branch.name} sonra={`${KONSOL_SUBELER_YOLU}#silinenler`} />
          <a href={konsolSubeKayitlariYolu(branch.id)} download className={buttonClass("secondary", "sm", "max-sm:w-full")}>
            <Download className="size-4" aria-hidden="true" /> {m.indir}
          </a>
        </div>
      </div>
    </Card>
  );
}

/** "17 Aralık 2026 14:05" (İstanbul saati); İngilizcede "17 December 2026, 14:05" */
function tarihSaat(d: Date, dil: Dil): string {
  const yaz = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(dilYereli(dil), { timeZone: "Europe/Istanbul", ...o }).format(d);
  const gun = { day: "numeric", month: "long", year: "numeric" } as const;
  const saat = { hour: "2-digit", minute: "2-digit" } as const;
  return dil === "en" ? `${yaz(gun)}, ${yaz(saat)}` : yaz({ ...gun, ...saat });
}
