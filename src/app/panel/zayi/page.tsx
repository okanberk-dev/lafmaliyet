import { ArrowLeft, BarChart3, CalendarX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { SayfaParasi } from "@/components/panel/para-sayfasi";
import { SectionTabs, SectionTabsSkeleton } from "@/components/panel/section-tabs";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageSkeleton, Stat } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { businessDate } from "@/lib/cash-report";
import { num } from "@/lib/format";
import { ASILPOS_IKRAM_TEXT, asilposReasonText, ikramTillDays, panelWasteCounts, productIkramClosed, productIkramNote } from "@/lib/asilpos/ikram";
import { tillDayKey } from "@/lib/pos/tills";
import { monthSource } from "@/lib/asilpos/switch";
import { addDays, isCalendarDate, longDateTR, monthShortTR, monthTitleTR, shiftMonth, todayTR } from "@/lib/reminders";
import { productLabel, qtyText, WASTE_KIND_LABEL, type WasteKind } from "@/lib/waste";
import { lateWasteDays, staffDeleteMode, staffWasteMode, WASTE_REQUEST_TEXT, wasteDayLabel, wasteItemText, type WasteDeleteMode, type WasteLock } from "@/lib/waste-requests";
import type { Role } from "@/lib/constants";
import { openableHref, opsLevel } from "@/lib/roles";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { anaParaSubesi, DEFAULT_BRANCH_ID, tillBranches } from "@/lib/branches";
import { currentBranchScope, gorunurSubeler } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadModel } from "@/server/data/dataset";
import { loadDayAsilposIkram } from "@/server/data/asilpos-ikram";
import { wasteChoices, wasteEntriesBetween } from "@/server/data/waste";
import { myWasteRequests, pendingWasteSummary, wasteDayMarks } from "@/server/data/waste-requests";
import { getDb } from "@/server/db";
import { kisininKapsamParasi, kisininKapsamTipi } from "@/server/ekran-tipi";
import { wasteLock } from "@/server/waste/core";
import type { SubeTipi } from "@/lib/sube-tipi";
import { subeYeri, YABANCI_ZAYI_ISTEGI, yabanciKayitNotu, yabanciParada } from "@/lib/yabanci-rapor";
import { seciliPara } from "@/server/para";

import { WasteDayStrip } from "./day-picker";
import { WasteBoard, type AsilposDayView } from "./waste-board";

export const metadata: Metadata = { title: "Zayi & ikram" };

/**
 * Başlık ve Stok sekmeleri (Sayım, Zayi & ikram, yöneticide Tutarlılık; nav.ts SECTION_TABS). Yüklenirken (`yukleniyor`)
 * rol, şubenin tipi ve para birimi bilinmez: sekme yerine aynı boyda iskelet (SectionTabsSkeleton; tipsiz çizilen sekmeler
 * Kenya şubesinde bir an kapalı ekranları gösteriyordu), sekme satırı yer değiştirmez.
 * Rol kişinin gerçek rolü (çekirdeğin düzeyi değil): müdür zayiyi "admin" düzeyinde yazar ama Tutarlılık ona kapalı.
 */
function WasteHeader({
  role,
  branch = null,
  tip,
  para,
  yukleniyor = false,
}: {
  role: Role;
  branch?: string | null;
  tip?: SubeTipi | null;
  para?: string | null;
  yukleniyor?: boolean;
}) {
  return (
    <PageHeader
      // Birden çok kasa açıkken formun şubesi başlıkta ("Tuzla · Zayi & ikram"); "Tümü"de form şubeyi sorar
      title={branch ? `${branch} · Zayi & ikram` : "Zayi & ikram"}
      path="/panel/zayi"
      role={role}
      // İki rolde tek cümle (docs/planlar/ux-sade.md §8): yöneticinin karşılaştırma ekranı anılmaz, personel açamaz. AsilPOS gününde
      // ürün ikramının AsilPOS'ta işaretlendiğini İkram seçilince formun notu söyler (productIkramNote, asilpos.note)
      description="Atılan, bozulan (zayi) ve ödenmeden verilen (ikram) ürünleri girin."
      // Perakende şube seçiliyken (KP-10) Sayım ve Tutarlılık sekmesi yok: Zayi tek kalınca sekme çizilmez. Yabancı para
      // birimli kafede (P10b) de öyle: Sayım ve Tutarlılık Türk lirasıyla (para birimine bağlı ekran)
      tabs={yukleniyor ? <SectionTabsSkeleton /> : <SectionTabs section="stok" current="/panel/zayi" role={role} tip={tip} para={para} />}
    />
  );
}

