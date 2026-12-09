import "server-only";

import { and, gte, lte } from "drizzle-orm";

import { isAsilposDay } from "@/lib/asilpos/switch";
import { ALL_BRANCHES, branchScopeLabel, kapsamKasalari, mcpBranchScope, tillBranches } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { sesAyOzeti } from "@/lib/kisisel-ucret";
import { costIncomplete, pctNum, ToolInputError } from "@/lib/mcp/answers/common";
import { monthSummary } from "@/lib/mcp/answers/month";
import { switchDayFor } from "@/lib/pos/tills";
import { todayTR } from "@/lib/reminders";
import { logActivity } from "@/server/actions/log";
import { runViaAsistanSes } from "@/server/activity-via";
import { assistantReads } from "@/server/assistant-reads";
import { currentBranchScope, withBranchScope, withBranchView } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadPanelBranchProductPrices } from "@/server/data/branch-prices";
import { cashReportsBetween } from "@/server/data/cash-reports";
import { loadModel } from "@/server/data/dataset";
import { leakReportOf } from "@/server/data/kacak";
import { countPendingRequests } from "@/server/data/recipe-requests";
import { loadLedgerView } from "@/server/data/stok-defteri";
import { wasteEntriesBetween } from "@/server/data/waste";
import { getDb, schema as s } from "@/server/db";
import { bekleyenFiyatOnerisiSayisi, fiyatOnerisiYaz, GUNLUK_ONERI_SINIRI } from "@/server/fiyat-onerileri";
import { invoiceScopeWhere } from "@/server/invoice-scope";
import { loadUpcoming } from "@/server/notify/digest";
import { loadSwitchDays } from "@/server/pos/tills";
import { loadSpecialDays } from "@/server/special-days";
import { pendingByKindInScope } from "@/server/staff-requests/branch";

import type { AsistanKanali } from "./belirtec";
import type { EkOkuyucular } from "./ek-araclar";
import { sesCiktisi, subeGorunumu, type SesKullanici } from "./kapi";
import { sesAraciMi } from "./matris";

/*
 * PEL-4 araçlarının (src/server/asistan-ses/ek-araclar.ts) gerçek okuyucuları: panelin MEVCUT okuma işlevleri, ince
 * sarmalayıcıyla. Kapı okumayı kişinin şube kapsamıyla çalıştırır (withBranchScope): `currentBranchScope()` burada o
 * kapsamı verir (müdürde kendi şubesi). Yeni hesap yok; okuyucular serbest metni (not, açıklama, başlık), kişi adını ve
 * kişisel ücreti araca hiç vermez:
 * - gelir-gider: maliyet modeli + ayın özeti, bu kanalın dar biçimiyle (sesAyOzeti);
 * - faturalar: faturalar tablosu, faturanın şube kuralıyla (invoiceScopeWhere; şube seçiliyken yalnız şubenin kendi
 *   faturaları), açıklama ve not okunmaz;
 * - reçete ve fiyat: maliyet modeli (computeProduct), şubenin geçerli fiyatı (loadPanelBranchProductPrices);
 * - kaçak: Raporlar › Kaçak'ın gövdesi (leakReportOf; rol denetimi kapıda);
 * - eldeki stok: Stok defteri (loadLedgerView), "Tümü"de fiziksel şube başına;
 * - zayi: zayi / ikram kayıtları (wasteEntriesBetween), giren kişi, gerekçe ve not okunmaz;
 * - onaylar: Bugün'ün Onaylar satırının sayımı (pendingByKindInScope), reçete önerileri ve fiyat önerileri;
 * - hatırlatıcılar: Ödemeler'in listesi (loadUpcoming), yalnız hatırlatıcı satırları; müdürde yalnız şubesininkiler;
 * - özel günler: Özel günler ekranının okuması (loadSpecialDays), başlık ve not okunmaz;
 * - neden düştü: kasa raporları (cashReportsBetween) ve AsilPOS'un gün gün ürün satışı (panel asistanının okuyucusu,
 *   geçiş gününden sonraki günler).
 * Fiyat önerisi yalnız fiyat_onerileri'ne yazar (src/server/fiyat-onerileri.ts) ve İşlem geçmişi'ne "Asistan fiyat
 * önerisi" satırı düşer; ürünün fiyatına dokunmaz.
 */

