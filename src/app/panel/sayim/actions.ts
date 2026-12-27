"use server";

import { and, asc, eq, inArray, lt, notInArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { stokHata } from "@/lib/stok-hata-metin";
import { zFormBranch } from "@/lib/branches";
import { countItemLogDetail } from "@/lib/count-item";
import { logActivity } from "@/server/actions/log";
import { attempt, UserError, zMonth, zText } from "@/server/actions/util";
import { adminActor } from "@/lib/roles";
import { requireCan } from "@/server/auth/dal";
import { areaScope, formCountBranch, withBranchScope } from "@/server/branch-scope";
import { kafeIsiKapisi } from "@/server/branch-features";
import { listBranches } from "@/server/branches";
import { countItemSchema, createCountItem } from "@/server/data/count-item";
import { baskaIsletmeninSubeleri, lockExtras } from "@/server/data/stock-extras";
import { assertMonthOpen } from "@/server/closed-period";
import { getDb, schema as s } from "@/server/db";
import { ekranAcikOlmali } from "@/server/ekran-tipi";
import { paraKaydiKilidi } from "@/server/para";
import { lockLedgerForCount, staffSealedCountIssue } from "@/server/stok-defteri-muhurlu";

import { countLogDetail, planStaffExtras, planHatasi, staffCountIssue } from "./logic";

const addSchema = countItemSchema.extend({ branchId: zFormBranch });

/**
 * Stok sayımı › "Listeye ekle" (yönetici ve personel): kalemi hemen hammadde olarak açar, onay beklemez. Kurallar ortak
 * çekirdekte (src/server/data/count-item.ts createCountItem; reçete önerisindeki "Yeni malzeme" de onu çağırır):
 * personel yalnız sayımını değiştirebildiği ayda ekler, aynı ad eklenmez, kalem gösterilen aydan itibaren listede,
 * paket fiyatı isteğe bağlı (yazılmazsa 0; ikisinde de "Tahmini"; yazılan fiyat fiyat geçmişinin başlangıcı olur, zam
 * uyarısı onu taban saymaz; yönetici Hammaddeler'den düzeltince başlangıç düzelir). Kalem işletme genelidir; aynı adlı
 * ek kalem uyarısı formun gösterdiği şubenin listesine bakar (`branchId`, formCountBranch). Liste kafelerin ortak
 * listesidir: mağazanın hesabına ve kafesi olmayan sınırlı yöneticiye kapalı (kafeIsiKapisi), şubenin ekranı da açık olmalı.
 */
export async function addCountItem(input: z.input<typeof addSchema>) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await kafeIsiKapisi();
    const { branchId, ...data } = addSchema.parse(input);
    const sube = await formCountBranch(branchId);
    await ekranAcikOlmali("/panel/sayim", sube);
    // Mühürlü stok dönemini kapatan ay (personel): denetim çekirdekte (createCountItem), şube kapsamı `sube`
    const created = await withBranchScope(sube, () => createCountItem(me, data, "sayim"));
    await logActivity(me, "Sayım listesine eklendi", countItemLogDetail({ ...created, countUnit: data.countUnit }));
    refresh();
    return {
      id: created.id,
      name: created.name,
      group: created.group,
      groupKey: created.groupKey,
      existed: created.existed,
      priced: created.packagePrice !== null,
      extraTwin: created.extraTwin ?? null,
      // Yönetici herhangi bir şubede mühürlü olan aya ekledi: uyarı (ST1-6 dilim 6-3a, açık soru 1)
      sealedNote: created.sealedNote ?? null,
    };
  });
}

/**
 * "Listede olmayanlar" kaydı, personel için (yönetici `saveStockExtras` ile fiyatıyla birlikte kaydeder).
 * Personel ad, birim ve miktar yazar; fiyatı görmez, değiştiremez. Kural `planStaffExtras`'ta:
 * kayıtlı satırın yalnızca miktarı değişir, yeni satırın fiyatı aynı kalemin son fiyatından gelir (yoksa 0),
 * fiyatlı satır personelce silinemez. Liste sayım gibi şube başına (docs/SUBE.md): formun gösterdiği şubenin listesi
 * okunur ve yazılır (`branchId`, formCountBranch: gönderim anındaki seçim değil; şubesine kilitli personelde yalnız kendi
 * şubesi). Göndermeyen eski sekmede seçili fiziksel şube ("Tümü" ya da online kanal seçiliyken birden çok kasa açıksa
 * ret). Öbür şubenin kalemi eşlenmez, ezilmez, silinmez (21 Kasım denetimi #19/#24). Stok sayımı kapalı olan şubeye
 * yazılmaz (saveStockCounts gibi); fiyat geçmişi yalnız aynı işletmenin aynı para birimli şubelerinden okunur.
 */
