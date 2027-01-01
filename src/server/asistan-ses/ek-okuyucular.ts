import "server-only";

import { and, gte, lte } from "drizzle-orm";

import { isAsilposDay } from "@/lib/asilpos/switch";
import { ALL_BRANCHES, branchScopeLabel, isKume, kapsamIcerir, kapsamKasalari, kumeOrtak, mcpBranchScope, tillBranches, tumuMu } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { sesAyOzeti, sesYabanciAyOzeti } from "@/lib/kisisel-ucret";
import { countGroupName } from "@/lib/ingredient-lists";
import { costIncomplete, pctNum, ToolInputError } from "@/lib/mcp/answers/common";
import { monthSummary } from "@/lib/mcp/answers/month";
import { yabanciAySummary } from "@/lib/mcp/answers/yabanci-ay";
import { kapsamParasi } from "@/lib/para";
import { ALT_BIRIM } from "@/lib/perakende/katalog";
import { subeYeri, yabanciParada } from "@/lib/yabanci-rapor";
import { switchDayFor } from "@/lib/pos/tills";
import { todayTR } from "@/lib/reminders";
import { isTuruOf } from "@/lib/sube-tipi";
import { logActivity } from "@/server/actions/log";
import { runViaAsistanSes } from "@/server/activity-via";
import { assistantReads } from "@/server/assistant-reads";
import { currentBranchScope, withBranchScope, withBranchView } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadPanelBranchProductPrices } from "@/server/data/branch-prices";
import { cashReportsBetween } from "@/server/data/cash-reports";
import { loadModel } from "@/server/data/dataset";
import { leakReportOf } from "@/server/data/kacak";
import { kisiyeBagliHatirlaticilar } from "@/server/data/kisiye-bagli-hatirlatici";
import { countPendingRequests, oneriYokSubesi } from "@/server/data/recipe-requests";
import { loadLedgerView } from "@/server/data/stok-defteri";
import { wasteEntriesBetween } from "@/server/data/waste";
import { getDb, schema as s } from "@/server/db";
import { bekleyenFiyatOnerisiSayisi, fiyatOnerisiYaz, GUNLUK_ONERI_SINIRI } from "@/server/fiyat-onerileri";
import { invoiceScopeWhere } from "@/server/invoice-scope";
import { kiskac } from "@/server/kapsam-kosulu";
import { loadUpcoming } from "@/server/notify/digest";
import { loadSwitchDays } from "@/server/pos/tills";
import { loadSpecialDays } from "@/server/special-days";
import { magazaKacakOku } from "@/server/perakende/kacak";
import { pendingByKindInScope } from "@/server/staff-requests/branch";

import type { AsistanKanali } from "./belirtec";
import { miktaraGoreKacak, type EkOkuyucular } from "./ek-araclar";
import { sesCiktisi, subeGorunumu, type SesKullanici } from "./kapi";
import { sesAraciMi } from "./matris";

