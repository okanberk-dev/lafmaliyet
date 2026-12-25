import { desc } from "drizzle-orm";
import type { NextRequest } from "next/server";

import { giderMetin } from "@/app/panel/giderler/gider-metin";
import { branchPurchaseNote } from "@/app/panel/tutarlilik/branch-note";
import { modeOfScope } from "@/lib/branch-view";
import { anaParaSubesi, BRANCH_PARAM, branchScopeLabel, type BranchRow, type BranchScope, isKume, kapsamAdi, tumuMu } from "@/lib/branches";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { createModel, fixedMonthly } from "@/lib/calc/engine";
import { pnlSabitMetin } from "@/lib/calc/engine/pnl-motor-metin";
import { epostaMarkasi, type EpostaMarkasi } from "@/lib/eposta-marka";
import { kayitliAciklama, kayitliNot } from "@/lib/harcama-kayit-metin";
import { yabanciAySummary, yabanciYilSummary } from "@/lib/mcp/answers/yabanci-ay";
import { subeParasi } from "@/lib/para";
import { brutMarjEkranda, kdvHaricNotu, subeYeri, yabanciKartKomisyonu, yabanciKayitNotu } from "@/lib/yabanci-rapor";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { areaScope, withBranchScope, adresKapsami, kapsamliKisi } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadCariExport } from "@/server/data/cari";
import { loadModel, resolveMonth } from "@/server/data/dataset";
import { loadInvestments } from "@/server/data/investments";
import { loadBranchPurchases } from "@/server/data/purchase-lots";
import { getDb, schema as s } from "@/server/db";
import { istekDili } from "@/server/dil";

import { buildWorkbook, type ExportExtras } from "./workbook";
import { buildYabanciWorkbook } from "./yabanci-kitap";
import { yabanciKitapMetin } from "./yabanci-kitap-metin";

/**
 * Dışa aktar: panelin bütün sayfaları tek .xlsx çalışma kitabında (yalnızca yönetici).
 * ?ay=YYYY-MM seçili ayın sekmelerini (Özet, Sayım, Tutarlılık, Satış, Personel, Sabit Giderler) belirler;
 * verilmezse satış verisi olan son ay. Gelir-Gider o ayın yılının 12 ayını, Faturalar bütün faturaları içerir;
 * gri yedek sekmeleri (Satış / Gelir-Gider / Sayım Kayıtları, Ay Bilgileri, Alım Miktarları) bütün ayları taşır.
 * Vergi sekmesi yok (Vergi bölümü 27 Kasım 2026'da kaldırıldı; vergiyi muhasebeci yürütüyor). Sekme düzeni ve testleri: ./workbook.ts, tests/export-workbook.test.ts.
 *
 * Kapsam (docs/SUBE.md › Şube ayrımı › parça 6): `?sube=` verilirse (Genel bakış'ın ve Ayarlar'ın düğmesi şube seçiliyken
 * seçimi gönderir) satış, kasa, personel ve giderler o şubenin; öbür sekmeler kendi alanının kipiyle (kişinin Şube
 * görünümü): Tutarlılık (Tutarlılık alanı), Cari hareketleri (Tedarikçi bakiyeleri), stok değeri (veri kümesi), işletme
 * geneli giderlerin tutarı (İşletme geneli giderler). Bulgular ve Alım Miktarları firma geneli (şube sütunu yok). Verilmezse bütün şubeler. Dosyanın ilk sayfası
 * kapsamı yazar.
 */