export default function WastePage({ searchParams }: PageProps<"/panel/zayi">) {
  return (
    <Suspense
      fallback={
        <>
          <WasteHeader role="staff" yukleniyor />
          <PageSkeleton rows={8} />
        </>
      }
    >
      <EkranKapisi path="/panel/zayi" baslik={<PageHeader title="Zayi & ikram" path="/panel/zayi" description="Atılan, bozulan (zayi) ve ödenmeden verilen (ikram) ürünleri girin." />}>
        {/* AsilPOS satırının menü değeri sayfanın para biriminde (P10b; kasanın gün sonundan, şubenin para birimiyle) */}
        <SayfaParasi>
          <WasteContent searchParams={searchParams} />
        </SayfaParasi>
      </EkranKapisi>
    </Suspense>
  );
}

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function WasteContent({ searchParams }: { searchParams: PageProps<"/panel/zayi">["searchParams"] }) {
  const user = await requireCan("kayit.yaz", "sube");
  // Müdür şubesinin zayi / ikramını yönetici gibi yönetir (src/lib/roles.ts › opsLevel); şubesi oturumdan kilitli
  const level = opsLevel(user.role);
  const admin = level === "admin";
  const sp = await searchParams;
  const now = new Date();
  const today = businessDate(now);
  // Formun şubesi bir kez çözülür; kilit ve form aynı değeri kullanır (docs/SUBE.md › Yazarken hangi şube). Seçili fiziksel
  // şube; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa form şubeyi sorar (varsayılan yok), tek kasada o kasa
  // Seçenekler kişinin görebildiği şubeler (KP-56 kural b, `gorunurSubeler`): kafelerin şubesiz personeline mağaza sorulmaz
  const [scope, g] = await Promise.all([currentBranchScope(), gorunurSubeler()]);
  const branchRows = g.kutuk;
  const tills = tillBranches(g.subeler);
  const chosen = tills.find((b) => b.id === scope) ?? (tills.length === 1 ? tills[0] : null);
  const formBranches = (chosen ? [chosen] : tills).map((b) => ({ id: b.id, name: b.name }));
  // Seçili şubenin para birimi (P10b): yabancı para birimli kafede kayıtlar adetle aynen girilir; AsilPOS satırının menü
  // değeri kasanın gün sonundan, şubenin para biriminde. Türk lirası reçeteyle hesaplanan maliyet ve Onaylar'a giden
  // istekler (Onaylar Türk lirasıyla) orada yok
  const paraBirimi = kisininKapsamParasi(scope, branchRows);
  const yabanci = yabanciParada(paraBirimi);
  const header = <WasteHeader role={user.role} branch={chosen && tills.length > 1 ? chosen.name : null} tip={kisininKapsamTipi(scope, branchRows)} para={paraBirimi} />;
  const gun = pick(sp.gun);
  // Takvimde olmayan gün (2026-02-30, ay 00) bugüne düşer (KP-09'daki kasa sayfası gibi)
  const date = gun && isCalendarDate(gun) && gun <= today ? gun : today;
  const yesterday = addDays(today, -1);
  const short = (d: string) => `${Number(d.slice(8, 10))} ${monthShortTR(d)}`;
  const strip = (
    <div className="flex flex-wrap items-center gap-2">
      <WasteDayStrip
        date={date}
        today={{ day: today, label: short(today) }}
        yesterday={{ day: yesterday, label: short(yesterday) }}
        days={lateWasteDays(now).map((d) => ({ day: d, label: wasteDayLabel(d) }))}
      />
      {admin && date < addDays(today, -14) ? <Badge tone="blue">{longDateTR(date)}</Badge> : null}
      <ButtonLink href="/panel/kasa" variant="ghost" size="sm" className="ml-auto">
        Kasa raporu
      </ButtonLink>
    </div>
  );
  // Personel: günün kipi (doğrudan / istek / kapalı) ve satırların silme kipi sunucuda (kasanın kilidiyle). Kilit şube
  // başına (denetim 21 Kasım #13): formun kipi kaydın ineceği şubenin kasasından (formun şubesi; "Tümü"de şube seçilene
  // kadar Tuzla'nınki gösterilir, kayıt anında sunucu seçilen şubenin kilidine bakar)
  const branchId = admin ? null : (chosen?.id ?? DEFAULT_BRANCH_ID);
  const lock = branchId ? await wasteLock(getDb(), date, branchId) : null;
  const mode = lock ? staffWasteMode(date, now, lock) : "direct";
  // Yabancı para birimli şubede geç kayıt isteği gönderilmez (istek Onaylar'da karara bağlanır; eylem de reddeder): istek
  // günü kapalı gün gibi, kaydı yönetici girer
  if (mode === "request" && yabanci) {
    return (
      <div className="space-y-4">
        {header}
        {strip}
        <EmptyState
          icon={<CalendarX />}
          title={YABANCI_ZAYI_ISTEGI}
          description={`${longDateTR(date)} için kaydı yöneticiniz girer.`}
          action={
            <ButtonLink href="/panel/zayi" variant="secondary">
              {WASTE_REQUEST_TEXT.backToday}
            </ButtonLink>
          }
        />
      </div>
    );
  }
  if (mode === "closed") {
    return (
      <div className="space-y-4">
        {header}
        {strip}
        <EmptyState
          icon={<CalendarX />}
          title={WASTE_REQUEST_TEXT.windowOld}
          description={`${longDateTR(date)} için kaydı yönetici girer.`}
          action={
            <ButtonLink href="/panel/zayi" variant="secondary">
              {WASTE_REQUEST_TEXT.backToday}
            </ButtonLink>
          }
        />
      </div>
    );
  }
  const [choices, entries, marks, mine, waiting, laf] = await Promise.all([
    wasteChoices(),
    wasteEntriesBetween(date, date),
    wasteDayMarks(date),
    admin ? Promise.resolve([]) : myWasteRequests(user.id, now),
    // Tek şube seçiliyken o şubenin istekleri (şube kapsamı C P1-1)
    admin ? pendingWasteSummary({ day: date, scope }) : Promise.resolve(null),
    // AsilPOS gününde (geçiş gününden itibaren) ürün ikramı AsilPOS'tan; geçiş günü boşken null, ekran bugünkü gibi. Şube
    // şube (şube kapsamı C P2-7): seçili kasanınki; "Tümü"de AsilPOS günü olan ilk kasanınki, adıyla (önceden "Tümü"de
    // Tuzla'nınki okunuyordu: AsilPOS Marina'daysa liste hiç görünmüyordu). "Tümü" Türk lirası gösterir (P4): yabancı para
    // birimli kasanın menü değeri şilin olduğu için aranmaz
    chosen
      ? loadDayAsilposIkram(date, undefined, chosen.id).then((d) => (d ? { ...d, branchId: chosen.id, branchName: null } : null))
      : Promise.all(tills.filter(anaParaSubesi).map((t) => loadDayAsilposIkram(date, undefined, t.id).then((d) => (d ? { ...d, branchId: t.id, branchName: t.name } : null)))).then(
          (all) => all.find((d) => d !== null) ?? null,
        ),
  ]);
  // AsilPOS'un ikram ve zayi satırları salt okunur: personele ad ve adet, yöneticiye nedeni, menü değeri ve ürüne bağlı
  // olmayanlar da. Ürün ikramı gün sonu geldiyse ya da gün bugünse panelden kapalı (gün sonu gelmeyen geçmiş günde açık)
  const asilposZayi = new Set(laf?.lines.filter((l) => l.kind === "zayi" && l.productId !== null).map((l) => l.productId) ?? []);
  const asilpos: AsilposDayView | null = laf
    ? {
        note: productIkramNote(laf.switchDay),
        received: laf.received,
        closed: productIkramClosed(date, laf.switchDay, { received: laf.received, today }),
        past: date < today,
        lines: laf.lines.map((l) => ({
          kind: l.kind,
          name: l.name,
          qty: l.qty,
          // Yöneticiye nedeni: iptalde iptal nedeni, ödenmezde kişinin türü (asilposReasonText)
          reason: admin ? asilposReasonText(l) : null,
          menuValue: admin ? l.menuValue : null,
          unmatched: admin && l.productId === null && !l.isService,
          service: admin && l.isService,
        })),
        notCounted: laf.received ? entries.filter((e) => e.branchId === laf.branchId && !panelWasteCounts(e, new Set([tillDayKey(laf.branchId, date)]))).map((e) => e.id) : [],
        // Paneldeki ürün zayisi, aynı gün aynı ürün AsilPOS'ta da zayi yazıldıysa: ikisi de sayılır, aynıysa biri silinir
        maybeTwice: entries.filter((e) => e.branchId === laf.branchId && e.kind === "zayi" && e.productId !== null && asilposZayi.has(e.productId)).map((e) => e.id),
        branchName: laf.branchName,
        // Ayarlar yöneticinin: müdür zayiyi "admin" düzeyinde görse de bağlanmamış satırın Ayarlar bağlantısı ona çizilmez
        // Ayarlar Türk lirasıyla (para birimine bağlı ekran): yabancı para birimli şubede bağlantı çizilmez
        settingsHref: yabanci ? null : openableHref(user.role, "/panel/ayarlar#asilpos"),
      }
    : null;
  // Satırın silme kipi kaydın kendi şubesinin kilidiyle (removeWaste gibi): "Tümü"deki şubesiz personel öteki şubenin
  // kaydını da görür
  const locks = new Map<string, WasteLock>();
  if (branchId && lock) {
    locks.set(branchId, lock);
    for (const b of new Set(entries.map((e) => e.branchId))) if (!locks.has(b)) locks.set(b, await wasteLock(getDb(), date, b));
  }
  // Yabancı para birimli şubede silme isteği yok (Onaylar orada kapalı; eylem de reddeder): istek kipi "none" olur
  const deleteModes: Record<number, WasteDeleteMode> = Object.fromEntries(
    entries.map((e) => {
      const m = lock ? staffDeleteMode(e, user, now, locks.get(e.branchId) ?? lock) : "direct";
      return [e.id, yabanci && m === "request" ? "none" : m];
    }),
  );
  const deleteAsks: Record<number, { requestId: number; by: string; mine: boolean }[]> = {};
  for (const a of marks.deleteAsks) (deleteAsks[a.entryId] ??= []).push({ requestId: a.requestId, by: a.by, mine: a.byId === user.id });
  const lateBadges = Object.fromEntries(marks.lateApprovals.map((a) => [a.entryId, `Geç kayıt · ${a.by} onayladı ${short(todayTR(new Date(a.at)))}`]));
  const pendingLate = mine
    .filter((r) => r.kind === "zayi-gec" && r.status === "pending" && r.day === date && r.item)
    .map((r) => ({ id: r.id, item: wasteItemText(r.item!), reason: r.item!.reason }));
  const board = (
    <WasteBoard
      key={date}
      date={date}
      choices={choices}
      entries={entries}
      mode={mode}
      deleteModes={deleteModes}
      deleteAsks={deleteAsks}
      lateBadges={lateBadges}
      pendingLate={pendingLate}
      asilpos={asilpos}
      branches={formBranches}
    />
  );
  if (!admin) {
    return (
      <div className="space-y-4">
        {header}
        {strip}
        {board}
      </div>
    );
  }

  // Ay özeti malzeme maliyeti taşır: müdür "admin" düzeyinde yazar ama maliyet görmez (docs/ROLLER.md › Müdür); özet
  // ona hiç çizilmez, maliyet RSC yüküne girmez
  // yönetici-kapsamı: sube maliyet görünümü yöneticinin; kayıtlar kapsamla
  const costs = user.role === "admin";
  const ay = costs ? pick(sp.ay) : undefined;
  const month = ay && /^\d{4}-(0[1-9]|1[0-2])$/.test(ay) && ay <= today.slice(0, 7) ? ay : today.slice(0, 7);
  return (
    <div className="space-y-6">
      {header}
      {strip}
      {/* Onaylar Türk lirasıyla (para birimine bağlı ekran): yabancı para birimli şubede bağlantı çizilmez */}
      {waiting?.count && !yabanci ? (
        <Notice tone="warn" title={`Bu gün ${num(waiting.count)} istek onay bekliyor`} action={<NoticeLink href={`/panel/onaylar#istek-${waiting.firstId}`}>Onaylar</NoticeLink>} />
      ) : null}
      {board}
      {costs ? <WasteMonth month={month} today={today} /> : null}
    </div>
  );
}