export async function saveStaffStockExtras(month: string, extras: { name: string; unit: string; qty: number }[], base?: string, branchId?: string | null) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz"));
    const m = zMonth.parse(month);
    // Personel bu ayı, geçen ayı yalnız ayın ilk 10 gününde değiştirir (sayim/logic.ts staffCountIssue)
    if (staffCountIssue(me.role, m, undefined, "tr")) throw new UserError(ikiDilde((dil) => staffCountIssue(me.role, m, undefined, dil)!));
    const data = z
      .array(z.object({ name: zText(dilli(stokHata, (m) => m.kalemAdi), 120), unit: zText(dilli(stokHata, (m) => m.birim), 20), qty: z.number().finite().min(0, zMetin(stokHata, (m) => m.miktarNegatifOlamaz)) }))
      .max(100)
      .parse(extras);
    const b = z.string().max(20_000).optional().parse(base);
    const sube = await formCountBranch(zFormBranch.parse(branchId));
    return withBranchScope(sube, async () => {
      const db = getDb();
      const buSube = and(eq(s.stockExtras.month, m), eq(s.stockExtras.branchId, sube));
      // Formun şubesinde ekran kapalıysa yazılmaz (saveStockCounts gibi)
      await ekranAcikOlmali("/panel/sayim", sube);
      // Yeni kalemin fiyatı: Stok değeri alanının şube kipinde önce sayılan şubenin geçmişinden (şube ayrımı parça 5),
      // firma kipinde (alan "Tümü" döner) bütün şubelerin son fiyatı
      // şube-ayrımı: alan.stok_degeri
      const prefer = (await areaScope("stok_degeri")) === sube ? sube : null;
      const { saved, changed } = await db.transaction(async (tx) => {
        // Şubenin defter kilidi, paylaşımlı (ST1-6 dilim 6-3a; saveStockCounts gibi): işlemin ilk ifadesi
        await lockLedgerForCount(tx, [sube]);
        // Yeni kalem son fiyatı alır, şubenin para kaydı olur: şube satırı kilitli (K-05; personelin yolu kapıya girmez)
        await paraKaydiKilidi(tx, null, sube);
        // Kapalı aya yazılmaz (L7); kilit yazımla aynı işlemde
        await assertMonthOpen(tx, m);
        // Mühürlü stok dönemini kapatan ayın ek kalemleri de sayımdır: personel değiştiremez (ST1-6 dilim 2a, plan §10.1);
        // defter kilidinden sonra
        const sealedIssue = await staffSealedCountIssue(tx, me.role, m, sube);
        if (sealedIssue) throw new UserError(sealedIssue);
        // Aynı anda tek kayıt; formun gördüğü liste değiştiyse yazılmaz (yöneticinin kaydıyla aynı kapı)
        const existing = await lockExtras(tx, m, sube, b);
        // Fiyat geçmişi işletmenin bütün şubelerinden (kafeler); şube kipinde şubenin kendi son fiyatı önce, yoksa öbür şubenin.
        // İş türü ya da para birimi başka olan şubenin fiyatı taşınmaz
        const history = await tx
          .select()
          .from(s.stockExtras)
          .where(and(lt(s.stockExtras.month, m), notInArray(s.stockExtras.branchId, baskaIsletmeninSubeleri(tx, sube))));
        const res = planStaffExtras(existing, data, history, prefer, "tr");
        if (!res.ok) throw new UserError(ikiDilde((dil) => planHatasi(planStaffExtras(existing, data, history, prefer, dil))));
        const { updates, deletes, inserts } = res.plan;
        for (const u of updates) await tx.update(s.stockExtras).set({ qty: u.qty }).where(and(eq(s.stockExtras.id, u.id), buSube));
        if (deletes.length) await tx.delete(s.stockExtras).where(and(buSube, inArray(s.stockExtras.id, deletes)));
        if (inserts.length) {
          // Ay satırı da sayımın şubesinin (şubesiz yazılsaydı Marina'nın sayımı Tuzla'ya ay açardı)
          await tx.insert(s.months).values({ month: m, branchId: sube }).onConflictDoNothing();
          await tx.insert(s.stockExtras).values(inserts.map((x) => ({ ...x, month: m, branchId: sube })));
        }
        const rows = await tx.select().from(s.stockExtras).where(buSube).orderBy(asc(s.stockExtras.id));
        return { saved: rows, changed: updates.length + deletes.length + inserts.length };
      });
      // "N kalem" değişen satır sayısıdır (yöneticinin geç kayıt uyarısı bunu toplar; listenin tamamı değil). Değişiklik
      // yoksa kayıt yazılmaz
      if (changed) await logActivity(me, "Sayım ek kalemleri", countLogDetail(m, `${changed} kalem`, (await listBranches()).find((b) => b.id === sube)?.name ?? sube));
      refresh();
      return saved.map((e) => ({ name: e.name, unit: e.unit, qty: e.qty, priced: e.unitPrice > 0 }));
    });
  });
}
