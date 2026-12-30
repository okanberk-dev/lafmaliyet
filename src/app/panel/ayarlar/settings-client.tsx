"use client";

import {
  Activity,
  ArrowDown,
  ArrowUp,
  ExternalLink,
  History,
  Percent,
  Plus,
  QrCode,
  Ruler,
  Save,
  Tags,
  Trash2,
  Undo2,
  Utensils,
} from "lucide-react";
import { useDeferredValue, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { tryAction } from "@/components/ui/action-error";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { clearQuery, FilterBar, fold, matches, SearchField, useQueryState, useQueryText } from "@/components/ui/filters";
import { FloatingBar } from "@/components/ui/floating-bar";
import { Field, Input, NumberInput, Select } from "@/components/ui/form";
import { EmptyState, InfoTip } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Pagination, usePaged } from "@/components/ui/pagination";
import { Terim } from "@/components/ui/terim";
import { ToggleRow } from "@/components/ui/toggle-row";
import { basabasMetin } from "@/lib/basabas-metin";
import { BRANCH_PARAM } from "@/lib/branches";
import type { Settings } from "@/lib/calc/types";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { islemTuruAdi, type LogEntry } from "@/lib/islem-gecmisi";
import { isMonthSettingKey, sgkOffLegal, sgkOffLegalText, sgkRateMonths, unionClosedMonths } from "@/lib/month-settings";
import { cn } from "@/lib/utils";
import { deleteCategory, saveCategories } from "@/server/actions/products";
import { restoreSettingChanges, saveSettings } from "@/server/actions/settings";

import { alanSozu, ALL_FIELDS, isClean, MEASURE_FIELDS, parseField, PERSONNEL_FIELDS, problemOf, RATE_FIELDS, shown, textsOf, toText, yazimlariCevir, type FieldDef, type NumericKey } from "./fields";
import { defaultEffective, EffectivePicker, type Effective, type EffectiveMonths } from "./effective-picker";
import { ayarEtkisiMetin, ayarFormuMetin, islemGecmisiKartiMetin, urunKategorisiMetin } from "./form-metin";
import { changed, impactModel, settingsImpact, type Change, type ImpactData, type SettingsImpact } from "./impact";
import { groupByDay, kindOf, LOG_KINDS, LogDays, OTHER_KIND } from "./activity-days";
import { OlderActivity } from "./older-activity";
import { ayarBolumuMetin } from "./sayfa-metin";
import { revealSettingsField, SectionCard } from "./section-card";
import { categoriesSummary, logSummary, mealCardSummary, measuresSummary, ratesSummary } from "./summaries";

/** Alanın bulunduğu bölüm (telefonda kapalı bölümdeki hatalı alana gitmek için) */
const sectionOf = (key: NumericKey) => (RATE_FIELDS.some((f) => f.key === key) ? "oranlar" : PERSONNEL_FIELDS.some((f) => f.key === key) ? "personel" : "olculer");

// ---------------------------------------------------------------- Hesap ayarları

/** Bu formun kaydettiği ayarlar (stok değerleme başlangıcı ve AsilPOS'a geçiş günü kendi kartlarında: stock-valuation.tsx, asilpos-card.tsx) */
type FormKey = Exclude<keyof Settings, "stokFifoBaslangic" | "asilposGecisGunu">;
type Out = Partial<Record<FormKey, number | boolean | null>>;
type SettingsInput = Parameters<typeof saveSettings>[0];

