// "Onaylamadan önce bakın" (docs/MAGAZA-STOK.md) işaretleri konmuş onay isteği: konusu bu bölüm olmayan testler, onay kartını
// okuyup bütün kutuları işaretlemiş yetkili gibi onaylar. Sayımdan sonra tamamlanan belgeye kasanın kendiliğinden yaptığı yanıtı
// verir. Bölümün kendisi: tests/sayim-onay-uyarilari-db.test.ts, tests/sayim-belgeleri-db.test.ts.

import { eq } from "drizzle-orm";

import { gerekenIsaretler } from "../../src/lib/perakende/onay-noktalari";
import { kasaninYaniti } from "../../src/lib/perakende/sayim-belgeleri";
import type { SayilmayanlarKarari } from "../../src/lib/perakende/stok-belgesi";
import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";

type Belge = typeof import("../../src/server/perakende/stok-belgesi");
type Bolum = typeof import("../../src/server/perakende/bolum-sayimi");
type Kisi = Parameters<Belge["farkListesi"]>[0];

/** Bölüm sayımının yanıtsız belgelerine yanıt: verilmezse kasanın kendiliğinden yaptığı (gelen mal sonradan geldi, çıkan sayıldı) */
export async function bolumBelgeleriniYanitla(bs: Pick<Bolum, "bolumOnayiOku">, kisi: Kisi, id: number, db: DB, yanit: (belge: { id: number; giris: boolean }) => boolean = (x) => kasaninYaniti(x.giris)): Promise<void> {
  const { sayimBelgesiniYanitla } = await import("../../src/server/perakende/sayim-belgeleri");
  // Bir belgenin yanıtı öbürünün sorusunu değiştirebilir: ekran her yanıttan sonra yeniden okunur
  for (;;) {
    const [x] = await db.select({ sube: s.magazaStokBelgeleri.branchId, surum: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id));
    const y = (await bs.bolumOnayiOku(kisi, id, x.sube, db))?.sonraki.find((z) => z.icinde === null);
    if (!y) return;
    await sayimBelgesiniYanitla(kisi, id, { belge: y.id, icinde: yanit(y), surum: x.surum }, db);
  }
}

export async function bakilmisOnay(b: Pick<Belge, "farkListesi">, kisi: Parameters<Belge["farkListesi"]>[0], id: number, sayilmayanlar: SayilmayanlarKarari, db: DB) {
  const [x] = await db.select({ sube: s.magazaStokBelgeleri.branchId, surum: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id));
  let { noktalar } = await b.farkListesi(kisi, id, x.sube, {}, db);
  let surum = x.surum;
  const bekleyen = noktalar?.sonraki?.filter((y) => y.icinde === null) ?? [];
  if (bekleyen.length) {
    // Sunucu modülü testin sahte modüllerinden sonra yüklenir
    const { sayimBelgesiniYanitla } = await import("../../src/server/perakende/sayim-belgeleri");
    for (const y of bekleyen) ({ surum } = await sayimBelgesiniYanitla(kisi, id, { belge: y.id, icinde: kasaninYaniti(y.giris), surum }, db));
    ({ noktalar } = await b.farkListesi(kisi, id, x.sube, {}, db));
  }
  return { sayilmayanlar, surum, bakilan: gerekenIsaretler(noktalar, sayilmayanlar) };
}