/** Ayın kasası, ödenmez tutarının etiketi için: geçiş ayında iki kasa birden */
const OFF_LABEL = { modpos: "Eski kasa ödenmez / ikram", gecis: "Kasa ödenmez / ikram", asilpos: "AsilPOS ödenmez / ikram" } as const;

/** Yöneticinin ay özeti (yalnız yönetici; müdürde yok): zayi ve ikramın malzeme maliyeti, ikramın menü değeri ve kasanın
 * ödenmez tutarı, en çok giden kalemler. Geçiş gününden itibaren AsilPOS'un ikram ve zayi satırları da sayılır (adın
 * yanında "AsilPOS"); AsilPOS'un gün sonu gelen günde panele girilmiş ürün ikramı sayılmaz (src/lib/asilpos/ikram.ts).
 * Geçiş günü boşken bugünkü gibi yalnız panel.
 */
async function WasteMonth({ month, today }: { month: string; today: string }) {
  await requireAdmin("sube");
  const end = addDays(`${shiftMonth(month, 1)}-01`, -1);
  // Seçili şubenin para birimi (P10b): yabancı para birimli kafede malzeme maliyeti ve ikramın menü değeri (Türk lirası
  // reçete ve ürün fiyatı) çizilmez, kalemler kayıt sayısıyla sıralanır; kasanın ödenmez tutarı şubenin para biriminde
  const para = await seciliPara();
  const { tl } = para;
  const yabanci = yabanciParada(para.birim);
  const [model, entries] = await Promise.all([
    // para-ağacı: modelden zayi özeti, sayılan zayi ve ayın ödenmez tutarı gelir; motorun yemek kartı, komisyon ve bordro metinleri çizilmez
    loadModel(),
    wasteEntriesBetween(`${month}-01`, end),
  ]);
  const sum = model.wasteSummary(month);
  // Gün sonu gelen (şube, gün) anahtarları (çok şube: kayıt yalnız kendi kasasının günü geldiyse düşer)
  const asilposDays = ikramTillDays(model.ds.asilposIkram);
  // Kalem başına: adet / miktar ve malzeme maliyeti (ürün: reçetenin malzeme toplamı, fire payı olmadan)
  const rows = new Map<string, { kind: WasteKind; asilpos: boolean; name: string; unit: string; qty: number; cost: number; count: number }>();
  const add = (key: string, base: { kind: WasteKind; asilpos: boolean; name: string; unit: string }, qty: number, cost: number) => {
    const r = rows.get(key) ?? { ...base, qty: 0, cost: 0, count: 0 };
    r.qty += qty;
    r.cost += cost;
    r.count += 1;
    rows.set(key, r);
  };
  for (const e of entries) {
    if (!panelWasteCounts(e, asilposDays)) continue;
    add(`${e.kind}|${e.name}|${e.unit}`, { kind: e.kind, asilpos: false, name: e.name, unit: e.unit }, e.qty, yabanci ? 0 : model.wasteCost(e));
  }
  for (const w of model.countedWaste) {
    if (w.source !== "asilpos" || w.date < `${month}-01` || w.date > end) continue;
    const p = w.productId !== null ? model.productById.get(w.productId) : undefined;
    const name = p ? productLabel(p) : (w.name ?? (w.kind === "zayi" ? "AsilPOS zayisi" : "AsilPOS ikramı"));
    add(`asilpos|${w.kind}|${name}`, { kind: w.kind, asilpos: true, name, unit: "adet" }, w.qty, yabanci ? 0 : model.wasteCost(w));
  }
  const top = [...rows.values()].sort((a, b) => (yabanci ? b.count - a.count : b.cost - a.cost)).slice(0, 15);
  const off = model.monthInfo.get(month)?.offRevenue ?? 0;
  const source = monthSource(month, model.ds.settings.asilposGecisGunu ?? null);
  const note = yabanci ? yabanciKayitNotu("zayi", subeYeri(await currentBranchScope(), await listBranches()), para.birim) : null;
  return (
    <Card>
      <CardHeader
        icon={<BarChart3 />}
        title={`${monthTitleTR(month)} özeti`}
        description={yabanci ? "Kayıt sayısı ve miktar; en çok giden kalemler" : "Malzeme maliyeti KDV hariç; stok farkının içinde olduğu için gelir-gidere ayrıca gider yazılmaz"}
        actions={
          <div className="flex items-center gap-1">
            <ButtonLink href={`/panel/zayi?ay=${shiftMonth(month, -1)}`} variant="ghost" size="sm" scroll={false}>
              <ArrowLeft size={14} /> Önceki ay
            </ButtonLink>
            {month < today.slice(0, 7) ? (
              <ButtonLink href={`/panel/zayi?ay=${shiftMonth(month, 1)}`} variant="ghost" size="sm" scroll={false}>
                Sonraki ay
              </ButtonLink>
            ) : null}
          </div>
        }
      />
      {note ? (
        <div className="px-5 pb-4">
          <Notice tone="neutral" size="sm" title={note.title} text={note.text} />
        </div>
      ) : null}
      {yabanci ? (
        <div className="grid grid-cols-2 gap-3 px-5 pb-4 lg:grid-cols-3">
          <Stat label="Zayi" value={num(sum.zayi.count)} sub={`kayıt${sum.zayi.asilpos ? ` (${num(sum.zayi.asilpos)} AsilPOS'tan)` : ""}`} compact />
          <Stat label="İkram" value={num(sum.ikram.count)} sub={`kayıt${sum.ikram.asilpos ? ` (${num(sum.ikram.asilpos)} AsilPOS'tan)` : ""}`} compact />
          <Stat
            label={OFF_LABEL[source]}
            value={off ? tl(off) : "–"}
            sub={
              <Link href={`/panel/satislar?ay=${month}`} className="font-medium text-ink-soft underline underline-offset-2 hover:text-ink">
                {off ? "Satışlar'da girildi" : "Satışlar'da girilmemiş"}
              </Link>
            }
            compact
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 px-5 pb-4 lg:grid-cols-4">
          <Stat
            label="Zayi"
            value={tl(sum.zayi.cost)}
            sub={`${num(sum.zayi.count)} kayıt${sum.zayi.asilpos ? ` (${num(sum.zayi.asilpos)} AsilPOS'tan)` : ""} · malzeme maliyeti`}
            tone={sum.zayi.cost > 0 ? "bad" : "default"}
            compact
          />
          <Stat
            label="İkram"
            value={tl(sum.ikram.cost)}
            sub={`${num(sum.ikram.count)} kayıt${sum.ikram.asilpos ? ` (${num(sum.ikram.asilpos)} AsilPOS'tan)` : ""} · malzeme maliyeti`}
            compact
          />
          <Stat label="İkramın menü değeri" value={tl(sum.ikram.menuValue)} sub="Menü fiyatıyla, KDV dahil" compact />
          <Stat
            label={OFF_LABEL[source]}
            value={off ? tl(off) : "–"}
            sub={
              <Link href={`/panel/satislar?ay=${month}`} className="font-medium text-ink-soft underline underline-offset-2 hover:text-ink">
                {off ? "Satışlar'da girildi" : "Satışlar'da girilmemiş"}
              </Link>
            }
            compact
          />
        </div>
      )}
      {top.length ? (
        <ul className="divide-y divide-line border-t border-line">
          {top.map((r) => (
            // Telefonda miktar adın altına iner: ad sütunu daralıp harf harf kırılmasın
            <li key={`${r.asilpos ? "asilpos|" : ""}${r.kind}|${r.name}|${r.unit}`} className="flex items-center gap-x-3 px-5 py-2.5 text-sm">
              <Badge tone={r.kind === "zayi" ? "red" : "blue"}>{WASTE_KIND_LABEL[r.kind]}</Badge>
              <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
                <span className="block font-medium break-words text-ink sm:flex-1">
                  {r.name}
                  {r.asilpos ? <span className="ml-1.5 text-xs font-normal text-ink-mute">AsilPOS</span> : null}
                </span>
                <span className="block text-xs text-ink-mute tabular sm:text-sm">
                  {qtyText(r.qty, r.unit)} · {num(r.count)} kayıt
                </span>
              </span>
              {yabanci ? null : <span className="w-20 shrink-0 text-right font-semibold text-ink tabular sm:w-24">{tl(r.cost)}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-line px-5 py-6 text-sm text-ink-mute">Bu ay zayi ya da ikram girilmemiş.</p>
      )}
      {sum.notCounted ? (
        <p className="border-t border-line px-5 py-3 text-[13px] text-ink-mute">
          Panele girilen {num(sum.notCounted)} ürün ikramı sayılmıyor: o günlerin ikramı AsilPOS&apos;tan geldi (gün listesinde “{ASILPOS_IKRAM_TEXT.notCounted}”).
        </p>
      ) : null}
      {/* Tutarlılık Türk lirasıyla (para birimine bağlı ekran): yabancı para birimli şubede bağlantı çizilmez */}
      {yabanci ? null : (
        <p className="border-t border-line px-5 py-3 text-[13px] text-ink-mute">
          Stok farkındaki payı için{" "}
          <Link href={`/panel/tutarlilik?ay=${month}`} className="font-medium text-ink-soft underline underline-offset-2 hover:text-ink">
            Tutarlılık
          </Link>
          : her malzemenin sapmasından kayıtlı zayi ve ikram düşülür, kalanı açıklanamayan fark olarak görünür.
        </p>
      )}
    </Card>
  );
}