/** Adres yazısı: "https://ladmin.laffogato.net/menu" → "ladmin.laffogato.net/menu" */
const bareUrl = (u: string) => u.replace(/^https?:\/\//, "");

/**
 * Oranlar, reçete ölçüleri, su maliyeti ve QR menü tek bir kayıtla saklanır (saveSettings).
 * Değişiklik olunca altta yüzen çubuk açılır: kaydetmeden önce etkisi (durumu değişen ürünler, maliyet oranı,
 * brüt kâr, başabaş) orada görünür. Yalnızca değişen alanlar gönderilir; kayıttan sonra bildirimdeki "Geri al"
 * önceki değerleri olduğu gibi geri yazar. Bir alandayken Enter da kaydeder. `menuUrls`: bu panelin QR menüsü ve
 * müşterinin tam menüsü (laffogato.net/menu: alerjenler, fiyat listesinin tarihi); panelin menüsü yayında değilken
 * laffogato.net'inkine yönlenir.
 */
export function SettingsForm({
  settings,
  data,
  menuUrls,
  effectiveMonths,
  monthValues,
  payroll,
}: {
  settings: Settings;
  data: ImpactData;
  menuUrls: { panel: string; site: string };
  /** Ay bazlı ayarların "hangi aydan" seçicisinin ayları (docs/AYARLAR.md) */
  effectiveMonths: EffectiveMonths;
  /**
   * Ay bazlı anahtarların seçilebilir aylardaki kayıtlı değeri: form seçilen ayın değerini gösterir ve yeni değeri onunla
   * karşılaştırır (bu ayın değeriyle değil; ör. Aralık %19,75 iken Kasım'a %19,75 yazılabilsin)
   */
  monthValues: Record<string, Partial<Record<string, number>>>;
  /**
   * Bordro kuralları: "henüz girilmedi" uyarıları (src/lib/bordro/rules.ts pendingRulesNotice), yılın yasal işveren
   * SGK oranı (Maaşlar'daki oranla farkın açıklaması) ve hesabı oturmuş aylar (Maaşlar'ın "kapalı aylar" listesi;
   * SGK uyarısı bunu dönem kapanışıyla birleştirir). `legalMonths`: seçilebilir aylardan hesap kuralı sürümü 3'te
   * olanlar (o aylarda oran kullanılmaz, Maaşlar'da salt okunur; uyarı onları saymaz), `nowLegal`: bu ay sürüm 3'te mi
   */
  payroll: {
    notices: string[];
    year: number;
    legalEmployer: number;
    fullEmployer: number;
    settledMonths: string[];
    legalMonths: Record<string, boolean>;
    nowLegal: boolean;
  };
}) {
  const dil = useDil();
  const m = useMetin(ayarFormuMetin);
  const bolum = useMetin(ayarBolumuMetin);
  const { monthLabel, num, pct } = useBicim();
  const [eff, setEff] = useState<Effective>(() => defaultEffective(effectiveMonths));
  // Seçilen ayın kayıtlı ayarları: ay bazlı anahtarlar o ayın değeri, öbürleri bugünkü (docs/AYARLAR.md)
  const saved = useMemo<Settings>(() => ({ ...settings, ...(monthValues[eff.month] ?? {}) }), [settings, monthValues, eff.month]);
  // İşveren SGK'nın yasal orandan farklı olduğu, son kapalı aydan sonraki en eski açık ay (yalnız bu ay değil; docs/AYARLAR.md §3).
  // Hesap kuralı sürümü 3 ayları sayılmaz (Maaşlar'la aynı kural): o aylarda oran kullanılmaz, Maaşlar'da alanlar salt okunur
  const sgkOff = sgkOffLegal(
    Object.fromEntries(effectiveMonths.months.map((m) => [m, monthValues[m]?.isverenSgk])),
    sgkRateMonths(effectiveMonths.months, payroll.legalMonths),
    // Ekranın kapalı ayları: hesabı oturmuş aylar (Maaşlar'ın kapalı aylar listesi) ∪ dönem kapanışı (docs/AYARLAR.md §5)
    unionClosedMonths(payroll.settledMonths, effectiveMonths.closed),
    payroll.legalEmployer,
  );
  const [vals, setVals] = useState<Record<NumericKey, string>>(() => textsOf(saved, dil));
  const [fireEx, setFireEx] = useState(settings.fireExcludesPackaging);
  const [publicMenu, setPublicMenu] = useState(settings.publicMenu);
  const [busy, setBusy] = useState(false);
  const [details, setDetails] = useState(false);
  const [synced, setSynced] = useState(saved);
  // Dil form açıkken değişince kutular yeni dilde yazılır: el değmemiş alan kayıtlı değerle, yazılmakta olan okunan sayıyla
  const cevriliyor = useYazimDili(dil, (yazildigi) => setVals((v) => yazimlariCevir(v, synced, yazildigi, dil)));
  // Kayıt, geri alma, başka bir sekmedeki değişiklik ya da başka bir ay seçilince kayıtlı değerler değişir: el değmemiş
  // alanlar yeni değeri alır, yazılmakta olanlar korunur
  if (!cevriliyor && synced !== saved) {
    const old = synced;
    setSynced(saved);
    setVals((v) => {
      const next = { ...v };
      for (const f of ALL_FIELDS) {
        if (isClean(v[f.key], toText(Number(old[f.key]), f.kind, dil), Number(old[f.key]), f.kind, dil)) next[f.key] = toText(Number(saved[f.key]), f.kind, dil);
      }
      return next;
    });
    if (fireEx === old.fireExcludesPackaging) setFireEx(saved.fireExcludesPackaging);
    if (publicMenu === old.publicMenu) setPublicMenu(saved.publicMenu);
  }

  const base = textsOf(saved, dil);
  const changedFields = ALL_FIELDS.filter((f) => !isClean(vals[f.key], base[f.key], Number(saved[f.key]), f.kind, dil));
  const dirty = changedFields.length > 0 || fireEx !== settings.fireExcludesPackaging || publicMenu !== settings.publicMenu;
  // Ay bazlı alan değiştiyse (KDV, komisyon, kartlı oran, fire, yemek kartı, alış KDV'leri) "hangi aydan" sorulur
  const monthly = changedFields.some((f) => isMonthSettingKey(f.key));
  // Okunamayan ya da sınır dışı alan anında işaretlensin (kaydetmeyi beklemeden)
  const problem = (f: FieldDef) => problemOf(f, vals[f.key], dil);

  // Önizleme: kaydedilmemiş (geçerli) değerlerle hesaplama motoru tarayıcıda yeniden çalışır
  const draft: Settings = { ...settings, fireExcludesPackaging: fireEx };
  for (const f of changedFields) {
    const v = parseField(vals[f.key], f.kind, dil);
    if (v !== null && !problem(f)) draft[f.key] = v;
  }
  const draftKey = JSON.stringify(draft);
  const deferredKey = useDeferredValue(draftKey);
  const baseModel = useMemo(() => impactModel(data), [data]);
  const impact = useMemo(() => {
    const next = JSON.parse(deferredKey) as Settings;
    const calcKeys = (st: Settings) => JSON.stringify({ ...st, publicMenu: false });
    if (calcKeys(next) === calcKeys(data.settings)) return null;
    return settingsImpact(baseModel, impactModel(data, next));
  }, [deferredKey, baseModel, data]);
  const invalidCount = changedFields.filter((f) => problem(f)).length;

  function reset() {
    setVals(textsOf(saved, dil));
    setFireEx(settings.fireExcludesPackaging);
    setPublicMenu(settings.publicMenu);
    setDetails(false);
  }

  /** Yalnızca değişen alanlar gönderilir: dokunulmayan oranlar ekrandaki yuvarlanmış metinden yeniden yazılmaz */
  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!dirty) return void toast(m.degisiklikYok, { description: m.yeniDegerYok });
    const out: Out = {};
    for (const f of changedFields) {
      const err = problem(f);
      if (err) {
        revealSettingsField(sectionOf(f.key), `s-${f.key}`);
        return void toast.error(m.alanHatasi(alanSozu(f, dil).ad, err)); // uyari-kodsuz: form
      }
      out[f.key] = parseField(vals[f.key], f.kind, dil);
    }
    if (fireEx !== settings.fireExcludesPackaging) out.fireExcludesPackaging = fireEx;
    if (publicMenu !== settings.publicMenu) out.publicMenu = publicMenu;
    // Geri al: ay bazlı anahtarlar sunucunun döndürdüğü sürüm listesiyle (seçilen ayın eski değeri, "yalnız bu ay"ın
    // ertesi ay sürümü dahil tam önceki hâl), öbürleri kayıtlı (yuvarlanmamış) önceki değerle
    const previous: Out = {};
    for (const k of Object.keys(out) as FormKey[]) if (!isMonthSettingKey(k)) previous[k] = settings[k];
    setBusy(true);
    const res = await tryAction(() => saveSettings(out as SettingsInput, eff));
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı, yazılanlar yerinde
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    setDetails(false);
    if (!res.data.changes.length) return void toast(m.degisiklikYok, { description: m.zatenKayitli });
    toast.success(m.kaydedildi, {
      description: res.data.changes.join(" · "),
      duration: 15_000,
      action: {
        label: m.geriAl,
        onClick: async () => {
          const texts: string[] = [];
          const undo = res.data.undo;
          if (undo.length) {
            const r = await tryAction(() => restoreSettingChanges(undo));
            if (!r) return;
            if (!r.ok) return void toast.error(r.error);
            texts.push(...r.data.changes);
          }
          if (Object.keys(previous).length) {
            // İkinci adım ayrı bir kayıt: düşerse ay bazlı ayarlar geri alınmış, öbürleri alınmamış kalır; kullanıcı bilsin
            const half = undo.length ? m.yarimGeriAlma : null;
            const back = await tryAction(() => saveSettings(previous as SettingsInput));
            if (!back) return void (half && toast.error(half, { description: m.elleGetirin }));
            if (!back.ok) return void toast.error(half ?? back.error, half ? { description: back.error } : undefined);
            texts.push(...back.data.changes);
          }
          toast.success(m.geriYuklendi, { description: texts.join(" · ") || undefined });
        },
      },
    });
  }

  const field = (f: FieldDef) => {
    const err = problem(f);
    const changed = changedFields.includes(f);
    const v = parseField(vals[f.key], f.kind, dil);
    const { ad, ipucu } = alanSozu(f, dil);
    return (
      <Field
        key={f.key}
        label={`${ad}${f.kind === "pct" ? " (%)" : ""}`}
        tip={f.formula ? m.formulIpucu(f.formula) : undefined}
        hint={
          changed && v !== null ? (
            <span className="text-warn">
              {m.yeni} <strong className="font-semibold tabular">{shown(v, f, dil)}</strong> {m.kayitli(shown(Number(saved[f.key]), f, dil))}
            </span>
          ) : f.assumption ? (
            // Ölçülmemiş, tahmini değer
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <Badge tone="amber" dot title={m.varsayimIpucu}>
                {m.varsayim}
              </Badge>
              {ipucu}
            </span>
          ) : (
            ipucu
          )
        }
        error={err ?? undefined}
        htmlFor={`s-${f.key}`}
      >
        <div className="relative">
          <NumberInput
            id={`s-${f.key}`}
            // Gün sayısı tam sayı: telefonda ondalık ayırıcısız rakam tuş takımı
            inputMode={f.kind === "int" ? "numeric" : "decimal"}
            value={vals[f.key]}
            onChange={(e) => setVals((x) => ({ ...x, [f.key]: e.target.value }))}
            onKeyDown={(e) => {
              // Esc alanı kayıtlı değere döndürür
              if (e.key === "Escape" && changed) {
                e.preventDefault();
                setVals((x) => ({ ...x, [f.key]: base[f.key] }));
              }
            }}
            aria-invalid={err ? true : undefined}
            data-warn={(changed && !err) || undefined}
            className={cn("cell-input", f.kind === "pct" && "pr-7")}
          />
          {f.kind === "pct" ? (
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-mute" aria-hidden="true">
              %
            </span>
          ) : null}
        </div>
      </Field>
    );
  };

  const summary = impact ? impactSummary(impact, dil) : null;
  const dirtyIn = (fields: FieldDef[]) => fields.some((f) => changedFields.includes(f));

  return (
    <form id="settings-form" onSubmit={save} data-dirty={dirty || undefined} className="space-y-4 lg:space-y-6">
      {payroll.notices.map((n) => (
        <Notice key={n} tone="warn" size="sm" title={m.bordroEksik}>
          {n} {m.bordroEksikMetni}
        </Notice>
      ))}
      {/* Ay bazlı değerlerin ayı: alanlar seçilen ayın kayıtlı değerini gösterir, kayıt seçime göre geçer (docs/AYARLAR.md) */}
      <div className="space-y-1.5 rounded-card bg-panel px-5 py-4">
        <p className="text-sm font-medium">{m.ayBasligi}</p>
        <EffectivePicker value={eff} onChange={setEff} months={effectiveMonths} idPrefix="ayar-ay" />
        {eff.month !== effectiveMonths.current ? (
          <p className="text-xs text-ink-mute">{m.baskaAy(monthLabel(eff.month))}</p>
        ) : null}
      </div>
      <SectionCard
        id="oranlar"
        icon={<Percent />}
        title={bolum.oranlar}
        description={m.oranlar}
        summary={ratesSummary(settings, dil)}
        dirty={dirtyIn(RATE_FIELDS) || fireEx !== settings.fireExcludesPackaging}
      >
        <CardContent className="space-y-4">
          <div className="grid gap-4 @lg:grid-cols-2 @3xl:grid-cols-3">{RATE_FIELDS.map(field)}</div>
          <ToggleRow
            title={m.fire.baslik}
            tip={m.fire.ipucu}
            description={fireEx ? m.fire.acik : m.fire.kapali}
            label={m.fire.etiket}
            onText={m.fire.acikDurum}
            offText={m.fire.kapaliDurum}
            checked={fireEx}
            onChange={setFireEx}
          />
        </CardContent>
      </SectionCard>

      <SectionCard
        id="olculer"
        icon={<Ruler />}
        title={bolum.olculer}
        description={m.olculer}
        summary={measuresSummary(settings, dil)}
        dirty={dirtyIn(MEASURE_FIELDS)}
      >
        <CardContent className="grid gap-4 @lg:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4">{MEASURE_FIELDS.map(field)}</CardContent>
      </SectionCard>

      <SectionCard
        id="personel"
        icon={<Utensils />}
        title={bolum.personel}
        description={m.personel}
        summary={mealCardSummary(settings, dil)}
        dirty={dirtyIn(PERSONNEL_FIELDS)}
      >
        <CardContent className="space-y-3">
          <div className="grid gap-4 @lg:grid-cols-2 @3xl:grid-cols-3">{PERSONNEL_FIELDS.map(field)}</div>
          {/* Sahibin kararı (30 Kasım 2026): teşvik yok, işveren SGK yasal oran; Maaşlar › SGK oranları'ndan açık en eski aydan girilir */}
          <p className="text-xs leading-5 text-ink-mute">
            {m.sgk.yeri}{" "}
            {payroll.nowLegal ? m.sgk.surum3 : m.sgk.kendiOrani(Object.values(payroll.legalMonths).some(Boolean) ? m.sgk.surum3Eki : "", pct(settings.isverenSgk, 2))}{" "}
            {m.sgk.yasal(payroll.year, pct(payroll.legalEmployer, 2), pct(payroll.fullEmployer, 2))}
            {sgkOff ? ` ${sgkOffLegalText(sgkOff, payroll.legalEmployer, dil)}` : ""}
          </p>
        </CardContent>
      </SectionCard>

      <SectionCard
        id="qr-menu"
        icon={<QrCode />}
        title={bolum["qr-menu"]}
        description={bareUrl(menuUrls.panel)}
        summary={settings.publicMenu ? m.qr.ozetYayinda(bareUrl(menuUrls.panel)) : m.qr.ozetKapali(bareUrl(menuUrls.site))}
        dirty={publicMenu !== settings.publicMenu}
        meta={
          <Badge dot tone={settings.publicMenu ? "green" : "gray"}>
            {settings.publicMenu ? m.qr.yayinda : m.qr.yayindaDegil}
          </Badge>
        }
        actionsClassName="max-sm:w-full"
        actions={
          <ButtonLink href="/menu?onizleme=1" variant="secondary" target="_blank" prefetch={false} className="max-sm:w-full">
            <ExternalLink size={16} /> {m.qr.onizle}
          </ButtonLink>
        }
      >
        <CardContent className="space-y-4">
          <p className="text-[13px] leading-5 text-ink-mute">{m.qr.aciklama}</p>
          <p className="text-[13px] leading-5 text-ink-mute">
            {m.qr.tamMenu}{" "}
            <a href={menuUrls.site} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink">
              {bareUrl(menuUrls.site)}
            </a>
            {m.qr.tamMenuSonu}
          </p>
          <ToggleRow
            title={m.qr.yayinla}
            description={publicMenu ? m.qr.acilir : m.qr.kapanir}
            label={m.qr.yayinla}
            onText={m.qr.yayinda}
            offText={m.qr.yayindaDegil}
            checked={publicMenu}
            onChange={setPublicMenu}
          />
        </CardContent>
      </SectionCard>

      <FloatingBar open={dirty} className="max-w-3xl gap-y-2">
        {impact && details ? <ImpactDetails impact={impact} invalidCount={invalidCount} /> : null}
        {monthly ? <EffectivePicker className="w-full" value={eff} onChange={setEff} months={effectiveMonths} idPrefix="ayar-gecerlilik" /> : null}
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-[13px] text-ink-mute" aria-live="polite">
          <span className="size-2 shrink-0 rounded-full bg-warn" aria-hidden="true" />
          <span className="min-w-0">
            <span className="font-medium text-ink-soft">{m.cubuk.kaydedilmedi}</span>
            {invalidCount ? (
              <span className="text-bad max-sm:block">
                <span className="max-sm:hidden"> · </span>
                {m.cubuk.hataliAlan(num(invalidCount))}
              </span>
            ) : null}
            {summary ? (
              <span className="max-sm:block">
                <span className="max-sm:hidden"> · </span>
                {summary}
              </span>
            ) : null}
          </span>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          {impact ? (
            <Button variant="secondary" onClick={() => setDetails((d) => !d)} aria-expanded={details}>
              <Activity size={16} /> {details ? m.cubuk.etkiyiGizle : m.cubuk.etkisi}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={reset} disabled={busy}>
            <Undo2 size={16} /> {m.cubuk.vazgec}
          </Button>
          <Button type="submit" form="settings-form" disabled={busy}>
            <Save size={16} /> {busy ? m.cubuk.kaydediliyor : m.cubuk.kaydet}
          </Button>
        </div>
      </FloatingBar>
    </form>
  );
}

/** Çubuktaki tek satırlık özet: "3 ürünün durumu değişir · ort. maliyet %27,4 → %28,1" */
function impactSummary(i: SettingsImpact, dil: Dil): string {
  const m = ayarEtkisiMetin(dil);
  const { num, pct, tl } = bicim(dil);
  if (!i.any) return m.etkiYok;
  const parts: string[] = [];
  if (i.statusChanges.length) parts.push(m.durumDegisir(num(i.statusChanges.length)));
  else if (i.costChanged) parts.push(m.maliyetDegisir(num(i.costChanged)));
  if (changed(i.avgCostRatio)) parts.push(m.ortMaliyet(pct(i.avgCostRatio.before), pct(i.avgCostRatio.after)));
  else if (changed(i.breakEvenDaily, 0.5)) parts.push(m.basabas(tl(i.breakEvenDaily.before), tl(i.breakEvenDaily.after)));
  else if (!parts.length && i.suggestedChanged) parts.push(m.onerilenDegisir(num(i.suggestedChanged)));
  return parts.join(" · ") || m.hesaplarDegisir;
}

function Delta({ c, format, goodWhenUp }: { c: Change; format: (v: number) => string; goodWhenUp?: boolean }) {
  const m = useMetin(ayarEtkisiMetin);
  const up = c.after > c.before;
  // Ekranda aynı görünen fark (kuruş altı) "değişmez" sayılır
  if (format(c.before) === format(c.after))
    return (
      <span className="tabular whitespace-nowrap text-ink-mute">
        {format(c.before)} <span className="text-ink-quiet">{m.degismez}</span>
      </span>
    );
  const tone = up === Boolean(goodWhenUp) ? "text-good" : "text-bad";
  return (
    <span className="tabular whitespace-nowrap">
      <span className="text-ink-mute">{format(c.before)}</span>
      <span className="px-1 text-ink-quiet" aria-hidden="true">
        →
      </span>
      <span className="sr-only"> {m.yeniDeger} </span>
      <span className={cn("font-semibold", tone)}>{format(c.after)}</span>
    </span>
  );
}

const STATUS_CHIPS = 6;

/** Kaydetmeden önceki etki: ürün durumları, maliyet oranı, son ay brüt kâr, başabaş, sabit gider, su */
function ImpactDetails({ impact: i, invalidCount }: { impact: SettingsImpact; invalidCount: number }) {
  const dil = useDil();
  const m = useMetin(ayarEtkisiMetin);
  const basabas = useMetin(basabasMetin);
  const { monthLabel, num, pct, tl } = useBicim();
  const rows: { label: string; tip?: string; value: ReactNode }[] = [
    {
      label: m.durumuDegisen,
      value: (
        <span className="tabular">
          <strong className="font-semibold text-ink">{num(i.statusChanges.length)}</strong> / {num(i.products)}
        </span>
      ),
    },
    { label: m.maliyetiDegisen, value: num(i.costChanged) },
    { label: m.onerilenFiyatiDegisen, value: num(i.suggestedChanged) },
    {
      label: m.ortalamaOran,
      tip: m.ortalamaOranIpucu,
      value: <Delta c={i.avgCostRatio} format={(v) => pct(v)} />,
    },
  ];
  if (i.grossProfit && i.month)
    rows.push({
      label: m.brutKar(monthLabel(i.month)),
      tip: m.brutKarIpucu,
      value: <Delta c={i.grossProfit} format={(v) => tl(v)} goodWhenUp />,
    });
  if (i.breakEvenDaily)
    rows.push({
      label: basabas.olaganBirAydaGunluk,
      tip: m.basabasIpucu(basabas.buStandartBirAyin),
      value: <Delta c={i.breakEvenDaily} format={(v) => tl(v)} />,
    });
  if (changed(i.fixedStandard, 0.5))
    rows.push({ label: m.sabitGider, tip: m.sabitGiderIpucu, value: <Delta c={i.fixedStandard} format={(v) => tl(v)} /> });

  return (
    <div className="max-h-[45dvh] w-full min-w-0 basis-full overflow-x-hidden overflow-y-auto overscroll-contain border-b border-line pr-2 pb-3 scroll-thin" role="region" aria-label={m.bolge}>
      <p className="text-sm font-semibold text-ink">{m.baslik}</p>
      <p className="text-xs text-ink-mute">
        {m.yansir}
        {invalidCount ? ` ${m.hataliKatilmadi(num(invalidCount))}` : ""}
      </p>
      <dl className="mt-2 grid gap-x-6 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.label} className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line/70 py-1.5 text-[13px]">
            <dt className="flex min-w-0 items-center gap-1.5 text-ink-mute">
              {r.label}
              {r.tip ? <InfoTip text={r.tip} /> : null}
            </dt>
            <dd className="shrink-0 text-right text-ink">{r.value}</dd>
          </div>
        ))}
      </dl>
      {i.statusChanges.length ? (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={m.durumuDegisenler}>
          {i.statusChanges.slice(0, STATUS_CHIPS).map((c) => (
            <li key={c.id} className="inline-flex items-center gap-1.5 rounded-full bg-panel py-1 pr-1.5 pl-2.5 text-xs text-ink-soft" title={m.maliyetOrani(pct(c.costRatioBefore), pct(c.costRatioAfter))}>
              <span className="font-medium text-ink">{c.label}</span>
              <StatusBadge status={c.before} dil={dil} />
              <span aria-hidden="true">→</span>
              <span className="sr-only">{m.yeniDurum}</span>
              <StatusBadge status={c.after} dil={dil} />
            </li>
          ))}
          {i.statusChanges.length > STATUS_CHIPS ? (
            <li className="inline-flex items-center px-1 text-xs text-ink-mute">{m.urunDaha(num(i.statusChanges.length - STATUS_CHIPS))}</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Kategoriler

type Category = { id: number; name: string; count: number };
type CategoryRow = Category & { key: number };

/**
 * Sunucudan yeni liste gelince (kaydet, sil) yerel düzenlemeleri koruyarak eşitler: yeni kaydedilen satırlar
 * gerçek kimliğini alır (bir daha kaydedince ikinci kez eklenmez), silinenler düşer, ürün sayıları güncellenir.
 */
function mergeCategories(rows: CategoryRow[], cats: Category[]): CategoryRow[] {
  const byId = new Map(cats.map((c) => [c.id, c]));
  const taken = new Set(rows.filter((r) => r.id && byId.has(r.id)).map((r) => r.id));
  const out: CategoryRow[] = [];
  for (const r of rows) {
    if (r.id) {
      const c = byId.get(r.id);
      if (c) out.push({ ...r, count: c.count });
      continue;
    }
    const match = cats.find((c) => !taken.has(c.id) && c.name === r.name.trim());
    if (match) {
      taken.add(match.id);
      out.push({ ...r, id: match.id, count: match.count });
    } else out.push(r);
  }
  for (const c of cats) if (!taken.has(c.id)) out.push({ ...c, key: c.id });
  return out;
}

export function CategoriesEditor({ categories }: { categories: Category[] }) {
  const dil = useDil();
  const m = useMetin(urunKategorisiMetin);
  const bolum = useMetin(ayarBolumuMetin);
  const [rows, setRows] = useState<CategoryRow[]>(() => categories.map((c) => ({ ...c, key: c.id })));
  const [synced, setSynced] = useState(categories);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<CategoryRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  if (synced !== categories) {
    setSynced(categories);
    setRows((r) => mergeCategories(r, categories));
  }

  const dirty = rows.length !== categories.length || rows.some((r, i) => r.id !== categories[i].id || r.name !== categories[i].name);
  const savedName = new Map(categories.map((c) => [c.id, c.name]));

  const move = (i: number, d: -1 | 1) =>
    setRows((r) => {
      const j = i + d;
      if (j < 0 || j >= r.length) return r;
      const c = [...r];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });

  const focusRow = (key: number) => requestAnimationFrame(() => document.getElementById(`cat-${key}`)?.focus());

  /** Yeni satır boş adla sona eklenir ve odaklanır; yazıp Enter'a basmak kaydeder */
  function add() {
    const key = -Date.now();
    setRows((r) => [...r, { id: 0, key, name: "", count: 0 }]);
    focusRow(key);
  }

  async function save() {
    const empty = rows.find((r) => !r.name.trim());
    if (empty) {
      focusRow(empty.key);
      return void toast.error(m.bosAd, { description: m.bosAdNe }); // uyari-kodsuz: form
    }
    // Ad veritabanında tekil; "Tatlılar" / "tatlilar" gibi ikinci yazımı kayıttan önce yakala
    const seen = new Set<string>();
    let dup: CategoryRow | undefined;
    for (const r of rows) {
      const k = fold(r.name.trim());
      if (seen.has(k)) {
        dup = r;
        break;
      }
      seen.add(k);
    }
    if (dup) {
      focusRow(dup.key);
      return void toast.error(m.ikiKez(dup.name.trim()), { description: m.ikiKezNe }); // uyari-kodsuz: form
    }
    setBusy(true);
    const res = await tryAction(() => saveCategories(rows.map((r) => ({ id: r.id || null, name: r.name }))));
    setBusy(false);
    if (!res) return;
    if (res.ok) toast.success(m.kaydedildi, { description: m.kaydedildiNe });
    else toast.error(res.error);
  }

  async function remove(r: CategoryRow) {
    if (r.id) {
      setDeleting(true);
      const res = await tryAction(() => deleteCategory(r.id));
      setDeleting(false);
      if (!res) return;
      if (!res.ok) return toast.error(res.error);
      toast.success(m.silindi(r.name));
    }
    setConfirmDel(null);
    setRows((x) => x.filter((y) => y.key !== r.key));
  }

  return (
    <SectionCard
      id="kategoriler"
      icon={<Tags />}
      title={bolum.kategoriler}
      description={m.aciklama}
      summary={categoriesSummary(categories, dil)}
      dirty={dirty}
      meta={<span className="tabular">{m.kategori(rows.length)}</span>}
      actionsClassName="max-sm:w-full max-sm:[&>*]:flex-1"
      actions={
        <>
          <Button variant="secondary" onClick={add}>
            <Plus size={16} /> {m.ekle}
          </Button>
          <Button variant={dirty ? "primary" : "secondary"} disabled={busy || !dirty} onClick={save}>
            <Save size={16} /> {busy ? m.kaydediliyor : m.kaydet}
          </Button>
        </>
      }
    >
      <CardContent>
        {rows.length ? (
          <ol className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
            {rows.map((r, i) => {
              const before = r.id ? savedName.get(r.id) : undefined;
              const changed = !r.id || before !== r.name;
              return (
                <li key={r.key} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-2 py-2 sm:flex-nowrap sm:px-3">
                  <span className="w-5 shrink-0 text-right text-xs text-ink-quiet tabular">{i + 1}</span>
                  <Input
                    id={`cat-${r.key}`}
                    aria-label={m.satirAdi(i + 1)}
                    value={r.name}
                    placeholder={m.kategoriAdi}
                    maxLength={60}
                    enterKeyHint="done"
                    data-warn={changed || undefined}
                    onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        if (dirty && !busy) void save();
                      } else if (e.key === "Escape" && before !== undefined && before !== r.name) {
                        // Esc yazılanı geri alır (kayıtlı ada döner)
                        e.preventDefault();
                        setRows((x) => x.map((y, j) => (j === i ? { ...y, name: before } : y)));
                      }
                    }}
                    className="min-w-0 flex-1 basis-[calc(100%-1.75rem)] sm:basis-0"
                  />
                  <span className="ml-7 flex-1 text-xs text-ink-mute tabular sm:ml-0 sm:w-16 sm:flex-none">{r.id ? m.urun(r.count) : m.yeni}</span>
                  <div className="flex gap-1.5">
                    <IconButton label={m.yukari(r.name || m.kategoriSozu)} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp size={15} />
                    </IconButton>
                    <IconButton label={m.asagi(r.name || m.kategoriSozu)} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown size={15} />
                    </IconButton>
                    <span title={r.count > 0 ? m.urunVar(r.count) : undefined}>
                      <IconButton
                        label={r.count > 0 ? m.silinemez : m.sil(r.name || m.yeniKategori)}
                        tone="danger"
                        disabled={r.count > 0}
                        onClick={() => (r.id ? setConfirmDel(r) : remove(r))}
                      >
                        <Trash2 size={15} />
                      </IconButton>
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <EmptyState
            icon={<Tags />}
            title={m.bos}
            description={m.bosNe}
            action={
              <Button onClick={add}>
                <Plus size={16} /> {m.kategoriEkle}
              </Button>
            }
          />
        )}
        {dirty ? (
          <Notice
            tone="warn"
            size="line"
            risk="veri"
            live="polite"
            className="mt-3"
            title={m.kaydedilmedi}
            text={m.kaydedilmediNe}
          />
        ) : null}
      </CardContent>
      <ConfirmDialog
        open={confirmDel !== null}
        onClose={() => setConfirmDel(null)}
        onConfirm={() => confirmDel && remove(confirmDel)}
        pending={deleting}
        title={confirmDel ? m.silSorusu(savedName.get(confirmDel.id) ?? confirmDel.name) : ""}
        description={m.silAciklama}
        confirmLabel={m.kategoriyiSil}
      />
    </SectionCard>
  );
}

// ---------------------------------------------------------------- İşlem geçmişi

/**
 * Son işlemler gün gün: arama (işlem, ayrıntı, kişi), türe ve kişiye göre süzgeç. Süzgeçler adreste durur
 * (?ara=latte&tur=urun), sayfa yenilenince korunur. "Daha eski kayıtlar" son 60 kaydın ötesini sunucuda arar
 * (older-activity.tsx); kartın ilk açılışı ve bu süzgeçler ona dokunmaz. Adreste aralığın iki ucu da varsa
 * (?ara=…&bas=2026-11-23&bit=2026-12-20; içgörünün bağlantısı) kart o görünümle açılır.
 */
export function ActivityLog({ entries }: { entries: LogEntry[] }) {
  const dil = useDil();
  const m = useMetin(islemGecmisiKartiMetin);
  const bolum = useMetin(ayarBolumuMetin);
  const [q, setQ] = useQueryText("ara");
  const [kindRaw, setKind] = useQueryState<string>("tur", "");
  const [personRaw, setPerson] = useQueryState<string>("kisi", "");
  const [bas] = useQueryState<string>("bas", "");
  const [bit] = useQueryState<string>("bit", "");
  const [sube] = useQueryState<string>(BRANCH_PARAM, "");
  // "Daha eski kayıtlar" açık mı; açılınca kartın araması ve türü oraya taşınır
  const [opened, setOlder] = useState<{ ara: string; tur: string } | null>(null);
  // Adresteki aralık düğmeyle açılmış görünümden önce gelir. Bağlantının şubesi benimsenip adresten düşene dek beklenir
  // (branch-picker.tsx): kayıtlar çerezdeki şubeyle okunur. `key`: başka bir bağlantıyla dönülünce yeniden yüklenir
  const older = bas && bit && !sube ? { ara: q.trim(), tur: kindRaw, bas, bit } : opened;
  const olderKey = older === opened ? "" : `${bas}|${bit}|${q.trim()}`;

  const withKind = entries.map((l) => ({ ...l, meta: kindOf(l.action), who: l.person.label }));
  const kinds = [...LOG_KINDS, OTHER_KIND]
    .map((k) => ({ ...k, count: withKind.filter((l) => l.meta.kind === k.kind).length }))
    .filter((k) => k.count > 0);
  const people = [...new Set(withKind.map((l) => l.who))].sort((a, b) => a.localeCompare(b, "tr"));
  // Adresteki geçersiz değer (silinmiş tür, artık listede olmayan kişi) süzgeci kilitlemesin
  const kind = kinds.some((k) => k.kind === kindRaw) ? kindRaw : "";
  const person = people.includes(personRaw) ? personRaw : "";

  const shown = withKind.filter(
    (l) => (!kind || l.meta.kind === kind) && (!person || l.who === person) && matches(`${l.action} ${l.detail ?? ""} ${l.who}${l.viaAssistant ? ` ${m.aramaAsistan}` : ""}${l.via?.step ? ` ${l.via.step}` : ""}`, q),
  );
  const filterActive = Boolean(q.trim()) || Boolean(kind) || Boolean(person);
  const paged = usePaged(shown, 10, `${q}|${kind}|${person}`);
  const clear = () => {
    setQ("");
    clearQuery(["ara", "tur", "kisi"]);
  };
  const openOlder = () => setOlder({ ara: q.trim(), tur: kindRaw });
  const closeOlder = () => {
    setOlder(null);
    clearQuery(["bas", "bit"]);
  };

  // Sayfadaki kayıtlar gün başlıklarıyla gruplanır
  const days = groupByDay(paged.slice);

  return (
    <SectionCard
      id="gecmis"
      icon={<History />}
      title={bolum.gecmis}
      description={
        older ? (
          <>{m.aciklamaEski}</>
        ) : (
          <>
            {m.aciklama} {/* dil-sabit: sözlük anahtarı */ <Terim ad="asistan aracılığıyla">{m.aracilikla}</Terim>} {m.aciklamaSonu}
          </>
        )
      }
      actions={
        older ? (
          <Button variant="secondary" size="sm" onClick={closeOlder}>
            <Undo2 size={15} aria-hidden="true" /> {m.sonIslemler}
          </Button>
        ) : (
          <Button variant="secondary" size="sm" onClick={openOlder}>
            <History size={15} aria-hidden="true" /> {m.dahaEski}
          </Button>
        )
      }
      summary={logSummary(entries, dil)}
    >
      {older ? (
        <OlderActivity key={olderKey} initial={older} />
      ) : entries.length ? (
        <>
          <FilterBar active={filterActive} onClear={clear} shown={shown.length} total={entries.length} unit={m.islem(entries.length)} className="px-5 pb-3">
            <SearchField value={q} onChange={setQ} placeholder={m.ara} label={m.araEtiketi} className="w-full @md:w-64" />
            {kinds.length > 1 || people.length > 1 ? (
              <div className="flex w-full min-w-0 gap-2 @md:w-auto">
                {kinds.length > 1 ? (
                  // Telefonda tür adları kişi adından uzun ("Bütün işlemler"): genişlik 3'e 2 paylaşılır, metin oka binmez
                  <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={m.tur} className="min-w-0 flex-[3_1_0%] @md:w-auto">
                    <option value="">{m.butunIslemler}</option>
                    {kinds.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {islemTuruAdi(k.kind, dil)} ({k.count})
                      </option>
                    ))}
                  </Select>
                ) : null}
                {people.length > 1 ? (
                  <Select value={person} onChange={(e) => setPerson(e.target.value)} aria-label={m.kisi} className="min-w-0 flex-[2_1_0%] @md:w-auto">
                    <option value="">{m.herkes}</option>
                    {people.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </Select>
                ) : null}
              </div>
            ) : null}
          </FilterBar>
          {shown.length ? (
            <>
              <CardContent className="space-y-3 pt-0 pb-2">
                <LogDays days={days} />
              </CardContent>
              <Pagination page={paged.page} pageCount={paged.pageCount} onChange={paged.setPage} total={paged.total} unit={m.islem(paged.total)} className="mt-auto border-t border-line" />
            </>
          ) : (
            <EmptyState
              icon={<History />}
              title={m.eslesenYok}
              description={m.eslesenYokNe}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="secondary" onClick={clear}>
                    {m.suzgeciTemizle}
                  </Button>
                  <Button variant="secondary" onClick={openOlder}>
                    <History size={16} aria-hidden="true" /> {m.dahaEskideAra}
                  </Button>
                </div>
              }
            />
          )}
        </>
      ) : (
        <EmptyState icon={<History />} title={m.bos} description={m.bosNe} />
      )}
    </SectionCard>
  );
}