export const GET = kapsamliRota(async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  // yönetici-kapsamı: sube kişinin şubeleri: adresKapsami, veri kümesi kıskaçla; ortak sekmeler yalnız işletme geneli onunsa
  const kapsamKapali = kapsamKapisi(user, "sube");
  if (kapsamKapali) return kapsamKapali;
  // yönetici-kapsamı: sube kapsam yukarıdaki kapıda ve adresKapsami'nda
  if (!user || user.role !== "admin") return Response.json({ error: "Bu işlem için yönetici girişi gerekli" }, { status: 403 });

  const raw = request.nextUrl.searchParams.get(BRANCH_PARAM);
  // Kapsamlı yöneticinin "Tümü"sü tek şubeli kapsamda o şubedir: para birimi kapısı ve dosya biçimi kütüğü ister
  const branches = raw || kapsamliMi(user) ? await listBranches() : [];
  // Şube verilmezse "Tümü"; kapsamlı yöneticide şubelerinin toplamı
  const scope = await adresKapsami(raw, branches);
  // Kapı (P6; src/lib/cikti-para.ts): kapalıysa 409 ve düz metin açıklama (uçun öteki hatası da düz metin). Paneldeki
  // `download` bağlantısında tarayıcı bu metni göstermez: bağlantıyı çizen ekran aynı kapıyı sorar, bağlantı yerine metni
  // çizer (KapaliDosya). PN10'dan beri dosya yabancı para birimli şubede açık (kayıt hazır); kapı yine tek denetim yeri.
  // "Tümü" dosyası ana para birimindeki şubelerin (P4: ortak yükleyiciler paraBranchWhere ile okur)
  const kapali = yabanciKapsamKapali("dosya:/api/export", scope, branches);
  if (kapali) return new Response(kapali, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  // Para birimi ana para birimi olmayan şube (PN10): ayrı kitap, yalnız o şubede hazır ekranların rakamları, şubenin para
  // biriminde. Türkiye'nin kitabı (exportWorkbook) bu yoldan geçmez
  const sube = tumuMu(scope) ? undefined : branches.find((b) => b.id === scope);
  if (sube && !anaParaSubesi(sube)) return withBranchScope(scope, () => yabanciExport(request, sube, branches));
  return withBranchScope(scope, () => exportWorkbook(request, scope, epostaMarkasi(sube)));
});

/** Dosya adının başı, markaya göre */
const DOSYA_ONEKI: Record<EpostaMarkasi, string> = { laffogato: "laffogato", asil: "asil-panel" };

/**
 * Yabancı para birimli şubenin dosyası (PN10; ./yabanci-kitap.ts): ekranların okuduğu yoldan (veri kümesi şubenin kendi
 * kayıtlarıyla: dataset.ts, sharedCostsHidden). Özet ve Gelir-Gider ay_ozeti'nin yabancı karşılığından (PN08: Genel bakış
 * ve Gelir-gider'in rakamları), Satış, Sabit Giderler ve Aylık Harcamalar ekranlarının satırlarından. Para dönüşümü yok.
 * Kitabın başlığı, özellikleri ve dosyanın adı şubenin markasıyla (`epostaMarkasi`), indiren kim olursa olsun. Metinleri
 * indiren kişinin dilinde (`istekDili`); kişinin yazdığı ad, not ve kategori olduğu gibi. Türkiye'nin kitabı hep Türkçe
 */