export function ekOkuyucular(k: SesKullanici, kanal: AsistanKanali): EkOkuyucular {
  return {
    rol: () => k.role,

    // "Tümü" kapsamında verilen şube (Claude bağlantısının çözücüsüyle); daraltılmış kapsam genişlemez
    kapsamla: async (sube, fn, arac) => {
      if (sube === undefined) return fn();
      const [branches, current] = await Promise.all([listBranches(), currentBranchScope()]);
      const picked = mcpBranchScope(sube, branches);
      if ("error" in picked) throw new ToolInputError(picked.error);
      if (current !== ALL_BRANCHES && picked.scope !== current) throw new ToolInputError(`Bu konuşmada yalnız ${branchScopeLabel(current, branches)} okunabilir`);
      // İkinci para kilidi (P6): kapı adın tutabileceği şubeleri zaten sordu; burada aracın kendi çözücüsünün bulduğu şube
      // yeniden sorulur (çözücüler ayrışsa da tutar taşıyan araç yabancı para birimli şubeyi okumaz)
      const kapali = arac && sesAraciMi(arac) ? yabanciKapsamKapali(sesCiktisi(arac), picked.scope, branches) : null;
      if (kapali) throw new ToolInputError(kapali);
      if (picked.scope === ALL_BRANCHES) return withBranchScope(picked.scope, fn);
      // Tek şubelik okumada bütün alanlar şube kipinde (kapının kuralı: "firma" tercihi okumayı öteki şubelere açmaz)
      return withBranchView(subeGorunumu({} as Parameters<typeof subeGorunumu>[0], picked.scope), () => withBranchScope(picked.scope, fn));
    },

    aylar: async (aylar, ctx) => {
      const model = await loadModel();
      return aylar.map((ay) => {
        const o = sesAyOzeti(monthSummary(model, ay, ctx));
        return { ay: o.ay, ayAdi: o.ayAdi, ciroKdvHaric: o.ciroKdvHaric, malMaliyeti: o.malMaliyeti, toplamGider: o.toplamGider, kar: o.kar };
      });
    },

    faturalar: async (from, to) => {
      const scope = await currentBranchScope();
      const t = s.invoices;
      const rows = await getDb()
        .select({ tarih: t.date, tedarikci: t.supplier, tutar: t.payable, odenmedi: t.unpaid, vade: t.dueDate, kaynak: t.source })
        .from(t)
        .where(and(gte(t.date, from), lte(t.date, to), invoiceScopeWhere(scope, false)))
        .limit(2000);
      return rows;
    },

    urunler: async () => {
      const scope = await currentBranchScope();
      const [model, subeFiyati] = await Promise.all([loadModel(), scope === ALL_BRANCHES ? Promise.resolve(new Map<number, number>()) : loadPanelBranchProductPrices(scope).catch(() => new Map<number, number>())]);
      return model.activeProducts.map((p) => {
        const known = p.status !== "Reçete yok";
        return {
          id: p.product.id,
          ad: p.product.name,
          boy: p.product.size,
          kategori: p.category?.name ?? null,
          fiyat: p.price,
          subeFiyati: subeFiyati.get(p.product.id) ?? null,
          birimMaliyet: known ? p.cost : null,
          maliyetOraniYuzde: known ? pctNum(p.costRatio) : null,
          maliyetEksik: costIncomplete(p),
          kalemler: p.lines.map((l) => ({ hammadde: l.ingredient?.name ?? "?", miktar: l.qty, birim: l.ingredient?.unit ?? "", maliyet: l.total })),
        };
      });
    },

    kacak: async (ay, now) => {
      const d = await leakReportOf(ay ?? null, now);
      const kalem = (l: { name: string; diff: number; unit: string; factor: number; value: number | null }) => ({ malzeme: l.name, fark: l.factor ? l.diff / l.factor : l.diff, birim: l.unit, tutar: l.value });
      return {
        ay: d.month,
        durum: d.state,
        sube: d.branchName,
        ...(d.state === "sube-sec" ? { subeler: (d.tills ?? []).map((t) => t.name) } : {}),
        rapor: d.report
          ? {
              kacakToplam: d.report.leakTotal,
              fazlaToplam: d.report.surplusTotal,
              net: d.report.net,
              kacanlar: d.report.leaks.map(kalem),
              fazlalar: d.report.surplus.map(kalem),
              sayilmayan: d.report.notCounted,
              tahminsiz: d.report.noEstimate,
              eksikGun: d.report.missingDays.length,
            }
          : null,
      };
    },

    eldekiStok: async (now) => {
      const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
      // para-kapsamı: eldeki stok miktardır, tutar yok (hammadde_stok parasiz): "Tümü"de bütün fiziksel şubeler (vardiya gibi)
      const list = tillBranches(branches).filter((b) => scope === ALL_BRANCHES || b.id === scope);
      return Promise.all(
        list.map(async (b) => {
          const v = await loadLedgerView(b.id, now);
          if (!v.current || !v.through) return { sube: b.name, gun: null, satirlar: [] };
          return { sube: b.name, gun: v.through, satirlar: v.lines.map((l) => ({ malzeme: l.name, grup: l.group, miktar: l.countQty, birim: l.countUnit })) };
        }),
      );
    },

    // Kaydı giren, gerekçe ve not okunmaz
    zayi: async (from, to) => (await wasteEntriesBetween(from, to)).map((r) => ({ gun: r.date, tur: r.kind, ad: r.name, miktar: r.qty, birim: r.unit })),

    bekleyenOnaylar: async (now) => {
      const scope = await currentBranchScope();
      const yonetici = k.role === "admin";
      const [personel, recete, fiyat] = await Promise.all([pendingByKindInScope(getDb(), scope, now), yonetici ? countPendingRequests(scope) : 0, yonetici ? bekleyenFiyatOnerisiSayisi(getDb(), scope) : 0]);
      return { personel: personel.map((x) => ({ kind: x.kind, count: x.count, oldestAt: x.oldestAt.toISOString() })), recete, fiyat };
    },

    hatirlaticilar: async (now) => {
      const scope = await currentBranchScope();
      // Müdür yalnız şubesinin hatırlatıcıları (işletme geneli olanlar listede değil); yönetici kapsamın hepsi
      const up = await loadUpcoming(todayTR(now), { branch: scope, shared: scope === ALL_BRANCHES || k.role === "admin" });
      return up.items.filter((i) => i.source === "reminder").map((i) => ({ tur: i.kind, ad: i.title, tutar: i.amount, vade: i.dueDate, durum: i.status }));
    },

    ozelGunler: async (now) => {
      const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
      const adOf = new Map(branches.map((b) => [b.id, b.name]));
      // Başlık ve not okunmaz (kişinin yazdığı metin)
      return (await loadSpecialDays(businessDate(now), scope)).map((d) => ({ baslangic: d.dateFrom, bitis: d.dateTo, tur: d.kind, etki: d.effect, sube: d.branchId ? (adOf.get(d.branchId) ?? d.branchId) : null }));
    },

    kasaGunleri: async (from, to) => {
      const [rows, branches] = await Promise.all([cashReportsBetween(from, to), listBranches()]);
      const adOf = new Map(branches.map((b) => [b.id, b.name]));
      return rows.map((r) => ({ gun: r.date, sube: adOf.get(r.branchId) ?? r.branchId, zToplam: r.zTotal, fis: r.receipts, nakit: r.cash, kart: r.card, yemekKarti: r.mealCard, online: r.online, diger: r.other }));
    },

    // Panel asistanının gunluk_satislar kuralı: yalnız kasası AsilPOS'a geçmiş şubeler ve geçiş gününden sonraki günler
    // (öncesindeki deneme satırları sayılmaz). Kapsama hangi günlerin girdiğini hesap (nedenDustuHesapla) kasa günleriyle denetler
    urunSatislari: async (from, to) => {
      const [scope, branches, switchDays] = await Promise.all([currentBranchScope(), listBranches(), loadSwitchDays()]);
      // Ürün cirosu: "Tümü"de yalnız ana para birimindeki kasalar (P4, kapsamKasalari), tek şubede o şube
      const asilpos = kapsamKasalari(scope, branches)
        .map((b) => ({ b, sw: switchDayFor(switchDays, b.id) }))
        .filter((x): x is { b: (typeof x)["b"]; sw: string } => x.sw !== null);
      if (!asilpos.length) return null;
      const satislar = (
        await Promise.all(
          asilpos.map(async ({ b, sw }) => {
            if (sw > to) return [];
            const rows = await assistantReads.dailySales(from < sw ? sw : from, to, b.id);
            return rows.filter((r) => !r.isService && isAsilposDay(r.date, sw)).map((r) => ({ gun: r.date, sube: b.name, urun: r.name, ciro: r.revenue }));
          }),
        )
      ).flat();
      return { subeler: asilpos.map((x) => x.b.name), satislar };
    },

    fiyatOnerisiYaz: async (g, now) => {
      const scope = await currentBranchScope();
      const r = await fiyatOnerisiYaz(getDb(), { productId: g.productId, kapsam: scope, oneri: g.oneri, mevcutFiyat: g.mevcutFiyat, gerekce: g.gerekce, kanal, userId: k.id, userName: k.name }, now);
      if (!r.ok) return { ok: false, mesaj: `Bugün en çok ${GUNLUK_ONERI_SINIRI} farklı ürüne fiyat önerisi yazılabilir; yarın yeniden deneyin ya da Onaylar'daki önerileri gözden geçirin.` };
      await runViaAsistanSes(kanal, () =>
        logActivity({ id: k.id, name: k.name }, "Asistan fiyat önerisi", `${g.urun}: ${g.mevcutFiyat} → ${g.oneri} TL${r.guncellendi ? " (bekleyen öneri güncellendi)" : ""}`, { branchId: scope === ALL_BRANCHES ? null : scope }),
      );
      return { ok: true, guncellendi: r.guncellendi };
    },
  };
}
