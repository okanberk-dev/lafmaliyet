// G2'nin tek seferlik temizliği (docs/planlar/DEVAM.md › G2). SAHİBİN ONAYI OLMADAN --uygula İLE ÇALIŞTIRILMAZ.
// Kasası "Kasa açılışı" ile kurulu (kasa kaydı `durum: "kurulu"`, `yol: "acilis"`) şubelerin bekleyen kurulum kodlarını
// (kullanılmamış, iptal edilmemiş) iptal eder: G2'den önce kasa açılışı bekleyen kodları iptal etmiyordu ve yerine geçirme
// kodu aynı kasaya bağlandığında kasa kaydının saati güncellenmediği için böyle bir kod hâlâ geçebilir. Kullanılmış kodlara,
// kasa anahtarına ve kasa kaydına dokunmaz; çalışan kasa etkilenmez. Kodlar 14 günde kendiliğinden de düşer.
// Varsayılan KURU ÇALIŞMA: şube başına bekleyen kodları (oluşturulma ve bitiş saati, kasa kaydının saati) yazar, veritabanına
// dokunmaz; yalnız --uygula ile tek işlemde iptal eder ve işlem geçmişine şube başına bir satır yazar. Sır yazılmaz.
//
// Kullanım:
//   DATABASE_URL=postgres://… npx tsx scripts/g2-kurulum-kodu-iptal.ts            -> kuru çalışma
//   DATABASE_URL=postgres://… npx tsx scripts/g2-kurulum-kodu-iptal.ts --uygula   -> iptal eder

import { and, eq, gt, inArray, isNull } from "drizzle-orm";

import { kasaKaydi, type KasaKaydi } from "../src/lib/asilpos/kasa-acilis";
import { databaseTarget, databaseUrl } from "../src/lib/backup/format";
import { createDb, type DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

/** src/server/asilpos/kasa-durumu.ts KASA_KAYDI_PREFIX (o modül "server-only": Next dışında yüklenmez) */
const KASA_KAYDI_PREFIX = "asilpos.kasa:";

const USAGE = "Kullanım: DATABASE_URL=postgres://… npx tsx scripts/g2-kurulum-kodu-iptal.ts [--uygula]";

/** İşlem geçmişinin satırı */
export const G2_IPTAL_KAYDI = "Bekleyen kurulum kodları iptal edildi (G2, komut satırı)";

export interface G2IptalSonucu {
  yazildi: boolean;
  /** Şube kimliği → iptal edilen (kuru çalışmada edilecek) kod sayısı */
  subeler: Map<string, number>;
}

export async function g2KurulumKodlariniIptalEt(db: DB, o: { uygula: boolean; log?: (line: string) => void; now?: Date }): Promise<G2IptalSonucu> {
  const log = o.log ?? (() => {});
  const now = o.now ?? new Date();
  return db.transaction(async (tx) => {
    const bekleyen = await tx
      .select({ id: s.asilposInstalls.id, branchId: s.asilposInstalls.branchId, name: s.branches.name, createdAt: s.asilposInstalls.createdAt, expiresAt: s.asilposInstalls.expiresAt })
      .from(s.asilposInstalls)
      .innerJoin(s.branches, eq(s.branches.id, s.asilposInstalls.branchId))
      .where(and(isNull(s.asilposInstalls.usedAt), isNull(s.asilposInstalls.revokedAt), gt(s.asilposInstalls.expiresAt, now)))
      .for("update", { of: s.asilposInstalls });
    const ids = [...new Set(bekleyen.map((r) => r.branchId))];
    const kayitlar = new Map<string, KasaKaydi>();
    if (ids.length) {
      const rows = await tx
        .select({ key: s.integrationState.key, value: s.integrationState.value })
        .from(s.integrationState)
        .where(inArray(s.integrationState.key, ids.map((id) => `${KASA_KAYDI_PREFIX}${id}`)));
      for (const r of rows) {
        const k = kasaKaydi(r.value);
        if (k) kayitlar.set(r.key.slice(KASA_KAYDI_PREFIX.length), k);
      }
    }
    const hedef = bekleyen.filter((r) => {
      const k = kayitlar.get(r.branchId);
      return k?.durum === "kurulu" && k.yol === "acilis";
    });
    const subeler = new Map<string, number>();
    for (const r of hedef) subeler.set(r.branchId, (subeler.get(r.branchId) ?? 0) + 1);
    if (!hedef.length) log("Kasa açılışıyla kurulu şubelerde bekleyen kurulum kodu yok. Hiçbir şey yazılmadı.");
    for (const r of hedef) {
      const k = kayitlar.get(r.branchId)!;
      log(`- ${r.name} (${r.branchId}): kod #${r.id} · oluşturuldu ${r.createdAt.toISOString()} · bitiş ${r.expiresAt.toISOString()} · kasa açılışı ${k.at}${r.createdAt.toISOString() > k.at ? " (açılıştan SONRA verilmiş: yerine geçirme kodu olabilir)" : ""}`);
    }
    if (!o.uygula || !hedef.length) {
      if (hedef.length) log(`Kuru çalışma: ${hedef.length} kod iptal edilecek; hiçbir şey yazılmadı. Uygulamak için --uygula ekleyin.`);
      return { yazildi: false, subeler };
    }
    await tx.update(s.asilposInstalls).set({ revokedAt: now }).where(inArray(s.asilposInstalls.id, hedef.map((r) => r.id)));
    for (const [branchId, n] of subeler) {
      await tx.insert(s.activityLog).values({ userName: "Komut satırı", userId: null, action: G2_IPTAL_KAYDI, detail: `${n} kod`, branchId });
    }
    return { yazildi: true, subeler };
  });
}

if (process.argv[1]?.endsWith("g2-kurulum-kodu-iptal.ts")) {
  const main = async () => {
    const args = process.argv.slice(2);
    if (args.some((a) => a !== "--uygula")) throw new Error(`Bilinmeyen seçenek. ${USAGE}`);
    const uygula = args.includes("--uygula");
    const url = databaseUrl(process.env);
    if (!url) throw new Error(`DATABASE_URL tanımlı değil. ${USAGE}`);
    const target = databaseTarget(url);
    console.log(`Hedef: ${target.label}${target.local ? " (bu bilgisayar)" : ""} · ${uygula ? "UYGULA (yazar)" : "kuru çalışma (yazmaz)"}`);
    const db = createDb(url, 1);
    try {
      const r = await g2KurulumKodlariniIptalEt(db, { uygula, log: (l) => console.log(l) });
      if (r.yazildi) console.log(`✓ Uygulandı: ${[...r.subeler.values()].reduce((a, b) => a + b, 0)} kod iptal edildi.`);
    } finally {
      await db.$client.end();
    }
  };
  main().catch((e) => {
    console.error(`✗ ${(e as Error).message}`);
    process.exit(1);
  });
}
