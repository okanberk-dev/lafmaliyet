import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { IsYeriSaglayici } from "@/components/panel/is-yeri";
import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { SegmentedLinks } from "@/components/ui/segmented";
import { dilYereli, type Dil } from "@/lib/dil";
import { addDays, todayTR } from "@/lib/reminders";
import { buildRows, canEditShifts, formatShiftCell, shiftGridLinks, userRef, VARDIYA_PATH, weekLabel, weekParam, type ShiftRow } from "@/lib/vardiya";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, currentPhysicalBranch, gorunurSubeler } from "@/server/branch-scope";
import { getDb } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { sayfaIsYeri } from "@/server/ekran-tipi";
import { shiftDraftState } from "@/server/vardiya/draft";
import { loadShiftPresets } from "@/server/vardiya/presets";
import { loadShiftEntries, loadShiftWeek, shiftBranches } from "@/server/vardiya/store";

import { ShiftGrid, type GridRow } from "./shift-grid";
import { vardiyaMetin } from "./vardiya-metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => vardiyaMetin(dil).vardiya);
// `maxDuration` bilerek yok: kendi süresi olan sayfa öteki sayfaların işlev örneklerini paylaşmaz, seyrek açıldığı için ilk istek
// soğuk başlangıca denk gelir (3 sn'yi buluyordu). "Yazarak doldur"un eylemi en çok 45 sn bekler (src/server/ai/run.ts AI_TIMEOUTS):
// varsayılan 300 sn yeter

/** Bir ekran bir ad: yönetici planı ayarlar, personel yalnız görür */
const TITLE = (soz: typeof vardiyaMetin.tr) => ({ admin: soz.vardiyaAyarlama, staff: soz.vardiya } as const);
const DESCRIPTION = (soz: typeof vardiyaMetin.tr) => ({
  admin: soz.haftaninVardiyalariniYazipKaydedin,
  staff: soz.haftaninVardiyaPlaniPdf,
} as const);

/**
 * Vardiya planı (docs/VARDIYA.md): hafta `?hafta=YYYY-AA-GG` (haftanın herhangi bir günü; yoksa bu hafta), şube panelin
 * seçicisinden (seçili fiziksel şube; şubesine kilitli personelde kendi şubesi). "Tümü" ya da online kanal seçiliyken
 * birden çok şube açıksa önce "Hangi şubenin vardiyası?" sorulur; tek şube açıksa o şube. Yönetici ızgarayı düzenler;
 * personel salt okunur görür.
 */
export default function VardiyaPage(props: PageProps<"/panel/vardiya">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ searchParams }: PageProps<"/panel/vardiya">) {
  const dil = await istekDili();
  const soz = vardiyaMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path={VARDIYA_PATH} role="staff" title={TITLE(soz).staff} description={DESCRIPTION(soz).staff} dil={dil} />
          <PageSkeleton rows={8} />
        </>
      }
    >
      <VardiyaContent searchParams={searchParams} />
    </Suspense>
  );
}

const toGrid = (rows: readonly ShiftRow[], dil: Dil = "tr"): GridRow[] => rows.map((r) => ({ ref: r.ref, userId: r.userId, name: r.name, texts: r.cells.map((c) => formatShiftCell(c, dil)) }));

/** "Son değişiklik: Okan · 22 Kas 16:40" (Türkiye saati) */
function updatedLine(u: { by: string | null; at: string } | null, dil: Dil = "tr"): string | null {
  const soz = vardiyaMetin(dil);
  if (!u) return null;
  const at = new Intl.DateTimeFormat(dilYereli(dil), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }).format(new Date(u.at));
  return soz.sonDegisiklik([u.by, at].filter(Boolean).join(" · "));
}

