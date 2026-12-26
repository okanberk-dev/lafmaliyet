// "Onaylamadan önce bakın" (docs/MAGAZA-STOK.md) işaretleri konmuş onay isteği: konusu bu bölüm olmayan testler, onay kartını
// okuyup bütün kutuları işaretlemiş yetkili gibi onaylar. Bölümün kendisi: tests/sayim-onay-uyarilari-db.test.ts.

import { eq } from "drizzle-orm";

import { gerekenIsaretler } from "../../src/lib/perakende/onay-noktalari";
import type { SayilmayanlarKarari } from "../../src/lib/perakende/stok-belgesi";
import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";

type Belge = typeof import("../../src/server/perakende/stok-belgesi");

export async function bakilmisOnay(b: Pick<Belge, "farkListesi">, kisi: Parameters<Belge["farkListesi"]>[0], id: number, sayilmayanlar: SayilmayanlarKarari, db: DB) {
  const [x] = await db.select({ sube: s.magazaStokBelgeleri.branchId, surum: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id));
  const { noktalar } = await b.farkListesi(kisi, id, x.sube, {}, db);
  return { sayilmayanlar, surum: x.surum, bakilan: gerekenIsaretler(noktalar, sayilmayanlar) };
}