async function yabanciExport(request: NextRequest, sube: BranchRow, branches: BranchRow[]): Promise<Response> {
  const dil = await istekDili();
  try {
    const para = subeParasi(sube);
    const marka = epostaMarkasi(sube);
    // Tanınmayan para birimi: tutarlar "—" olurdu; dosya kurulmaz
    if (!para.bilinen) {
      return new Response(`${sube.name} şubesinin para birimi (${sube.currency ?? "bilinmeyen"}) tanınmıyor; dışa aktarım dosyası hazırlanamadı.`, {
        status: 409,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    const [model, investments] = await Promise.all([loadModel(), loadInvestments(sube.id)]);
    const month = resolveMonth(request.nextUrl.searchParams.get("ay") ?? undefined, model);
    const yer = subeYeri(sube.id, branches, dil);
    const brut = brutMarjEkranda(sube.id, branches);
    const oran = model.ds.yabanciKdv?.oran ?? null;
    const st = model.settings;
    const bolumAdi: Readonly<Record<string, string>> = pnlSabitMetin(dil).bolum;
    const donemAdi: Readonly<Record<string, string>> = giderMetin(dil).donem;
    const odemeAdi: Readonly<Record<string, string>> = yabanciKitapMetin(dil).odeme;
    const kategori = new Map((model.ds.expenseCategories ?? []).map((c) => [c.id, c.name]));
    const wb = buildYabanciWorkbook({
      sube: sube.name,
      para,
      ay: month,
      ozet: yabanciAySummary(model, month, { base: "" }, para, yer, brut, dil),
      yil: yabanciYilSummary(model, Number(month.slice(0, 4)), { base: "" }, para, yer, brut, dil),
      satis: {
        satirlar: model.monthSales(month).lines.map((l) => ({ ad: l.line.posName, adet: l.line.qty, ciro: l.line.revenue, not: l.line.note ?? null, asilposGun: l.line.asilpos?.days ?? null })),
        komisyon: yabanciKartKomisyonu(model, month),
        not: kdvHaricNotu("satislar", yer, para.birim, oran, false, brut && "ekranda", dil),
      },
      sabit: {
        kalemler: model.fixedOwnInMonth(month).map((f) => ({
          ad: f.name,
          bolum: bolumAdi[f.section] ?? f.section,
          donem: donemAdi[f.period] ?? f.period,
          tutar: f.amount,
          aylik: fixedMonthly(f, st),
          baslangic: f.startMonth ?? null,
          bitis: f.endMonth ?? null,
          not: f.note ?? null,
        })),
        // Yalnız şubenin yatırımları: işletme geneli yatırım Türk lirasıyla (yükleyici zaten şubeninkileri getirir; ikinci bekçi)
        yatirimlar: investments.filter((i) => i.branchId === sube.id).map((i) => ({ ad: i.name, tutar: i.amount, tarih: i.date, not: i.note })),
        not: yabanciKayitNotu("giderler", yer, para.birim, dil),
      },
      harcamalar: {
        satirlar: (model.ds.expenseEntries ?? [])
          .filter((e) => e.date.slice(0, 7) === month && e.branchId === sube.id)
          .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
          .map((e) => ({
            tarih: e.date,
            kategori: kategori.get(e.categoryId) ?? "",
            aciklama: e.description === null ? null : kayitliAciklama(e.description, dil),
            odeme: e.paymentMethod ? (odemeAdi[e.paymentMethod] ?? e.paymentMethod) : null,
            tutar: e.amount,
            not: e.note === null ? null : kayitliNot(e.note, dil),
          })),
        not: yabanciKayitNotu("harcamalar", yer, para.birim, dil),
      },
      now: new Date(),
      marka,
      dil,
    });
    const buffer = await wb.xlsx.writeBuffer();
    return new Response(buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${DOSYA_ONEKI[marka]}-${month}-${sube.id}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("[export] Dışa aktarım dosyası hazırlanamadı", e);
    return new Response("Dışa aktarım dosyası (.xlsx) hazırlanamadı. Sayfayı yenileyip tekrar deneyin; sorun sürerse hata kaydına bakın.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}

async function exportWorkbook(request: NextRequest, scope: BranchScope, marka: EpostaMarkasi): Promise<Response> {
  try {
    const db = getDb();
    const branches = await listBranches();
    const whole = tumuMu(scope);
    const sinirli = await kapsamliKisi();
    // Alanların kapsamı (şube ayrımı parça 6): dosyanın kapsamı içinde kişinin Şube görünümüyle; "Tümü" dosyasında hepsi "Tümü"
    // şube-ayrımı: alan.tedarikciler
    const cariScope = await areaScope("tedarikciler");
    // şube-ayrımı: alan.tutarlilik
    const consistencyScope = await areaScope("tutarlilik");
    const [model, investments, findings, cari] = await Promise.all([
      loadModel(),
      // Yatırımlar dosyanın şubesinin ve işletme genelinin (şube ayrımı; toplam şubeninki, işletme geneli bilgi)
      loadInvestments(scope),
      // Bulgular firmanın (şube sütunu yok): her dosyada hepsi, şube dosyasında "Firma geneli" yazısıyla
      // Şubelerle sınırlı yöneticide okunmaz: bulgunun hangi şubeye ait olduğu yazmaz (docs/ROLLER.md)
      sinirli ? [] : db.select().from(s.findings).orderBy(desc(s.findings.createdAt), desc(s.findings.id)),
      // Tedarikçilere elle girilen borç ve ödemeler ("Cari hareketleri" sekmesi; kayıt yokken sekme yok)
      sinirli && !sinirli.anaIsletme ? [] : loadCariExport(cariScope),
    ]);
    const month = resolveMonth(request.nextUrl.searchParams.get("ay") ?? undefined, model);
    // Tutarlılık sekmesi alanının kipiyle: firma kipinde bütün şubeler, şube kipinde şubenin satışı ve sayımı, alınan
    // yalnız şubeye seçilmiş faturalardan (Tutarlılık sayfası gibi)
    const consistency = whole ? undefined : await consistencyOf(consistencyScope, model, month, branches);
    // İşletme geneli giderler "Yalnız not" kipinde işletme geneli yatırım da dosyada yok (Sabit giderler sayfası gibi)
    const sharedHidden = Boolean(model.ds.sharedCostsHidden);
    const wb = buildWorkbook(model, month, {
      investments: sharedHidden ? investments.filter((i) => i.branchId !== null) : investments,
      findings,
      // Faturanın kalan borcu faturanın kendisinden (Paraşüt'ün kalanı ve panelde sayılan ödemeler; openBalance)
      cari,
      consistency,
      scope: {
        label: isKume(scope) ? kapsamAdi(scope, branches) : branchScopeLabel(scope, branches),
        ...(isKume(scope) ? { kume: true } : {}),
        branch: !whole,
        areas: { tutarlilik: modeOfScope(consistencyScope), tedarikciler: modeOfScope(cariScope), sharedHidden },
      },
      marka,
      branchNames: new Map(branches.map((b) => [b.id, b.name])),
      ...(sinirli ? { sinirli: { isletme: sinirli.anaIsletme } } : {}),
    });
    const buffer = await wb.xlsx.writeBuffer();
    return new Response(buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${DOSYA_ONEKI[marka]}-${month}${whole ? "" : `-${scope}`}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("[export] Dışa aktarım dosyası hazırlanamadı", e);
    return new Response("Dışa aktarım dosyası (.xlsx) hazırlanamadı. Sayfayı yenileyip tekrar deneyin; sorun sürerse hata kaydına bakın.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}

/**
 * Şube dosyasının Tutarlılık sekmesi (Tutarlılık alanı): firma kipinde bütün şubelerin modeli, şube kipinde şubenin
 * modeli ve şubeye seçilmiş faturaların alımı (okunamazsa şubenin modeli, notuyla)
 */
async function consistencyOf(read: BranchScope, model: Awaited<ReturnType<typeof loadModel>>, month: string, branches: Awaited<ReturnType<typeof listBranches>>): Promise<ExportExtras["consistency"]> {
  if (tumuMu(read)) return { model: await loadModel({ scope: read }), label: "Firma geneli", note: "Tutarlılık firma geneli: bütün şubelerin satışı, sayımı ve bütün faturaların alımı." };
  const name = branchScopeLabel(read, branches);
  const own = await loadBranchPurchases(read).catch(() => null);
  if (!own) return { model, label: name, note: "Şubeye seçilmiş faturaların alımı okunamadı; alınan firmanın alım miktarlarından." };
  return {
    model: createModel({ ...model.ds, purchaseQuantities: own.quantities, heldPurchases: own.held }),
    label: name,
    note: `Alınan yalnız ${name} şubesine seçilmiş faturalardan; ${branchPurchaseNote(own.outside[month] ?? { invoices: 0, manual: 0 })}`,
  };
}