/*
 * PEL-4 araçlarının (src/server/asistan-ses/ek-araclar.ts) gerçek okuyucuları: panelin MEVCUT okuma işlevleri, ince
 * sarmalayıcıyla. Kapı okumayı kişinin şube kapsamıyla çalıştırır (withBranchScope): `currentBranchScope()` burada o
 * kapsamı verir (müdürde kendi şubesi). Yeni hesap yok; okuyucular serbest metni (not, açıklama, başlık), kişi adını ve
 * kişisel ücreti araca hiç vermez:
 * - gelir-gider: maliyet modeli + ayın özeti, bu kanalın dar biçimiyle (sesAyOzeti); yabancı para birimli şubede (PN08)
 *   Genel bakış ve Gelir-gider'in yabancı rakamları (yabanciAySummary: kayıtlı giderlerle kâr, mal maliyeti yok);
 * - faturalar: faturalar tablosu, faturanın şube kuralıyla (invoiceScopeWhere; şube seçiliyken yalnız şubenin kendi
 *   faturaları), açıklama ve not okunmaz;
 * - reçete ve fiyat: maliyet modeli (computeProduct), şubenin geçerli fiyatı (loadPanelBranchProductPrices);
 * - kaçak: Raporlar › Kaçak'ın gövdesi (leakReportOf; rol denetimi kapıda); yabancı para birimli şubede tutarlar okunmaz
 *   (kalemin tutarı hammaddenin ana para birimindeki fiyatıyla), yalnız miktarlar; kalemler raporun bütün satırlarından
 *   miktara göre seçilir ve sıralanır (miktaraGoreKacak); mağazada kafe yolu okunmaz, mağazanın raporu okunur (PN13;
 *   magazaKacakOku): ürünlerin adet farkı miktara göre, tutar şubenin para biriminde yalnız yöneticiye;
 * - eldeki stok: Stok defteri (loadLedgerView), "Tümü"de fiziksel şube başına;
 * - zayi: zayi / ikram kayıtları (wasteEntriesBetween), giren kişi, gerekçe ve not okunmaz;
 * - onaylar: Bugün'ün Onaylar satırının sayımı (pendingByKindInScope), reçete önerileri ve fiyat önerileri;
 * - hatırlatıcılar: Ödemeler'in listesi (loadUpcoming), yalnız hatırlatıcı satırları; müdürde ve yabancı para birimli
 *   şubenin kapsamında yalnız şubenin kendi hatırlatıcıları (işletme geneli olanlar ana para birimindedir; yabancı kapsamı
 *   araca söyler: Ödemeler orada kapalı, bağlantı yok); bir kişiye ödenenin (kisiyeBagliHatirlaticilar) adı ve tutarı yok;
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
      // "hepsi" şubelerle sınırlı yöneticide kendi şubeleridir (kıskaç); tek şubelik kapsam genişlemez
      const hedef = kiskac(picked.scope);
      if (!tumuMu(current) && hedef !== current) throw new ToolInputError(`Bu konuşmada yalnız ${branchScopeLabel(current, branches)} okunabilir`);
      // İkinci para kilidi (P6): kapı adın tutabileceği şubeleri zaten sordu; burada aracın kendi çözücüsünün bulduğu şube
      // yeniden sorulur (çözücüler ayrışsa da tutar taşıyan araç yabancı para birimli şubeyi okumaz)
      const kapali = arac && sesAraciMi(arac) ? yabanciKapsamKapali(sesCiktisi(arac), hedef, branches) : null;
      if (kapali) throw new ToolInputError(kapali);
      if (tumuMu(hedef)) return withBranchScope(hedef, fn);
      // Tek şubelik okumada bütün alanlar şube kipinde (kapının kuralı: "firma" tercihi okumayı öteki şubelere açmaz)
      return withBranchView(subeGorunumu({} as Parameters<typeof subeGorunumu>[0], hedef), () => withBranchScope(hedef, fn));
    },

    aylar: async (aylar, ctx) => {
      const [model, scope, branches] = await Promise.all([loadModel(), currentBranchScope(), listBranches()]);
      const para = kapsamParasi(scope, branches);
      if (yabanciParada(para.birim)) {
        const yer = subeYeri(scope, branches);
        return aylar.map((ay) => {
          const ozet = yabanciAySummary(model, ay, ctx, para, yer);
          const o = sesYabanciAyOzeti(ozet);
          // Ülkenin KDV oranı bilinmiyorsa KDV hariç ciro ve kâr null; aracın bilgisi bunu söyler
          return {
            ay: o.ay,
            ayAdi: o.ayAdi,
            ciroKdvHaric: o.ciroKdvHaric,
            malMaliyeti: o.malMaliyeti,
            toplamGider: o.toplamGider,
            kar: o.kar,
            kayitliGiderlerle: true as const,
            ...(ozet.kdvOrani === null ? { kdvOraniBilinmiyor: true as const } : {}),
          };
        });
      }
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
      const [model, subeFiyati] = await Promise.all([loadModel(), tumuMu(scope) ? Promise.resolve(new Map<number, number>()) : loadPanelBranchProductPrices(scope).catch(() => new Map<number, number>())]);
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
      const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
      // Mağaza şubesi (PN13): kafenin kaçak yolu (hammadde sayımı, reçete) mağazada boştur ve "bu ay sayılmamış" derdi; okunmaz.
      // Mağazanın raporu Raporlar › Kaçak'ın mağaza gövdesi (magazaKacakOku): ayın onaylı sayımlarının kasanın beklenen
      // stoğuyla farkı, Sıfırla / Değiştirme kuralı orada. Tutar şubenin para biriminde, alt birimden ana birime; yalnız
      // yöneticiye (KP-56 S5; araç zaten "yonetim", bu ikinci kilit)
      const magaza = tumuMu(scope) ? undefined : branches.find((b) => b.id === scope && isTuruOf(b.businessType) === "perakende");
      if (magaza) {
        const v = await magazaKacakOku(magaza.id, ay ?? null, now);
        // yönetici-kapsamı: sube müdüre tutar yok; mağaza kapsamın şubesi (kütük ve kıskaç)
        const tutarli = k.role === "admin";
        const ana = (x: number | null) => (tutarli && x !== null ? x / ALT_BIRIM : null);
        const r = v.rapor;
        return {
          ay: v.ay,
          durum: v.durum,
          sube: v.subeAdi,
          magaza: true as const,
          rapor: null,
          magazaRaporu: r
            ? {
                sayimSayisi: r.sayimSayisi,
                kacakToplam: ana(r.kacakToplam),
                fazlaToplam: ana(r.fazlaToplam),
                net: ana(r.net),
                ...miktaraGoreKacak(r.satirlar.map((l) => ({ malzeme: l.ad, fark: l.fark, birim: "adet", tutar: ana(l.deger), ...(l.sifirlandi ? { sifirlandi: true as const } : {}) }))),
                sayilmayan: r.sayilmayan,
                rapordisi: r.kasadaYok + r.reddedilen + r.farkBilinmiyor,
                maliyetsiz: r.maliyetsiz.length,
              }
            : null,
        };
      }
      const d = await leakReportOf(ay ?? null, now);
      // Yabancı para birimli şube (PN08): kalemin tutarı hammaddenin ana para birimindeki fiyatıyla; okunmaz. Kalemlerin
      // seçimi ve sırası da o fiyatla bulunur (raporun leaks ve surplus listeleri, fiyatsız kalem yok): bu şubede raporun
      // bütün satırlarından miktara göre (miktaraGoreKacak). Türkiye yolu raporun listelerini okur, src/lib/kacak.ts değişmedi
      const tutarsiz = yabanciParada(kapsamParasi(scope, branches).birim);
      const kalem = (l: { name: string; diff: number; unit: string; factor: number; value: number | null }) => ({ malzeme: l.name, fark: l.factor ? l.diff / l.factor : l.diff, birim: l.unit, tutar: tutarsiz ? null : l.value });
      return {
        ay: d.month,
        durum: d.state,
        sube: d.branchName,
        ...(d.state === "sube-sec" ? { subeler: (d.tills ?? []).map((t) => t.name) } : {}),
        ...(tutarsiz ? { tutarsiz: true as const } : {}),
        rapor: d.report
          ? {
              kacakToplam: tutarsiz ? null : d.report.leakTotal,
              fazlaToplam: tutarsiz ? null : d.report.surplusTotal,
              net: tutarsiz ? null : d.report.net,
              ...(tutarsiz ? miktaraGoreKacak(d.report.lines.map(kalem)) : { kacanlar: d.report.leaks.map(kalem), fazlalar: d.report.surplus.map(kalem) }),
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
      const list = tillBranches(branches).filter((b) => kapsamIcerir(scope, b.id));
      return Promise.all(
        list.map(async (b) => {
          const v = await loadLedgerView(b.id, now);
          if (!v.current || !v.through) return { sube: b.name, gun: null, satirlar: [] };
          return { sube: b.name, gun: v.through, satirlar: v.lines.map((l) => ({ malzeme: l.name, grup: countGroupName(v.countGroups, l.group), miktar: l.countQty, birim: l.countUnit })) };
        }),
      );
    },

    // Kaydı giren, gerekçe ve not okunmaz
    zayi: async (from, to) => (await wasteEntriesBetween(from, to)).map((r) => ({ gun: r.date, tur: r.kind, ad: r.name, miktar: r.qty, birim: r.unit })),

    bekleyenOnaylar: async (now) => {
      const scope = await currentBranchScope();
      // yönetici-kapsamı: sube müdüre reçete ve fiyat önerisi yok; sayımlar kapsamla kıskaçlı
      const yonetici = k.role === "admin";
      const [personel, recete, fiyat] = await Promise.all([pendingByKindInScope(getDb(), scope, now), yonetici ? countPendingRequests(scope) : 0, yonetici && !(await oneriYokSubesi(scope)) ? bekleyenFiyatOnerisiSayisi(getDb(), scope) : 0]);
      return { personel: personel.map((x) => ({ kind: x.kind, count: x.count, oldestAt: x.oldestAt.toISOString() })), recete, fiyat };
    },

    hatirlaticilar: async (now) => {
      const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
      // Müdür yalnız şubesinin hatırlatıcıları (işletme geneli olanlar listede değil); yönetici kapsamın hepsi. Yabancı para
      // birimli şubede (PN08) işletme geneli hatırlatıcı okunmaz: tutarı ana para birimindedir (P4 sharedShownFor)
      const yabanci = yabanciParada(kapsamParasi(scope, branches).birim);
      // yönetici-kapsamı: isletme şubesiz hatırlatıcı sorguda kıskaçlı: sınırlı yöneticiye yalnız işletme geneli de onunsa
      const up = await loadUpcoming(todayTR(now), { branch: scope, shared: !yabanci && (tumuMu(scope) || k.role === "admin") });
      // Bir kişiye ödenenin adı ve tutarı araca hiç verilmez (kişi başı ücret verisi ElevenLabs'e gitmez)
      const kisiye = new Set((await kisiyeBagliHatirlaticilar(up.reminders)).map((r) => r.id));
      const liste = up.items
        .filter((i) => i.source === "reminder")
        .map((i) => ({ tur: i.kind, vade: i.dueDate, durum: i.status, ...(kisiye.has(i.sourceId) ? { ad: "", tutar: null, kisiye: true as const } : { ad: i.title, tutar: i.amount }) }));
      // Yabancı para birimli şubede Ödemeler ekranı kapalı (işletme geneli, "para"): araç bağlantı vermez
      return yabanci ? { liste, yabanci: true as const } : { liste };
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
      // Küme belirteci kayda yazılmaz: işletme geneli de onunsa "Tümü" önerisi işletme genelidir, değilse öneri tek şubenindir
      if (isKume(scope) && !kumeOrtak(scope)) return { ok: false, mesaj: "Fiyat önerisi bu hesapta tek şube için yazılır: kullanıcıya hangi şube için yazılacağını sor." };
      const genel = tumuMu(scope);
      const r = await fiyatOnerisiYaz(getDb(), { productId: g.productId, kapsam: genel ? ALL_BRANCHES : scope, oneri: g.oneri, mevcutFiyat: g.mevcutFiyat, gerekce: g.gerekce, kanal, userId: k.id, userName: k.name }, now);
      if (!r.ok) return { ok: false, mesaj: `Bugün en çok ${GUNLUK_ONERI_SINIRI} farklı ürüne fiyat önerisi yazılabilir; yarın yeniden deneyin ya da Onaylar'daki önerileri gözden geçirin.` };
      await runViaAsistanSes(kanal, () =>
        logActivity({ id: k.id, name: k.name }, "Asistan fiyat önerisi", `${g.urun}: ${g.mevcutFiyat} → ${g.oneri} TL${r.guncellendi ? " (bekleyen öneri güncellendi)" : ""}`, { branchId: genel ? null : scope }),
      );
      return { ok: true, guncellendi: r.guncellendi };
    },
  };
}
