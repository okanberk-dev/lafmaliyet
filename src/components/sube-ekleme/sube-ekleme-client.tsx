"use client";

import { Building2, ChevronDown, CircleCheck, CircleDashed, Clock3, Copy, KeyRound, MonitorDown, Settings2, Unlink, UsersRound, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { PersonelDili } from "@/components/dil/personel-dili";
import { UzaktanAnahtariNotu } from "@/components/sube-islemleri/uzaktan-anahtari";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput, Select } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { PasswordInput } from "@/components/ui/password-input";
import {
  canliBaslik,
  doluSatirlar,
  ILK_PERSONEL_ETIKET,
  ILK_PERSONEL_ROLLERI,
  ilkPersonelHatasi,
  SERBEST_ONAY,
  type IlkPersonel,
  type IlkPersonelDurumu,
  type IlkPersonelRolu,
} from "@/lib/asilpos/kasa-acilis";
import { gunMetni, kasaDurumMetni, YENI_KURULUM_ONEKI, yeniKurulumOnayi, type KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import { UZAKTAN_BEKLENIYOR, type UzaktanDurumu } from "@/lib/asilpos/uzaktan-anahtari";
import {
  BRANCH_ID_MAX,
  BRANCH_KIND_LABEL,
  BRANCH_KINDS,
  BRANCH_NAME_MAX,
  BRANCH_POS_SOURCE_LABEL,
  branchIdError,
  branchSourceError,
  DEFAULT_POS_RATE,
  epostaGecerli,
  posRateError,
  suggestBranchId,
  type BranchKind,
  type BranchPosSource,
  type BranchRow,
} from "@/lib/branches";
import { isStepUpError, type StepUpConfirm } from "@/lib/step-up";
import { oranMetni, oranOf, subeGirdisi, type SubeGirdisi } from "@/lib/sube-sihirbazi";
import { konsolSubeYolu } from "@/lib/yonetim-host";
import type { KurulumSonucu } from "@/server/actions/branches";
import type { ActionResult } from "@/server/actions/util";

/*
 * Şube ekleme (yalnız asıl yönetici; docs/SUBE.md › Şube ekleme): Yönetim konsolunda "Şubeler ve kasalar" (/yonetim/subeler; veri
 * src/server/sube-ekleme.ts). ladmin'deki eski sayfa (/panel/sube-ekleme) artık buraya yönlenir (K-C). Her şube satırında
 * "Şube işlemleri" (/yonetim/sube/[id]: kapatma, silme, tür, kasa programı, geçiş günü, kasa anahtarı); metinler
 * konsolun kendi adlarını anar (ladmin'e gönderme yok). Yeni şube formu (isteğe bağlı ilk personeliyle), fiziksel
 * şubelerin kasa durumu (src/lib/asilpos/kasa-durumu.ts), "Bilgisayara kur" (kurulum bağlantısı; kurulu kasa varsa önce
 * onay), "İlk personeli ayarla" ve "Kasayı serbest bırak" (docs/ASILPOS.md › Kasa açılışı).
 * Kurallar saf dosyalardan okunur, sunucu aynısını denetler. PIN'ler yalnız formda durur: sunucu onları geri vermez,
 * ekranda yalnız "ayarlı" ya da "teslim edildi" görünür.
 */

/** createBranch (kısa form yalnız bugünkü alanları gönderir: src/lib/sube-sihirbazi.ts subeGirdisi) */
export type CreateAction = (input: SubeGirdisi) => Promise<ActionResult<{ id: string; kurulum: KurulumSonucu | null }>>;

export type InstallAction = (input: { id: string; email?: string; confirmReplace?: boolean }) => Promise<ActionResult<KurulumSonucu>>;
export type StaffAction = (input: { id: string; personel: IlkPersonel[] }) => Promise<ActionResult<{ saved: boolean }>>;
export type ReleaseAction = (input: { id: string; ad: string }, confirm?: StepUpConfirm) => Promise<ActionResult<{ id: string }>>;

/** Serbest bırakma penceresinin bilgisi (sunucuda: son gün sonu ve anahtarın kaynağı) */
export type SerbestBilgisi = { canli: boolean; anahtarOrtamda: boolean };

/** Yön gösteren metinler: konsolun kendi adları (ladmin'e gönderme yok) */
const YON_METNI = {
  kasaProgrami:
    "Gün sonu hangi programdan gelir. Günler geçiş gününden itibaren hesaba girer; AsilPOS'a geçiş sonra şubenin Şube işlemleri sayfasında.",
  posOrani: "Bankanın kart satışından kestiği oran; sonradan değiştirilebilir.",
} as const;

/** İlk personelin üç satırı (Patron, Müdür, Barista); boş satır gönderilmez */
type PersonelSatiri = IlkPersonel;
const BOS_PERSONEL: PersonelSatiri[] = ILK_PERSONEL_ROLLERI.map((r) => ({ rol: r.rol, ad: "", pin: "" }));
const PERSONEL_TONU: Record<IlkPersonelDurumu, "green" | "blue" | "gray"> = { yok: "gray", ayarli: "blue", gonderildi: "blue", teslim: "green" };

/** Hızlı ekle formunun taslağı; `posRate` yüzde metni ("2", "1,5") */
type Taslak = { name: string; id: string; kind: BranchKind; posSource: BranchPosSource; posRate: string; openedOn: string; email: string };

const BOS: Taslak = { name: "", id: "", kind: "fiziksel", posSource: "asilpos", posRate: oranMetni(DEFAULT_POS_RATE), openedOn: "", email: "" };

const DURUM_TONU: Record<KasaDurumu["durum"], "green" | "blue" | "gray"> = { kurulu: "green", bekliyor: "blue", yok: "gray" };
/** Durum hapının simgesi: renk tek başına anlam taşımaz (simge ve metin birlikte) */
const DURUM_SIMGESI: Record<KasaDurumu["durum"], LucideIcon> = { kurulu: CircleCheck, bekliyor: Clock3, yok: CircleDashed };
const PERSONEL_SIMGESI: Record<IlkPersonelDurumu, LucideIcon> = { yok: CircleDashed, ayarli: Clock3, gonderildi: Clock3, teslim: CircleCheck };

/** Genel durum › Sihirbazlar › Hızlı ekle bu çapayla gelir: form açılır ve görünür */
const HIZLI_EKLE = "hizli-ekle";

export function SubeEkleme({
  rows,
  emails,
  durum,
  personel,
  serbest,
  uzaktan,
  girisHesabi,
  createAction,
  installAction,
  staffAction,
  releaseAction,
  kanallar,
}: {
  rows: BranchRow[];
  /** Şubelerin kayıtlı e-postası */
  emails: Record<string, string | null>;
  /** Fiziksel şubelerin kasa durumu */
  durum: Record<string, KasaDurumu>;
  /** Fiziksel şubelerin ilk personel durumu (PIN'siz) */
  personel: Record<string, IlkPersonelDurumu>;
  /** Kasası kurulu şubelerin serbest bırakma bilgisi */
  serbest: Record<string, SerbestBilgisi>;
  /** Fiziksel şubelerin Uzaktan anahtarının durumu (değeri değil): mağaza ve yurt dışı şubesinde beklenen anahtar satırda */
  uzaktan: Record<string, UzaktanDurumu>;
  /** Kasada ladmin girişinde kullanılacak hesap: asıl yöneticinin e-postası */
  girisHesabi: string;
  createAction: CreateAction;
  installAction: InstallAction;
  staffAction: StaffAction;
  releaseAction: ReleaseAction;
  /** Listenin altında, Hızlı ekle'den önce (konsol: online kanallar) */
  kanallar?: ReactNode;
}) {
  const subeler = rows.filter((b) => b.kind === "fiziksel").sort((a, b) => Number(b.active) - Number(a.active));
  const [sonuc, setSonuc] = useState<KurulumSonucu | null>(null);
  // "Bilgisayara kur": e-posta penceresi (onaylandıysa `confirmed`) ve kurulu kasanın onayı
  const [kur, setKur] = useState<{ branch: BranchRow; confirmed: boolean } | null>(null);
  const [onay, setOnay] = useState<{ branch: BranchRow; text: string; email?: string } | null>(null);
  /** "İlk personeli ayarla" ve "Kasayı serbest bırak" pencereleri */
  const [ekip, setEkip] = useState<BranchRow | null>(null);
  const [birak, setBirak] = useState<BranchRow | null>(null);
  const [bekliyor, basla] = useActionTransition();

  function kurBasla(b: BranchRow) {
    const d = durum[b.id];
    const text = d ? yeniKurulumOnayi(d) : null;
    if (text) setOnay({ branch: b, text });
    else setKur({ branch: b, confirmed: false });
  }

  function gonder(b: BranchRow, email: string, confirmed: boolean) {
    basla(async () => {
      const r = await installAction({ id: b.id, ...(email.trim() ? { email: email.trim() } : {}), ...(confirmed ? { confirmReplace: true } : {}) });
      if (!r.ok) {
        // Sayfa açıldıktan sonra kasa kuruldu: sunucu onay ister, onaylanınca aynı adresle yeniden gönderilir
        if (!confirmed && r.error.startsWith(YENI_KURULUM_ONEKI)) {
          setKur(null);
          setOnay({ branch: b, text: r.error.slice(YENI_KURULUM_ONEKI.length).trim(), email });
          return;
        }
        toast.error(r.error);
        return;
      }
      setKur(null);
      setOnay(null);
      setSonuc(r.data);
    });
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          icon={<Building2 />}
          title="Fiziksel şubeler"
          description="Her şubenin AsilPOS kasası: kurulu mu, kurulum bekliyor mu, son gün sonu ne zaman geldi."
          meta={subeler.length ? <span className="tabular">{subeler.length} şube</span> : null}
        />
        {subeler.length ? (
          <ul className="flex flex-col gap-2 px-3 pb-3">
            {subeler.map((b) => {
              const d = durum[b.id] ?? { durum: "yok" as const };
              const p = personel[b.id] ?? "yok";
              const DurumSimgesi = DURUM_SIMGESI[d.durum];
              const PersonelSimgesi = PERSONEL_SIMGESI[p];
              // Sıradaki adım ikincil düğme, öbürleri sade: satırda tek göze çarpan eylem
              const kurSirada = d.durum !== "kurulu";
              const personelSirada = kurSirada && p === "yok";
              return (
                <li
                  key={b.id}
                  id={`sube-${b.id}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card bg-panel px-4 py-3.5 text-sm target:ring-2 target:ring-accent/50"
                >
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold break-words text-ink">{b.name}</span>
                      <code className="text-[12px] text-ink-mute">{b.id}</code>
                      {b.active ? null : <Badge tone="amber">Kapalı</Badge>}
                    </p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      <Badge tone={DURUM_TONU[d.durum]} className="max-w-full whitespace-normal">
                        <DurumSimgesi className="size-3.5 shrink-0" aria-hidden="true" />
                        {kasaDurumMetni(d)}
                      </Badge>
                      <Badge tone={PERSONEL_TONU[p]}>
                        <PersonelSimgesi className="size-3.5" aria-hidden="true" />
                        {ILK_PERSONEL_ETIKET[p]}
                      </Badge>
                      {b.active && uzaktan[b.id]?.durum === "bekliyor" ? (
                        <Badge tone="amber" className="max-w-full whitespace-normal">
                          <KeyRound className="size-3.5 shrink-0" aria-hidden="true" />
                          {UZAKTAN_BEKLENIYOR}
                        </Badge>
                      ) : null}
                    </p>
                    <p className="mt-1.5 text-[13px] text-ink-mute">
                      Kasa programı: {BRANCH_POS_SOURCE_LABEL[b.posSource]}
                      {d.durum === "kurulu" && d.bekleyen ? <> · Yeni kurulum bağlantısı bekliyor, son geçerlilik {gunMetni(d.bekleyen)}</> : null}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 max-sm:grid max-sm:w-full max-sm:grid-cols-2 max-sm:[&>*]:h-auto max-sm:[&>*]:min-w-0 max-sm:[&>*]:px-2 max-sm:[&>*]:py-1.5 max-sm:[&>*]:text-center max-sm:[&>*]:whitespace-normal">
                    {b.active ? (
                      <>
                        <Button size="sm" variant={kurSirada ? "secondary" : "ghost"} onClick={() => kurBasla(b)} disabled={bekliyor}>
                          <MonitorDown className="size-4" aria-hidden="true" /> Bilgisayara kur
                        </Button>
                        <Button size="sm" variant={personelSirada ? "secondary" : "ghost"} onClick={() => setEkip(b)} disabled={bekliyor}>
                          <UsersRound className="size-4" aria-hidden="true" /> İlk personeli ayarla
                        </Button>
                        {d.durum === "kurulu" ? (
                          <Button size="sm" variant="ghost" onClick={() => setBirak(b)} disabled={bekliyor}>
                            <Unlink className="size-4" aria-hidden="true" /> Kasayı serbest bırak
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                    {/* Kapatma / yeniden açma, silme, tür, kasa programı, geçiş günü ve kasa anahtarı (kapalı şubede de) */}
                    <ButtonLink href={konsolSubeYolu(b.id)} size="sm" variant="secondary" className="max-sm:col-span-2" aria-label={`${b.name}: şube işlemleri`}>
                      <Settings2 className="size-4" aria-hidden="true" /> Şube işlemleri
                    </ButtonLink>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState title="Henüz fiziksel şube yok" description="İlk şubeyi Yeni şube düğmesiyle açın." />
        )}
      </Card>

      {kanallar}

      <YeniSube createAction={createAction} rows={rows} onKurulum={setSonuc} />

      {kur ? (
        <KurDialog
          key={kur.branch.id}
          branch={kur.branch}
          email={emails[kur.branch.id] ?? ""}
          bekliyor={bekliyor}
          onClose={() => setKur(null)}
          onSend={(email) => gonder(kur.branch, email, kur.confirmed)}
        />
      ) : null}

      <ConfirmDialog
        open={!!onay}
        onClose={() => setOnay(null)}
        onConfirm={() => {
          if (!onay) return;
          // Sunucunun sorduğu onay: adres zaten yazıldı, doğrudan gönderilir; ekranın sorduğu onay: adres penceresi açılır
          if (onay.email !== undefined) gonder(onay.branch, onay.email, true);
          else {
            setKur({ branch: onay.branch, confirmed: true });
            setOnay(null);
          }
        }}
        pending={bekliyor}
        title={`${onay?.branch.name ?? "Şube"}: yeni kurulum`}
        description={onay?.text ?? ""}
        confirmLabel="Yine de kur"
        tone="primary"
      />

      {sonuc ? <KurulumSonucDialog sonuc={sonuc} girisHesabi={girisHesabi} onClose={() => setSonuc(null)} /> : null}

      {ekip ? <PersonelDialog key={ekip.id} branch={ekip} durum={personel[ekip.id] ?? "yok"} staffAction={staffAction} onClose={() => setEkip(null)} /> : null}

      {birak ? (
        <SerbestDialog key={birak.id} branch={birak} bilgi={serbest[birak.id] ?? { canli: false, anahtarOrtamda: false }} releaseAction={releaseAction} onClose={() => setBirak(null)} />
      ) : null}
    </div>
  );
}

/**
 * İlk personelin üç satırı: Patron, Müdür, Barista (kasada Kasiyer / Barista); her biri ad ve PIN (4-6 rakam, üçü
 * farklı, kasanın örnek PIN'leri olamaz). Boş satır gönderilmez
 */
function PersonelAlanlari({ rows, onChange, idPrefix, error }: { rows: PersonelSatiri[]; onChange: (rows: PersonelSatiri[]) => void; idPrefix: string; error: string | null }) {
  const set = (rol: IlkPersonelRolu, patch: Partial<PersonelSatiri>) => onChange(rows.map((r) => (r.rol === rol ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-3">
      {ILK_PERSONEL_ROLLERI.map(({ rol, etiket }) => {
        const r: PersonelSatiri = rows.find((x) => x.rol === rol) ?? { rol, ad: "", pin: "" };
        return (
          <div key={rol} className="grid gap-3 sm:grid-cols-[6rem_1fr_9rem_9rem] sm:items-end">
            <p className="text-sm font-medium text-ink sm:pb-2">{etiket}</p>
            <Field label={`${etiket}: ad`} htmlFor={`${idPrefix}-${rol}-ad`}>
              <Input id={`${idPrefix}-${rol}-ad`} value={r.ad} maxLength={40} autoComplete="off" onChange={(e) => set(rol, { ad: e.target.value })} />
            </Field>
            <Field label={`${etiket}: PIN`} htmlFor={`${idPrefix}-${rol}-pin`}>
              <PasswordInput
                id={`${idPrefix}-${rol}-pin`}
                autoComplete="new-password"
                inputMode="numeric"
                maxLength={6}
                value={r.pin}
                onChange={(e) => set(rol, { pin: e.target.value.replace(/\D/g, "") })}
              />
            </Field>
            <PersonelDili id={`${idPrefix}-${rol}-dil`} kisi={etiket} deger={r.dil} onDegis={(dil) => set(rol, { dil })} />
          </div>
        );
      })}
      {error ? <p className="text-[13px] text-bad">{error}</p> : null}
    </div>
  );
}

/** "İlk personeli ayarla": yeni değerler eskisinin yerine geçer; hepsi boş kaydedilirse kayıt silinir */
function PersonelDialog({ branch, durum, staffAction, onClose }: { branch: BranchRow; durum: IlkPersonelDurumu; staffAction: StaffAction; onClose: () => void }) {
  const [rows, setRows] = useState<PersonelSatiri[]>(BOS_PERSONEL);
  const [denendi, setDenendi] = useState(false);
  const [bekliyor, basla] = useActionTransition();
  const dolu = doluSatirlar(rows);
  const hata = dolu.length ? ilkPersonelHatasi(dolu) : null;
  const sil = !dolu.length && durum !== "yok";

  function kaydet() {
    setDenendi(true);
    if (hata || (!dolu.length && !sil)) return;
    basla(async () => {
      const r = await staffAction({ id: branch.id, personel: dolu });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.data.saved ? `${branch.name}: ilk personel ayarlandı` : `${branch.name}: ilk personel silindi`);
      onClose();
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`${branch.name}: ilk personel`}
      description="Kasa bu şubeye bağlanınca patron, müdür ve baristanın hesapları bu ad ve PIN'lerle açılır. PIN'ler panelde şifreli durur, kasaya şifreli gider; kasa aldığını onaylayınca panelden silinir."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={bekliyor}>
            Vazgeç
          </Button>
          <Button onClick={kaydet} disabled={bekliyor || (!dolu.length && !sil)} variant={sil ? "danger" : "primary"}>
            {bekliyor ? "Kaydediliyor…" : sil ? "Kaydı sil" : "Kaydet"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        {durum !== "yok" ? <Notice tone="neutral" size="sm" title={`${ILK_PERSONEL_ETIKET[durum]}. Yeni değerler eskisinin yerine geçer; hepsini boş bırakıp kaydederseniz kayıt silinir.`} /> : null}
        <PersonelAlanlari rows={rows} onChange={setRows} idPrefix="ip" error={denendi ? hata : null} />
      </div>
    </Dialog>
  );
}

/**
 * "Kasayı serbest bırak": şubenin adı yazılır ve parolayla onaylanır. Son günlerde gün sonu gelen (canlı) şubede uyarı
 * belirgin; anahtar ortam değişkenindeyse (eski kurulum) bunu söyler
 */
function SerbestDialog({ branch, bilgi, releaseAction, onClose }: { branch: BranchRow; bilgi: SerbestBilgisi; releaseAction: ReleaseAction; onClose: () => void }) {
  const [ad, setAd] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();
  const adTutar = ad.trim().toLocaleLowerCase("tr-TR") === branch.name.trim().toLocaleLowerCase("tr-TR");

  function birak(e: FormEvent) {
    e.preventDefault();
    if (!adTutar || !password) return;
    setError(null);
    basla(async () => {
      const r = await releaseAction({ id: branch.id, ad }, { password });
      if (!r.ok) {
        if (isStepUpError(r.error)) return void setError(r.error);
        return void toast.error(r.error);
      }
      toast.success(`${branch.name}: kasa serbest bırakıldı`, { description: "Yeni bilgisayar şubeyi kasa açılışında seçebilir." });
      onClose();
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${branch.name}: kasayı serbest bırak`}
      description={SERBEST_ONAY}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={bekliyor}>
            Vazgeç
          </Button>
          <Button type="submit" form="serbest-birak" variant="danger" disabled={bekliyor || !adTutar || !password}>
            {bekliyor ? "Bekleyin…" : "Kasayı serbest bırak"}
          </Button>
        </>
      }
    >
      <form id="serbest-birak" onSubmit={birak} className="space-y-4 pb-2">
        {bilgi.canli ? (
          <Notice
            tone="bad"
            size="sm"
            title={canliBaslik(branch.name)}
            text="Serbest bırakınca bugünkü kasa gün sonunu Asil yönetim paneline gönderemez. Yalnız kasa bilgisayarı değişiyorsa ya da kasa kayıpsa devam edin."
          />
        ) : null}
        {bilgi.anahtarOrtamda ? (
          <Notice
            tone="warn"
            size="sm"
            title="Bu şubenin anahtarı sunucunun ortam değişkeninde (eski kurulum)"
            text="Yeni anahtar panelde saklanır ve ortamdakinin önüne geçer; ortamdaki anahtar bu şube için bir daha kullanılmaz."
          />
        ) : null}
        <p className="text-sm text-ink-soft">Şubenin kasa anahtarı yenilenir, bekleyen kurulum bağlantıları iptal olur. Geri alınamaz: kasanın yeniden bağlanması yeni kurulum ister.</p>
        <Field label={`Onay için şubenin adını yazın: ${branch.name}`} htmlFor="serbest-ad">
          <Input id="serbest-ad" value={ad} autoComplete="off" onChange={(e) => setAd(e.target.value)} />
        </Field>
        <Field label="Parolanız" htmlFor="serbest-pw" error={error}>
          <PasswordInput id="serbest-pw" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={error ? true : undefined} className="h-11 pointer-coarse:h-11" />
        </Field>
      </form>
    </Dialog>
  );
}

/**
 * Hızlı ekle: tek ekranda kısa form (bugünkü alanlar; online kanal da buradan). Türkiye'de kafe şubesi açar; başka tip,
 * ülke, özellik ve sahiplik sihirbazda (Yeni şube, /yonetim/yeni-sube). E-posta yazılırsa (fiziksel) kurulum bağlantısı da
 * gider. Listenin altında kapalı durur ("Formu aç"); adres #hizli-ekle ile gelinirse (Genel durum › Sihirbazlar) açılır.
 * Kapatınca yazılanlar kaybolmaz
 */
function YeniSube({ createAction, rows, onKurulum }: { createAction: CreateAction; rows: BranchRow[]; onKurulum: (k: KurulumSonucu) => void }) {
  const [acik, setAcik] = useState(false);
  const kart = useRef<HTMLElement>(null);
  useEffect(() => {
    const bak = () => {
      if (window.location.hash !== `#${HIZLI_EKLE}`) return;
      setAcik(true);
      requestAnimationFrame(() => kart.current?.scrollIntoView({ block: "start" }));
    };
    bak();
    // İstemci geçişinde adres çizimden hemen sonra değişebilir: bir tur sonra yeniden bakılır
    const t0 = window.setTimeout(bak, 0);
    window.addEventListener("hashchange", bak);
    return () => {
      window.clearTimeout(t0);
      window.removeEventListener("hashchange", bak);
    };
  }, []);
  const [t, setT] = useState<Taslak>(BOS);
  const [ekip, setEkip] = useState<PersonelSatiri[]>(BOS_PERSONEL);
  const [denendi, setDenendi] = useState(false);
  const [bekliyor, basla] = useActionTransition();
  const fiziksel = t.kind === "fiziksel";
  const adHata = t.name.trim() ? null : "Şube adı gerekli";
  const idHata = branchIdError(t.id);
  const kaynakHata = branchSourceError(t.kind, t.posSource);
  const oranHata = fiziksel ? posRateError(oranOf(t.posRate)) : null;
  const epostaHata = fiziksel && t.email.trim() && !epostaGecerli(t.email) ? "E-posta adresi geçersiz" : null;
  // İlk personel isteğe bağlı: boşsa kasa bugünkü gibi kendi PIN akışını kullanır
  const personel = fiziksel ? doluSatirlar(ekip) : [];
  const personelHata = personel.length ? ilkPersonelHatasi(personel) : null;
  const hata = adHata ?? idHata ?? kaynakHata ?? oranHata ?? epostaHata ?? personelHata;
  // Alan hatası ilk denemeden sonra (boş formda kırmızı yazı yok); kimlik hatası yazılmaya başlayınca
  const goster = (h: string | null, dolu = false) => (denendi || dolu ? h : null);

  function turDegis(kind: BranchKind) {
    setT((o) => ({ ...o, kind, posSource: kind === "online" ? "yok" : o.posSource === "yok" ? "asilpos" : o.posSource }));
  }

  function ekle(e: FormEvent) {
    e.preventDefault();
    setDenendi(true);
    if (hata) return;
    basla(
      async () => {
        // Sihirbazla aynı girdi (Türkiye'de kafe şubesi iki yoldan aynı kaydı üretir; src/lib/sube-sihirbazi.ts)
        const r = await createAction(subeGirdisi({ ...t, personel: ekip }));
        if (!r.ok) return void toast.error(r.error);
        toast.success(`${t.name.trim()} eklendi`);
        setT(BOS);
        setEkip(BOS_PERSONEL);
        setDenendi(false);
        if (r.data.kurulum) onKurulum(r.data.kurulum);
      },
      { maybeSaved: true },
    );
  }

  return (
    <Card id={HIZLI_EKLE} ref={kart}>
      <CardHeader
        icon={<Zap />}
        title="Hızlı ekle"
        description="Türkiye'de kafe şubesi ya da online kanal için kısa form. Kimlik eklendikten sonra değişmez; e-posta yazılırsa kasa kurulum bağlantısı da gider."
        actions={
          <Button variant="ghost" size="sm" onClick={() => setAcik((a) => !a)} aria-expanded={acik} aria-controls="hizli-ekle-formu">
            <ChevronDown className={acik ? "size-4 rotate-180 transition-transform" : "size-4 transition-transform"} aria-hidden="true" />
            {acik ? "Formu kapat" : "Formu aç"}
          </Button>
        }
      />
      {acik ? (
        <form id="hizli-ekle-formu" onSubmit={ekle} noValidate className="space-y-4 border-t border-line px-5 pt-4 pb-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Şube adı" htmlFor="se-ad" error={goster(adHata)}>
              <Input
                id="se-ad"
                value={t.name}
                maxLength={BRANCH_NAME_MAX}
                onChange={(e) => {
                  const name = e.target.value;
                  setT((o) => ({ ...o, name, id: !o.id || o.id === suggestBranchId(o.name) ? suggestBranchId(name) : o.id }));
                }}
              />
            </Field>
            <Field label="Kimlik" htmlFor="se-id" error={goster(idHata, !!t.id)} hint="Adreste ve kayıtlarda geçer; sonradan değişmez. Küçük harf, rakam ve tire.">
              <Input id="se-id" value={t.id} maxLength={BRANCH_ID_MAX} spellCheck={false} autoCapitalize="none" onChange={(e) => setT((o) => ({ ...o, id: e.target.value }))} />
            </Field>
            <Field label="Tür" htmlFor="se-tur">
              <Select id="se-tur" value={t.kind} onChange={(e) => turDegis(e.target.value as BranchKind)}>
                {BRANCH_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {BRANCH_KIND_LABEL[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Kasa programı"
              htmlFor="se-kasa"
              error={goster(kaynakHata)}
              hint={
                fiziksel ? YON_METNI.kasaProgrami : "Online kanalın kasası yok."
              }
            >
              <Select id="se-kasa" value={t.posSource} disabled={!fiziksel} onChange={(e) => setT((o) => ({ ...o, posSource: e.target.value as BranchPosSource }))}>
                {fiziksel ? (
                  <>
                    <option value="asilpos">{BRANCH_POS_SOURCE_LABEL.asilpos}</option>
                  </>
                ) : (
                  <option value="yok">{BRANCH_POS_SOURCE_LABEL.yok}</option>
                )}
              </Select>
            </Field>
            {fiziksel ? (
              <Field label="Banka POS oranı (%)" htmlFor="se-oran" error={goster(oranHata)} hint={YON_METNI.posOrani}>
                <NumberInput id="se-oran" value={t.posRate} onChange={(e) => setT((o) => ({ ...o, posRate: e.target.value }))} />
              </Field>
            ) : null}
            <Field label="Açılış günü" htmlFor="se-acilis" hint="Boş bırakılabilir.">
              <Input id="se-acilis" type="date" value={t.openedOn} onChange={(e) => setT((o) => ({ ...o, openedOn: e.target.value }))} />
            </Field>
            {fiziksel ? (
              <Field
                label="Şubenin e-postası"
                htmlFor="se-eposta"
                error={goster(epostaHata, !!t.email.trim())}
                hint="Yazılırsa şubenin panel hesabı bu adresle açılır ve kasa kurulum bağlantısı buraya gider. Boş bırakılabilir."
                className="sm:col-span-2"
              >
                <Input id="se-eposta" type="email" inputMode="email" autoComplete="off" value={t.email} onChange={(e) => setT((o) => ({ ...o, email: e.target.value }))} />
              </Field>
            ) : null}
          </div>
          {fiziksel ? (
            <fieldset className="space-y-3 rounded-card p-4 ring-1 ring-line">
              <legend className="px-1 text-sm font-medium text-ink">İlk personel (isteğe bağlı)</legend>
              <p className="text-[13px] text-ink-soft">
                Kasa bu şubeye bağlanınca patron, müdür ve baristanın hesapları bu ad ve PIN&apos;lerle açılır. PIN&apos;ler panelde şifreli durur ve kasa aldığını onaylayınca silinir. Boş bırakılırsa kasa PIN&apos;leri kendisi sorar.
              </p>
              <PersonelAlanlari rows={ekip} onChange={setEkip} idPrefix="se" error={goster(personelHata)} />
            </fieldset>
          ) : null}
          {rows.length ? <p className="text-xs text-ink-mute">Şu anki şubeler: {rows.map((r) => r.name).join(" · ")}</p> : null}
          <Button type="submit" variant="secondary" disabled={bekliyor} className="max-sm:w-full">
            {bekliyor ? "Ekleniyor…" : fiziksel && t.email.trim() ? "Şubeyi ekle ve kurulum gönder" : "Şubeyi ekle"}
          </Button>
        </form>
      ) : null}
    </Card>
  );
}

/** "Bilgisayara kur": şubenin e-postası (kayıtlıdan dolar); bağlantı oraya gider */
function KurDialog({ branch, email: kayitli, bekliyor, onClose, onSend }: { branch: BranchRow; email: string; bekliyor: boolean; onClose: () => void; onSend: (email: string) => void }) {
  const [email, setEmail] = useState(kayitli);
  const hata = !email.trim() ? "Şubenin e-postasını yazın" : !epostaGecerli(email) ? "E-posta adresi geçersiz" : null;
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${branch.name}: bilgisayara kur`}
      description="Kurulum bağlantısı 14 gün geçerli, tek kurulumluktur; yenisi eskisini iptal eder."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={bekliyor}>
            Vazgeç
          </Button>
          <Button onClick={() => onSend(email)} disabled={bekliyor || !!hata}>
            {bekliyor ? "Gönderiliyor…" : "Bağlantıyı gönder"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Şubenin e-postası" htmlFor="kur-eposta" error={email.trim() ? hata : null} hint="Kurulum bağlantısı buraya gider; şubenin panel hesabı yoksa bu adresle açılır.">
          <Input id="kur-eposta" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

/**
 * Kurulumun sonucu: şube adı ve kimliği, şubenin e-postası, kasada girişte kullanılacak hesap, indirme bağlantısı ve son
 * geçerliliği, dört adım, e-postanın gidip gitmediği; mağaza ve yurt dışı şubesinde beklenen Uzaktan anahtarı
 */
export function KurulumSonucDialog({ sonuc, girisHesabi, onClose }: { sonuc: KurulumSonucu; girisHesabi: string; onClose: () => void }) {
  const giris = sonuc.girisHesabi || girisHesabi;
  const satirlar: [string, string][] = [
    ["Şube", `${sonuc.branch.name} (${sonuc.branch.id})`],
    ["Şubenin e-postası", sonuc.email],
    ["Kasada giriş hesabı", `${giris} (asıl yönetici)`],
    ["Son geçerlilik", gunMetni(sonuc.expiresAt)],
  ];
  return (
    <Dialog open onClose={onClose} title={`${sonuc.branch.name}: kasa kurulumu`} footer={<Button onClick={onClose}>Tamam</Button>}>
      <div className="space-y-4 pb-2 text-sm">
        {sonuc.mailError ? (
          <Notice tone="warn" size="sm" title="E-posta gitmedi" text={`Bağlantıyı kopyalayıp şubeye kendiniz iletin. Neden: ${sonuc.mailError}`} />
        ) : (
          <Notice tone="good" size="sm" title={`Kurulum bağlantısı ${sonuc.email} adresine gönderildi`} />
        )}
        <UzaktanAnahtariNotu uzaktan={sonuc.uzaktan} ekran="kurulum" />
        <dl className="grid gap-x-4 gap-y-2 rounded-card bg-surface px-4 py-3 ring-1 ring-line sm:grid-cols-[auto_1fr]">
          {satirlar.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-[13px] text-ink-mute">{k}</dt>
              <dd className="min-w-0 wrap-anywhere text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-2">
          <code className="block rounded-card bg-sunken p-3 text-[12px] break-all text-ink">{sonuc.link}</code>
          <Button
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
        <ol className="list-decimal space-y-1.5 pl-5 text-ink-soft">
          <li>Bağlantıyı kasa bilgisayarında açın ve dosyayı indirin.</li>
          <li>İnen dosyayı çalıştırın; AsilPOS kurulur ve açılır.</li>
          <li>Kasa ilk açılışta bu şubeye kendiliğinden bağlanır ve deneme modunda başlar.</li>
          <li>Gerçek kullanıma geçerken kasa Asil yönetim paneli girişi isterse {giris} hesabıyla girin.</li>
        </ol>
        {sonuc.account === "acildi" ? <p className="text-[13px] text-ink-mute">{sonuc.mailError ? "Şubenin panel hesabı açıldı. E-posta gönderilmedi: bağlantıyı siz iletin." : "Şubenin panel hesabı açıldı; davet bağlantısı aynı e-postada."}</p> : null}
      </div>
    </Dialog>
  );
}
