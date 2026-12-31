import { BookOpen, CheckCheck } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { SayfaParasi } from "@/components/panel/para-sayfasi";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { ALL_BRANCHES, anaParaSubesi, BRANCH_PARAM, branchScopeLabel, tillBranches, tumuMu } from "@/lib/branches";
import { priceProduct } from "@/lib/calc/engine";
import { evaluateExpression } from "@/lib/calc/expr";
import { formulNedeni } from "@/lib/calc/formul-nedeni";
import { PACKAGING_CATEGORY } from "@/lib/constants";
import { isUnpriced } from "@/lib/count-item";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { defaultNewProductBranches } from "@/lib/menu/branches";
import { onayMetin, onaylarAciklamasi } from "@/lib/onaylar-metin";
import { onaylarBosMetni } from "@/lib/perakende/onaylar-metin";
import { receteOneriMetin } from "@/lib/recete-oneri-metin";
import { estimateNames, negativeQtyIssue, proposalGroupKey, qtyLabel, sameRecipe, type RecipeSnapshot } from "@/lib/recipe-change";
import { acikAdres, isletmeDuzeyi, kapsamliMi } from "@/lib/yonetici-kapsami";
import { siteScopeVisible } from "@/lib/branch-features";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { ekranKapaliHatasi, sayfaIsYeri } from "@/server/ekran-tipi";
import { loadModelOnce } from "@/server/data/model-once";
import { approvedNewPairs, countPendingRequests, loadReviewQueue } from "@/server/data/recipe-requests";
import { getDb } from "@/server/db";
import { magazaDili, istekDili, sayfaBasligi } from "@/server/dil";
import { pendingByKindInScope, pendingOutOfScope } from "@/server/staff-requests/branch";

import { categoryFireDefault } from "../urunler/logic";

import { FiyatOnerileri } from "./fiyat-section";
import { KaraokeRequests } from "./karaoke-section";
import { KasaRequests } from "./kasa-section";
import { OpsRequests } from "./ops-section";
import { RecentDecisions } from "./recent-decisions";
import { ReviewList, type NewProductEnv, type NewProductItem, type RecentItem, type ReviewItem } from "./review-list";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => onayMetin(dil).onaylar);

/**
 * Onaylar (docs/ONAYLAR.md): personelin yöneticinin onayına giden istekleri ve önerileri, sırayla kasa, zayi ve ikram,
 * karaoke, reçete; en altta personel isteklerinin son kararları. Her bölüm kendi Suspense'inde ve kendi requireAdmin'iyle;
 * maliyet modeli istek başına bir kez kurulur (loadModelOnce). Kartların çapası `#istek-<id>`, reçete kartlarınınki
 * `#oneri-<id>`.
 */
export default function ApprovalsPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

async function DilliSayfa() {
  const dil = await istekDili();
  const m = onayMetin(dil);
  return (
    <>
      <PageHeader
        title={m.onaylar}
        path="/panel/onaylar"
        dil={dil}
        description={onaylarAciklamasi(m, await sayfaIsYeri())}
        actions={
          // Kapalı ekranın başlığı eylemsiz ve düğme kapalı ekrana götürmez (KP-10, P3): yüklenirken düğme çizili (Tuzla, Marina
          // ve Tümü'de hiç değişmez), kapı kapalı derse kalkar
          <Suspense fallback={receteDefteri(dil)}>
            <ReceteDefteriDugmesi />
          </Suspense>
        }
      />
      <Suspense fallback={<PageSkeleton rows={6} />}>
        <EkranKapisi path="/panel/onaylar">
          {/* Kasa kartlarının ortak bileşenleri isteğin şubesinin para birimiyle (`birim`), şubesi bilinmeyen kart sayfanınkiyle */}
          <SayfaParasi>
            <ApprovalSections />
          </SayfaParasi>
        </EkranKapisi>
      </Suspense>
    </>
  );
}

const receteDefteri = (dil: Dil) => {
  return (
    <ButtonLink href="/panel/receteler" variant="secondary">
      <BookOpen size={16} aria-hidden="true" /> {onayMetin(dil).receteDefteri}
    </ButtonLink>
  );
};

/**
 * Başlığın "Reçete defteri" düğmesi: Onaylar ve Reçete defteri seçili şubenin tipinde ve para biriminde ve kişiye (şubelerle
 * sınırlı yönetici, docs/ROLLER.md) açıksa
 */