async function VardiyaContent({ searchParams }: { searchParams: PageProps<"/panel/vardiya">["searchParams"] }) {
  const dil = await istekDili();
  const soz = vardiyaMetin(dil);
  const user = await requireCan("kayit.yaz", "sube");
  const sp = await searchParams;
  const today = todayTR();
  const hafta = Array.isArray(sp.hafta) ? sp.hafta[0] : sp.hafta;
  const monday = weekParam(hafta, today);
  const canEdit = canEditShifts(user.role);
  // Başlık ve açıklama planı yazabilenin (yönetici, müdür) ya da yalnız görenin
  const view = canEdit ? "admin" : "staff";
  // Şube sorusu kişinin görebildiği şubelerle (KP-56 kural b, `gorunurSubeler`): şubesiz personele mağaza ve yurt dışı
  // şubesinin düğmesi çıkmaz; görebildiği tek şube kalınca soru hiç sorulmaz. Yönetici, müdür ve kilitli personelde bugünkü gibi
  const [scope, g] = await Promise.all([currentBranchScope(), gorunurSubeler()]);
  const lock = g.kilit;
  const physical = shiftBranches(g.subeler);
  // "Tümü" ya da online kanal seçiliyken birden çok şube açıksa plan çizilmeden önce şube sorulur (kasa ve sayımla aynı
  // kural; docs/VARDIYA.md › Ekran): plan şube başına yazılır, önceden sessizce Tuzla'nın planı açılıyor ve Kaydet
  // Tuzla'ya yazıyordu. Şubesine kilitli personelin seçimi zaten kendi şubesidir
  if (physical.length > 1 && !physical.some((b) => b.id === scope)) {
    return (
      <>
        <PageHeader path={VARDIYA_PATH} role={user.role} title={TITLE(soz)[view]} description={DESCRIPTION(soz)[view]} more={canEdit ? ((await sayfaIsYeri()) === "kafe" ? soz.gununKutusunaSaatleriYazin : soz.gununKutusunaMagaza) : undefined} dil={dil} />
        <BranchChooser
          title={soz.hangiSubeninVardiyasi}
          description={canEdit ? soz.vardiyaPlaniSubeBasina : soz.vardiyaPlaniSubeBasinaSubeyi}
          path={VARDIYA_PATH}
          params={{ hafta: hafta ? monday : undefined }}
          branches={physical}
        />
      </>
    );
  }
  const branch = await currentPhysicalBranch();
  // Örneklerin sözü planın şubesine göre (docs/DIL.md › Mağazanın sözü)
  const isYeri = await sayfaIsYeri(branch.id);
  const db = getDb();
  const prevMonday = addDays(monday, -7);
  const [week, previous, draft, presets] = await Promise.all([
    loadShiftWeek(db, branch, monday, { roster: canEdit, includeUserId: user.id }),
    // "Geçen haftayı kopyala" (yalnız yönetici)
    canEdit ? loadShiftEntries(db, branch.id, prevMonday) : Promise.resolve(null),
    // "Yazarak doldur" kullanılabilir mi (yalnız yönetici; anahtarın kendisi sayfaya gelmez)
    canEdit ? shiftDraftState() : Promise.resolve(null),
    // Sabahçı ve akşamcının saatleri: şubenin ayarı (Şube ayarları › Hazır vardiyalar), yoksa bugünkü sabit saatler
    loadShiftPresets(branch.id, db),
  ]);
  const thisWeek = weekParam(null, today);
  const href = (m: string, sube?: string) => `${VARDIYA_PATH}?hafta=${m}${sube ? `&sube=${encodeURIComponent(sube)}` : ""}`;
  return (
    <>
      <PageHeader
        path={VARDIYA_PATH}
        role={user.role}
        title={TITLE(soz)[view]}
        description={DESCRIPTION(soz)[view]}
        more={canEdit ? (isYeri === "kafe" ? soz.gununKutusunaSaatleriYazin : soz.gununKutusunaMagaza) : undefined}
        actions={
          <>
            <ButtonLink href={href(prevMonday)} variant="secondary" size="sm" aria-label={soz.oncekiHafta(weekLabel(prevMonday, dil))}>
              <ChevronLeft size={15} aria-hidden="true" /> {soz.onceki}
            </ButtonLink>
            {monday !== thisWeek ? (
              <ButtonLink href={href(thisWeek)} variant="secondary" size="sm">
                {soz.buHafta}
              </ButtonLink>
            ) : null}
            <ButtonLink href={href(addDays(monday, 7))} variant="secondary" size="sm" aria-label={soz.sonrakiHafta(weekLabel(addDays(monday, 7), dil))}>
              {soz.sonraki} <ChevronRight size={15} aria-hidden="true" />
            </ButtonLink>
          </>
        }
        dil={dil}
      />
      <div className="space-y-4">
        {/* Birden çok şube açıkken hangi şubenin planı: seçim panelin şube seçicisine yazılır (?sube= benimsenir).
            Şubesine kilitli personelde seçici yok */}
        {physical.length > 1 && !lock ? (
          <SegmentedLinks label={soz.sube} value={branch.id} options={physical.map((b) => ({ value: b.id, label: b.name, href: href(monday, b.id) }))} />
        ) : null}
        {/* Şube değişince ızgara baştan kurulur (doldurma biçimi şubenin hazır vardiyasına göre açılır) */}
        <IsYeriSaglayici deger={isYeri}>
          <ShiftGrid
            key={week.branch.id}
            branch={week.branch}
            presets={presets}
            monday={monday}
            today={today}
            canEdit={canEdit}
            meRef={userRef(user.id)}
            rows={toGrid(week.rows, dil)}
            others={week.others}
            previous={previous ? toGrid(buildRows(prevMonday, [], previous.entries), dil) : null}
            stamp={`${week.branch.id}:${monday}:${week.updated?.at ?? "bos"}:${week.rows.length}:${week.rows.reduce((n, r) => n + r.cells.filter(Boolean).length, 0)}`}
            updatedText={updatedLine(week.updated, dil)}
            draftState={draft}
            // Şube ayarları ve Ayarlar bağlantıları yalnız açabilen role (müdürde null; src/lib/vardiya.ts › shiftGridLinks)
            links={shiftGridLinks(user.role, week.branch.id)}
          />
        </IsYeriSaglayici>
      </div>
    </>
  );
}
