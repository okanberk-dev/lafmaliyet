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
  BRANCH_KINDS,
  posSourceOptions,
  branchChangeError,
  FIXED_BRANCH_IDS,
  type BranchKind,
  type BranchPosSource,
  type BranchRow,
} from "@/lib/branches";
import { dilYereli, type Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { POS_OFF_CONFIRM_PREFIX } from "@/lib/pos/tills";
import { subeIslemHata } from "@/lib/sube-islem-hata-metin";
import { subeListeMetin } from "@/lib/sube-liste-metin";
import { adOnayiTutar, SILINENLER_GUN, silinenSureMetni, silmeYolu } from "@/lib/sube-silme";
import { subeSilmeMetin } from "@/lib/sube-silme-metin";
import { kapananSubeUyarisi } from "@/lib/yonetici-kapsami";
import { KONSOL_SUBELER_YOLU, konsolSubeKayitlariYolu } from "@/lib/yonetim-host";
import { deleteBranch, moveBranchToTrash, updateBranch } from "@/server/actions/branches";

import { subeIslemleriMetin } from "./metin";

/*
 * Yönetim konsolu › Şubeler ve kasalar › şube (docs/SUBE.md › Şube işlemleri): açık / kapalı durumu, tür ve kasa
 * programı, silme. Var olan sunucu eylemleri (updateBranch yalnız bu alanlarla, deleteBranch); kurallar saf dosyadan
 * (branchChangeError) okunur, ekran sunucuyla aynı şeyi önceden söyler, sunucu yine denetler. Her yıkıcı işlem onay
 * penceresiyle; canlı şubede (son günlerde kasadan gün sonu geldi) pencerede kırmızı uyarı. AsilPOS'tan çıkışın onayı
 * sunucudan (posOffConfirmText), ladmin'dekiyle aynı. ModPOS yeniden seçilemez (posSourceOptions; kayıtlı eski değer görünür).
 * Metinler okuyanın dilinde (./metin.ts).
 */

/** Canlı şubenin pencere uyarısı (başlık canliBaslik, sunucu sayfasında hesaplanır) */
function CanliNotu({ canli }: { canli: string | null }) {
  const m = useMetin(subeIslemleriMetin);
  return canli ? <Notice tone="bad" size="sm" title={canli} text={m.canliNot} /> : null;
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
  const dil = useDil();
  const d = useMetin(subeIslemleriMetin).durum;
  const [soru, setSoru] = useState(false);
  const [bekliyor, basla] = useActionTransition();
  const kapat = branch.active;
  const m = kapat ? d.kapat : d.ac;
  const yoneticiUyarisi = kapananSubeUyarisi(girisYapamayacaklar, dil);
  const hata = branchChangeError(branch, { kind: branch.kind, posSource: branch.posSource, active: !branch.active }, others(rows, branch.id));

  function uygula() {
    basla(async () => {
      const r = await updateBranch({ id: branch.id, active: !branch.active });
      if (!r.ok) return void toast.error(r.error);
      setSoru(false);
      toast.success(m.oldu(branch.name));
    });
  }

  return (
    <Card id="durum">
      <CardHeader
        icon={<Power />}
        title={d.baslik}
        description={kapat ? d.acik : d.kapali}
      />
      <div className="space-y-2 px-5 pb-5">
        {/* Kapatma geri alınabilir (yeniden açılır): kırmızı dolgu yalnız silmede; onay penceresi kırmızı */}
        <Button variant={kapat ? "secondary" : "primary"} onClick={() => setSoru(true)} disabled={bekliyor || !!hata} className="max-sm:w-full">
          <Power className="size-4" aria-hidden="true" />
          {m.dugme}
        </Button>
        {hata ? <p className="text-[13px] text-ink-mute">{cozHata(hata, dil)}</p> : null}
      </div>
      <ConfirmDialog
        open={soru}
        onClose={() => setSoru(false)}
        onConfirm={uygula}
        pending={bekliyor}
        tone={kapat ? "danger" : "primary"}
        confirmLabel={m.onay}
        title={m.soru(branch.name)}
        description={
          <div className="space-y-3">
            {kapat ? <CanliNotu canli={canli} /> : null}
            {kapat && yoneticiUyarisi ? <Notice tone="warn" size="sm" title={yoneticiUyarisi} /> : null}
            <p>{m.metin}</p>
          </div>
        }
      />
    </Card>
  );
}

/** Kasa programının değişince ne olacağı (onay penceresinde) */
function programEtkisi(from: BranchPosSource, to: BranchPosSource, dil: Dil): string | null {
  if (from === to) return null;
  const m = subeIslemleriMetin(dil).program.etki;
  return to === "asilpos" ? m.asilpos : m.yok;
}

/** Tür ve kasa programı (sabit kaydın türü değişmez; online kanalın kasası olmaz) */
export function KasaProgramiKarti({ branch, rows, canli }: { branch: BranchRow; rows: BranchRow[]; canli: string | null }) {
  const dil = useDil();
  const ortak = useMetin(subeIslemleriMetin);
  const m = ortak.program;
  const adlar = useMetin(subeListeMetin);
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
        // dil-sabit: önek iki dilde aynı (sunucu ekler, ekran atar)
        if (!confirmPosOff && r.error.startsWith(POS_OFF_CONFIRM_PREFIX)) {
          setSoru(false);
          // dil-sabit: önek ekranda gösterilmez
          return void setPosOff(r.error.slice(POS_OFF_CONFIRM_PREFIX.length).trim());
        }
        return void toast.error(r.error);
      }
      setSoru(false);
      setPosOff(null);
      toast.success(m.degisti(branch.name, adlar.kasa[t.posSource]));
    });
  }

  const etki = programEtkisi(branch.posSource, t.posSource, dil);
  return (
    <Card>
      <CardHeader icon={<Shuffle />} title={m.baslik} description={m.aciklama} />
      <div className="space-y-4 px-5 pb-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={m.tur} htmlFor="ks-tur" hint={sabit ? m.turSabit : undefined}>
            <Select id="ks-tur" value={t.kind} disabled={sabit || bekliyor} onChange={(e) => turDegis(e.target.value as BranchKind)}>
              {BRANCH_KINDS.map((k) => (
                <option key={k} value={k}>
                  {adlar.tur[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={m.kasaProgrami} htmlFor="ks-kasa" error={hata && cozHata(hata, dil)}>
            <Select id="ks-kasa" value={t.posSource} disabled={t.kind === "online" || bekliyor} onChange={(e) => setT((o) => ({ ...o, posSource: e.target.value as BranchPosSource }))}>
              {posSourceOptions(branch.posSource).map((p) => (
                <option key={p} value={p}>
                  {adlar.kasa[p]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setSoru(true)} disabled={bekliyor || !degisti || !!hata} className="max-sm:w-full">
            {ortak.kaydet}
          </Button>
          {degisti ? (
            <Button variant="ghost" onClick={() => setT({ kind: branch.kind, posSource: branch.posSource })} disabled={bekliyor} className="max-sm:w-full">
              {ortak.vazgec}
            </Button>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        open={soru}
        onClose={() => setSoru(false)}
        onConfirm={() => kaydet()}
        pending={bekliyor}
        confirmLabel={m.degistir}
        title={m.soru}
        description={
          <div className="space-y-3">
            <CanliNotu canli={canli} />
            <p>
              {t.kind !== branch.kind ? m.turDegisir(adlar.tur[branch.kind], adlar.tur[t.kind]) : null}
              {m.programDegisir(adlar.kasa[branch.posSource], adlar.kasa[t.posSource])}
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
        confirmLabel={m.cikis.dugme}
        title={m.cikis.soru}
        description={posOff ?? ""}
      />
    </Card>
  );
}

/**
 * Silme (docs/SUBE.md › Şube işlemleri › Silme; kural src/lib/sube-silme.ts silmeYolu). Hiç kaydı olmayan şube bugünkü
 * gibi tek onayla hemen silinir. Kaydı olan şubede üç adım: (1) kayıtları indir (dosya; sunucu zorlamaz, ekran indirmeden
 * taşıtmaz), (2) şubenin adını yaz, (3) Silinenler'e taşı. Şube açıksa düğme kapalı ("Önce şubeyi kapatın", Açık / kapalı
 * kartına bağlantı). Sabit kayıtta ve ayarı başka şubece kullanılan şubede nedeni
 */
export function SilKarti({ branch, silinemez, kayit, canli }: { branch: BranchRow; silinemez: string | null; kayit: number; canli: string | null }) {
  const router = useRouter();
  const ortak = useMetin(subeIslemleriMetin);
  const m = ortak.sil;
  const etkisi = useMetin(silinenlerMetin).kart.etkisi(SILINENLER_GUN);
  const onceKapatin = useMetin(subeIslemHata).silme.onceKapatin;
  const adTutmuyor = useMetin(subeSilmeMetin).adTutmuyor;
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
        return void toast.info(m.kaydiVar(branch.name));
      }
      toast.success(m.silindi(branch.name));
      router.push(KONSOL_SUBELER_YOLU);
    });
  }

  function tasi() {
    basla(async () => {
      const r = await moveBranchToTrash({ id: branch.id, confirmName: ad });
      if (!r.ok) return void toast.error(r.error);
      toast.success(m.tasindi(branch.name));
      router.push(`${KONSOL_SUBELER_YOLU}#silinenler`);
    });
  }

  if (silinemez || !tasima) {
    return (
      <Card>
        <CardHeader icon={<Trash2 />} title={m.baslik} description={m.kayitsiz} />
        <div className="space-y-2 px-5 pb-5">
          <Button variant="danger" onClick={() => setSoru(true)} disabled={bekliyor || silinemez !== null} className="max-sm:w-full">
            {m.baslik}
          </Button>
          {silinemez ? <p className="text-[13px] text-ink-mute">{silinemez}</p> : null}
        </div>
        <ConfirmDialog
          open={soru}
          onClose={() => setSoru(false)}
          onConfirm={sil}
          pending={bekliyor}
          title={m.soru(branch.name)}
          description={
            <div className="space-y-3">
              <CanliNotu canli={canli} />
              <p>{m.metin}</p>
            </div>
          }
        />
      </Card>
    );
  }

  const acik = branch.active;
  return (
    <Card>
      <CardHeader icon={<Trash2 />} title={m.baslik} description={m.kayitli(kayit)} />
      <div className="space-y-4 px-5 pb-5">
        <p className="text-[13px] leading-5 text-ink-mute">{etkisi}</p>
        {acik ? (
          <Notice
            tone="warn"
            size="sm"
            title={onceKapatin}
            text={m.acikSube}
            action={
              <ButtonLink href="#durum" size="sm" variant="secondary">
                {ortak.durum.baslik}
              </ButtonLink>
            }
          />
        ) : null}
        <ol className="space-y-4">
          <li className="space-y-2">
            <p className="text-sm font-medium text-ink">{m.adim.indir}</p>
            {/* Dosya akışla iner (rota işleyicisi); indirme işlem geçmişine yazılır. Sunucu indirmeyi zorlamaz, ekran ister */}
            <a href={konsolSubeKayitlariYolu(branch.id)} download onClick={() => setIndirildi(true)} className={buttonClass("secondary", "md", "max-sm:w-full")}>
              <Download className="size-4" aria-hidden="true" /> {m.indir}
            </a>
            {indirildi ? <p className="text-[13px] text-ink-mute">{m.iniyor}</p> : null}
          </li>
          <li>
            <Field label={m.adim.ad} htmlFor="sil-ad" hint={m.adIpucu(branch.name)} error={ad.trim() && !adTutar ? adTutmuyor : undefined}>
              <Input id="sil-ad" value={ad} autoComplete="off" disabled={acik || bekliyor} onChange={(e) => setAd(e.target.value)} />
            </Field>
          </li>
          <li className="space-y-2">
            <p className="text-sm font-medium text-ink">{m.adim.tasi}</p>
            <Button variant="danger" onClick={tasi} disabled={acik || !indirildi || !adTutar || bekliyor} className="max-sm:w-full">
              <Trash2 className="size-4" aria-hidden="true" /> {m.tasi}
            </Button>
            {!acik && !indirildi ? <p className="text-[13px] text-ink-mute">{m.onceIndirin}</p> : null}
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