async function ReceteDefteriDugmesi() {
  const me = await requireCan("onay", "sube");
  if (kapsamliMi(me) && acikAdres(me, "/panel/receteler") === null) return null;
  const [onaylar, receteler] = await Promise.all([ekranKapaliHatasi("/panel/onaylar"), ekranKapaliHatasi("/panel/receteler")]);
  return onaylar || receteler ? null : receteDefteri(await istekDili());
}

/**
 * Rolün bölümleri (docs/ROLLER.md): müdür yalnız şubesinin kasa ve zayi / ikram isteklerini karara bağlar (bölümler
 * kendi `requireCan("onay")`'ıyla, kartlar şubesine süzülür); öbür şubelerin sayısı, karaoke istekleri, asistanın fiyat
 * önerileri (docs/ASISTAN-SES.md › Fiyat önerisi), reçete önerileri ve son kararlar yöneticinin. Şubelerle sınırlı yönetici
 * (docs/ROLLER.md) kendi şubelerinin isteklerini ve kararlarını görür; karaoke, fiyat ve reçete bölümleri işletme genelinindir.
 * Bu üç bölüm menünün Türk lirası fiyatıyladır: Reçete defteri'nin kapalı olduğu şube (mağaza, yabancı para birimi) seçiliyken
 * çizilmez; orada bekleyen istek yoksa sayfa bunu söyler
 */
async function ApprovalSections() {
  const me = await requireCan("onay", "sube");
  const m = onayMetin(await istekDili());
  // yönetici-kapsamı: sube işletme geneli bölümler aşağıda `isletme` ile
  const admin = me.role === "admin";
  const menu = (await ekranKapaliHatasi("/panel/receteler")) === null;
  const isletme = menu && isletmeDuzeyi(me) === "admin";
  return (
    <div className="space-y-6">
      {admin ? (
        <Suspense fallback={null}>
          <OtherBranchRequests />
        </Suspense>
      ) : null}
      {menu ? null : <BekleyenYok />}
      <Suspense fallback={null}>
        <KasaRequests />
      </Suspense>
      <Suspense fallback={null}>
        <OpsRequests />
      </Suspense>
      {admin ? (
        <>
          {isletme ? (
            <>
              <Suspense fallback={null}>
                <KaraokeRequests />
              </Suspense>
              <Suspense fallback={null}>
                <FiyatOnerileri />
              </Suspense>
              <Suspense fallback={<PageSkeleton rows={6} />}>
                <ApprovalsContent />
              </Suspense>
            </>
          ) : null}
          <Suspense fallback={null}>
            <RecentDecisions />
          </Suspense>
        </>
      ) : !menu ? null : (
        <Notice tone="neutral" size="sm" title={m.subenizinKasaVeZayi} text={m.receteOnerileriVeKaraoke} />
      )}
    </div>
  );
}

/**
 * Tek şube seçiliyken Onaylar yalnız o şubenin isteklerini gösterir (şube kapsamı C P1-1); öbür şubelerde bekleyen
 * istek varsa sayısı ve "Tümü"nü açan bağlantı (seçici `?sube=`'yi benimser). Reçete önerileri de önerenin şubesine
 * göre (şube ayrımı, 27 Kasım 2026; `proposerScopeWhere`): öbür şubenin personelinin önerileri de sayıya girer
 */
async function OtherBranchRequests() {
  const me = await requireAdmin("sube");
  const dil = await istekDili();
  const m = onayMetin(dil);
  const { num } = ortakBicim(dil);
  const isletme = isletmeDuzeyi(me) === "admin";
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  const [requests, recipesAll, recipesHere] = await Promise.all([
    pendingOutOfScope(getDb(), scope),
    tumuMu(scope) || !isletme ? 0 : countPendingRequests(),
    tumuMu(scope) || !isletme ? 0 : countPendingRequests(scope),
  ]);
  const n = requests + Math.max(0, recipesAll - recipesHere);
  if (!n) return null;
  return (
    <Notice
      tone="neutral"
      size="sm"
      title={m.seciliOburSubelerdeIstek(branchScopeLabel(scope, branches, dil), num(n))}
      action={<NoticeLink href={`/panel/onaylar?${BRANCH_PARAM}=${ALL_BRANCHES}`}>{m.tumunuGoster}</NoticeLink>}
    />
  );
}

/** Reçete bölümü çizilmeyen şubede bekleyen istek yoksa boş durum, kişinin dilinde, seçmemişse şubenin */
async function BekleyenYok() {
  const me = await requireCan("onay", "sube");
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  // yönetici-kapsamı: sube müdürde şubesi bilinmeyen istek sayılmaz (kartı da yok); sınırlı yöneticide kapsam süzer
  if ((await pendingByKindInScope(getDb(), scope, undefined, me.role !== "admin")).length) return null;
  const m = onaylarBosMetni(await magazaDili(branches.find((b) => b.id === scope)));
  return <EmptyState icon={<CheckCheck />} title={m.baslik} description={m.aciklama} />;
}

type Model = Awaited<ReturnType<typeof loadModelOnce>>;

/** Bugünkü reçete (onayda "öneriden sonra değişti mi" diye bakılır) */
function modelSnapshot(model: Model, productId: number): RecipeSnapshot | null {
  const product = model.productById.get(productId);
  if (!product) return null;
  return {
    note: product.note,
    items: model.computeProduct(product).lines.map((l) => ({
      ingredientId: l.item.ingredientId,
      name: l.ingredient?.name ?? "?",
      unit: l.ingredient?.unit ?? "",
      qty: l.qty,
      qtyExpr: l.item.qtyExpr,
      note: l.item.note,
    })),
  };
}

/** Önerideki satırın bugünkü ayarlarla miktarı (formül yeniden hesaplanır, okunamazsa öneri anındaki değer) */
function lineQty(model: Model, l: RecipeSnapshot["items"][number], dil: Dil = "tr"): number {
  return lineCheck(model, l, dil).qty;
}

/**
 * Önerideki satırın bugünkü ayarlarla miktarı ve onayı engelleyen sorunu: formül eksiye düşüyor (negativeQtyIssue) ya da
 * hesaplanamıyor. Onay eylemleri aynı satırı aynı kuralla reddeder; kart düğmeyi kapatıp nedenini önceden söyler.
 */
function lineCheck(model: Model, l: RecipeSnapshot["items"][number], dil: Dil = "tr"): { qty: number; issue: string | null } {
  if (!l.qtyExpr) return { qty: l.qty, issue: negativeQtyIssue(l, l.qty, dil) };
  try {
    const qty = evaluateExpression(l.qtyExpr, model.settings);
    return { qty, issue: negativeQtyIssue(l, qty, dil) };
  } catch (e) {
    return {
      qty: l.qty,
      issue: receteOneriMetin(dil).formulHatasi(l.name, l.qtyExpr, formulNedeni(e, dil)),
    };
  }
}

/** Reçetenin bugünkü fiyatlarla maliyeti ve maliyet oranı (formüller bugünkü ayarlarla) */
function economics(model: Model, productId: number, snap: RecipeSnapshot, dil: Dil = "tr") {
  const product = model.productById.get(productId);
  if (!product) return null;
  const lines = snap.items.map((l) => {
    const ing = model.ingById.get(l.ingredientId);
    return { qty: lineQty(model, l, dil), unitCost: model.unitCost.get(l.ingredientId) ?? 0, vatRate: ing?.vatRate ?? 0, isPackaging: ing?.category === PACKAGING_CATEGORY };
  });
  return priceProduct({ price: product.price, fireOverride: product.fireOverride }, lines, model.settings);
}

/** Reçete önerileri: değişiklikler ve yeni ürünler (bugünkü fiyatlarla maliyet etkisi), reçetenin son kararları */
// para-ağacı: reçete ve ürün fiyatları Türk lirası; bölüm yabancı para birimli şubede çizilmez (ApprovalSections, `menu`)
async function ApprovalsContent() {
  await requireAdmin("isletme");
  const dil = await istekDili();
  // Reçete önerileri önerenin şubesine göre (şube ayrımı; "Tümü"de hepsi)
  const scope = await currentBranchScope();
  const [model, queue, branchRows] = await Promise.all([loadModelOnce(), loadReviewQueue(30, scope), listBranches()]);
  // Yeni ürün önerisinin onayında "Hangi şubede satılacak" (P3-kalan-b; Yeni ürün ile aynı seçenekler ve varsayılan:
  // ana para birimindeki kasalar, P10c)
  const selling = tillBranches(branchRows).filter(anaParaSubesi);
  // Yeni ürün önerisinin daha önce eklenmiş öteki boyu: bu boy onun adını alır (denetim E-55)
  const pairs = await approvedNewPairs(
    getDb(),
    queue.pending
      .filter((r) => r.kind === "new" || r.productId === null)
      .map((r) => ({ id: r.id, requestedBy: r.requestedBy, requestedByName: r.requestedByName, name: r.proposed?.name ?? r.productName, size: r.size })),
  );
  const pending: (ReviewItem | NewProductItem)[] = queue.pending.map((r): ReviewItem | NewProductItem => {
    if (r.kind === "new" || r.productId === null) {
      // Yeni ürün: maliyet satır satır bugünkü fiyatlarla; satış fiyatı ve marj yöneticinin yazdığı fiyatla tarayıcıda
      // (personel fiyat yazdıysa alan onunla dolu gelir)
      const pair = pairs.get(r.id);
      return {
        kind: "new",
        id: r.id,
        name: r.proposed?.name ?? r.productName,
        size: r.size,
        categoryId: r.proposed?.categoryId ?? 0,
        group: proposalGroupKey({ requestedBy: r.requestedBy, requestedByName: r.requestedByName, name: r.proposed?.name ?? r.productName }),
        pair: pair ? { name: pair.name, size: pair.size, categoryId: pair.categoryId } : null,
        requestedByName: r.requestedByName,
        updatedAt: r.updatedAt.toISOString(),
        message: r.message,
        version: r.version,
        proposedPrice: r.proposedPrice,
        lines: r.after.items.map((l) => {
          const ing = model.ingById.get(l.ingredientId);
          const unpriced = !!ing && isUnpriced(ing);
          const { qty, issue } = lineCheck(model, l, dil);
          return {
            name: l.name,
            qtyLabel: qtyLabel({ ...l, qty }, dil),
            note: l.note,
            qty,
            unitCost: model.unitCost.get(l.ingredientId) ?? 0,
            vatRate: ing?.vatRate ?? 0,
            isPackaging: ing?.category === PACKAGING_CATEGORY,
            missing: !ing,
            // Öneriden sonra pasife alındı ya da formülü bugünkü ayarlarla eksiye düşüyor: onay olmaz (sunucu da reddeder)
            inactive: !!ing && !ing.active,
            qtyIssue: issue,
            unpriced,
            // Fiyatı tahmini (öneride "Yeni malzeme" ile açılan ya da faturada bulunmayan): maliyet kesin değil
            estimate: !!ing && ing.isEstimate && !unpriced,
          };
        }),
      };
    }
    const productId = r.productId;
    const current = modelSnapshot(model, productId);
    const product = model.productById.get(productId);
    const before = economics(model, productId, r.before, dil);
    const after = economics(model, productId, r.after, dil);
    return {
      kind: "change",
      id: r.id,
      productId,
      productName: r.productName,
      size: r.size,
      categoryName: product ? (model.catById.get(product.categoryId)?.name ?? null) : null,
      requestedByName: r.requestedByName,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      message: r.message,
      version: r.version,
      before: r.before,
      after: r.after,
      current,
      changedSince: current ? !sameRecipe(current, r.before) : false,
      cost:
        before && after && product
          ? { before: before.cost, after: after.cost, price: product.price, ratioBefore: before.costRatio, ratioAfter: after.costRatio, target: model.settings.hedefMaliyet }
          : null,
      unpriced: [
        ...new Set(
          r.after.items.flatMap((l) => {
            const ing = model.ingById.get(l.ingredientId);
            return ing && isUnpriced(ing) ? [ing.name] : [];
          }),
        ),
      ],
      estimates: estimateNames(r.before, r.after, model.ingById),
      // Ayar öneriden sonra değiştiyse formül eksiye düşebilir: onay olmaz (reviewRecipeChange da reddeder)
      qtyIssues: [...new Set(r.after.items.flatMap((l) => lineCheck(model, l, dil).issue ?? []))],
    };
  });
  const recent: RecentItem[] = queue.recent.map((r) => ({
    id: r.id,
    kind: r.kind,
    productId: r.productId,
    productName: r.productName,
    size: r.size,
    status: r.status,
    requestedByName: r.requestedByName,
    reviewedByName: r.reviewedByName,
    reviewNote: r.reviewNote,
    message: r.message,
    at: (r.reviewedAt ?? r.updatedAt).toISOString(),
    before: r.before,
    after: r.after,
  }));
  // Yeni ürünün zayi oranı kategorisinden gelir (Ürünler › Yeni ürün ile aynı kural): yönetici kategoriyi değiştirince
  // maliyet de değişir
  const env: NewProductEnv = {
    categories: model.categories.map((c) => ({ id: c.id, name: c.name })),
    fireByCategory: Object.fromEntries(
      model.categories.map((c) => [c.id, categoryFireDefault(model.ds.products.filter((p) => p.categoryId === c.id).map((p) => ({ id: p.id, fireOverride: p.fireOverride })))]),
    ),
    settings: model.settings,
    taken: model.ds.products.map((p) => ({ id: p.id, name: p.name, size: p.size })),
    branches: selling.map((b) => ({ id: b.id, name: b.name })),
    defaultBranches: defaultNewProductBranches(scope, selling),
    siteVisible: siteScopeVisible(scope, branchRows),
  };
  return <ReviewList pending={pending} recent={recent} env={env} />;
}
