import "server-only";

import { eq, sql } from "drizzle-orm";

import { magazaHata } from "@/lib/perakende/hata-metin";
import { bitisteKalan, gecerliYanitlar, sayimdanOnce, sonrakiBelgeler, yanitliRakam, type BelgeYaniti, type SonrakiBelge, type SonrakiSatir } from "@/lib/perakende/sayim-belgeleri";
import { BELGE_DEGISTI, sifirlamayaGirer, type OnaySatiri } from "@/lib/perakende/sayim-onay";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { bolumBelgesiniYanitla, subeninOrtakKodlulari } from "./bolum-sayimi";
import { belgeEtiketi, belgeKapisi, belgeKilitle, bildirimSirasi, gecisDenetle, gecmiseYaz, kisiKapisi, sayimiKasayaDondur, subeKilitle, yeniSurumle, type Belge, type EylemSonucu, type Exec, type StokKisisi, type Tx } from "./stok-belgesi";
import { sayimdaAyrilir } from "./tam-sayim";
import { yerde } from "./yer";
import { canli, dizi, ms } from "./yer-toplami";

/*
 * Ürünün ilk okutmasından sonra tamamlanan mal belgeleri (docs/MAGAZA-STOK.md › Sayımdan sonra tamamlanan belge; kurallar
 * src/lib/perakende/sayim-belgeleri.ts). Yanıt satırlarda durur (`bolum_hesabi`): fark listesi, özet ve kasaya giden sayım aynı
 * satırdan okur. Kapısız okuma, yalnız `stok.onay` kapısından geçmiş çağrıda
 */

interface Satir {
  urunId: number;
  sayilan: number;
  /** Kasanın bildirdiği beklenen */
  kasa: number;
  yazili: BelgeYaniti[];
  bugunku: SonrakiSatir[];
}

/** Bu yere giren (artı) ve buradan çıkan (eksi) mal belgelerinin satırları; onaylanıp kasayı bekleyen belge de girer (`bekliyor`) */
const yerinMallari = (b: Belge) => sql`
  select y.id, y.tur, y.an, y.bekliyor, c.urun_id, case when y.giris then c.sayilan else -c.sayilan end adet
  from (
    select id, tur, coalesce(onaylandi_at, uygulandi_at) an, durum = 'onaylandi' bekliyor, tur = 'mal_kabul' or (tur = 'transfer' and ${yerde(sql`hedef_depo_id`, b.depoId)}) giris from magaza_stok_belgeleri
    where branch_id = ${b.branchId} and tur <> 'sayim' and (durum = 'onaylandi' or (durum = 'uygulandi' and egitim is not distinct from ${b.egitim}::boolean))
      and (${yerde(sql`depo_id`, b.depoId)} or (tur = 'transfer' and ${yerde(sql`hedef_depo_id`, b.depoId)}))
  ) y join magaza_stok_belge_satirlari c on c.belge_id = y.id and c.sayilan > 0 and c.uygulanmadi is null`;

/**
 * Onayla stoğa yazılacak satırlar, ilk okutmalarından sonra bu yere giren ya da buradan çıkan belgeleriyle; belgesi ve yanıtı olmayan
 * satır yoktur. Kodu ortak üründe kasanın farkı iki ürünündür, satırı değiştirilmez.
 *
 * Bölümlere ayrılmış deponun tam sayımında tam-sayim.ts'in sayımın dışında bıraktığı ürün sorulmaz. Gelen malın hepsi, ürünün bulunmadığı ve belgeden önce gezilmiş bölümlere yazılmışsa sorulmaz: o bölümde olsaydı okutulurdu, sayımdan sonra gelmiştir.
 * Ürünün bölümsüz okutması varsa bu söylenemez, sorulur. Sorulmayan belge de kasada sayılanın üstüne işler (`sorulmayan`)
 */
async function satirlariOku(db: Exec, b: Belge): Promise<Satir[]> {
  const ayrilir = await sayimdaAyrilir(db, b);
  const okutma = sql`from magaza_stok_okutmalari o where o.belge_id = ${b.id} and ${canli}`;
  const urunun = sql`${okutma} and o.urun_id = r.urun_id`;
  const sorulur = ayrilir
    ? sql`not (x.adet > 0 and not exists (select 1 ${urunun} and o.bolum_id is null) and x.adet = (
        select coalesce(sum(o.adet), 0) from magaza_stok_okutmalari o join magaza_depo_bolumleri d on d.id = o.bolum_id and d.depo_id = ${b.depoId}
        where o.belge_id = x.id and o.urun_id = r.urun_id and ${canli} and o.bolum_id in (select g.bolum_id from gezildi g where g.ilk < x.an)
          and o.bolum_id not in (select o.bolum_id ${urunun} and o.bolum_id is not null)))`
    : sql`true`;
  const rows = (await db.execute(sql`
    with gezildi as materialized (select o.bolum_id, min(o.zaman) ilk ${okutma} and o.bolum_id is not null group by 1)
    select r.urun_id, u.ad, r.sayilan, coalesce((r.bolum_hesabi->>'beklenen')::int, r.beklenen) kasa, r.bolum_hesabi->'belgeler' yanitlar, x.id belge, x.tur, ${ms(sql`x.an`)} an, x.adet, x.bekliyor, ${sorulur} sorulur
    from magaza_stok_belge_satirlari r join perakende_urunler u on u.id = r.urun_id
      left join (${yerinMallari(b)}) x on x.urun_id = r.urun_id and x.an > coalesce(r.ilk_okutma, r.son_okutma)
    where r.belge_id = ${b.id} and not r.sayilmadi and not r.kasada_yok and r.karar is distinct from 'ret' and (r.fark is not null or r.bolum_hesabi is not null) and (x.id is not null or r.bolum_hesabi is not null)
    order by r.urun_id, x.an, x.id`)) as unknown as {
    urun_id: number;
    ad: string;
    sayilan: number;
    kasa: number;
    yanitlar: BelgeYaniti[] | null;
    belge: number | null;
    tur: SonrakiSatir["tur"];
    an: number;
    adet: number;
    bekliyor: boolean | null;
    sorulur: boolean;
  }[];
  if (!rows.length) return [];
  const ortak = await subeninOrtakKodlulari(db, b.branchId);
  const out = new Map<number, Satir>();
  const sorulmayan = new Map<number, number>();
  for (const x of rows) if (x.belge !== null && !x.sorulur) sorulmayan.set(x.urun_id, (sorulmayan.get(x.urun_id) ?? 0) + x.adet);
  for (const x of rows) {
    if ((ortak.has(x.urun_id) || (x.belge !== null && !x.sorulur)) && !x.yanitlar) continue;
    let r = out.get(x.urun_id);
    if (!r) out.set(x.urun_id, (r = { urunId: x.urun_id, sayilan: x.sayilan, kasa: x.kasa, yazili: x.yanitlar ?? [], bugunku: [] }));
    if (x.belge === null || !x.sorulur || ortak.has(x.urun_id)) continue;
    const s0 = sorulmayan.get(x.urun_id);
    r.bugunku.push({ urunId: x.urun_id, ad: x.ad, sayilan: x.sayilan, yanitlar: r.yazili, belge: x.belge, tur: x.tur, an: Number(x.an), adet: x.adet, bekliyor: x.bekliyor === true, ...(s0 ? { sorulmayan: s0 } : {}) });
  }
  return [...out.values()];
}

/** Yazılı yanıtın belgesi artık yok ya da adedi değişti: satırın rakamı eskidir */
const eskidi = (x: Satir) => gecerliYanitlar(x.yazili, x.bugunku).length !== x.yazili.length;

async function yanitlariYaz(tx: Tx, belgeId: number, l: readonly { satir: Satir; yanitlar: BelgeYaniti[] }[]): Promise<void> {
  for (let i = 0; i < l.length; i += 1000) {
    const parti = l.slice(i, i + 1000).map(({ satir: x, yanitlar }) => {
      const r = yanitliRakam(x.kasa, x.sayilan, yanitlar);
      return { u: x.urunId, b: r.beklenen, f: r.fark, h: yanitlar.length ? { beklenen: x.kasa, belgeler: yanitlar } : null };
    });
    await tx.execute(sql`
      update magaza_stok_belge_satirlari r set beklenen = x.b, fark = x.f, bolum_hesabi = x.h
      from jsonb_to_recordset(${JSON.stringify(parti)}::jsonb) x(u int, b int, f int, h jsonb) where r.belge_id = ${belgeId} and r.urun_id = x.u`);
  }
}

export interface BelgeSorulari {
  belgeler: SonrakiBelge[];
  /** Yanıtlanmış bir belge geri çekildi ya da satırı kasada uygulanmadı: onaydan önce satırlar tazelenir (`yanitlariTazele`) */
  eskidi: boolean;
}

/** Onay bekleyen düz sayımın soruları. Bölüm sayımınınki satırlarının hesabından çıkar (./bolum-sayimi.ts `bolumunBelgeleri`) */
export async function belgeSorulari(db: Exec, b: Belge): Promise<BelgeSorulari> {
  if (b.sayimBolumleri) return { belgeler: [], eskidi: false };
  const satirlar = await satirlariOku(db, b);
  return { belgeler: sonrakiBelgeler(satirlar.flatMap((x) => x.bugunku)), eskidi: satirlar.some(eskidi) };
}

/** Yanıtı geçmeyen satırları kasanın bildirdiğine döndürür; belge yeni sürüme geçer, onaylayan yeni rakamı görür */
export async function yanitlariTazele(tx: Tx, b: Belge): Promise<void> {
  const satirlar = await satirlariOku(tx, b);
  await yanitlariYaz(tx, b.id, satirlar.filter(eskidi).map((satir) => ({ satir, yanitlar: gecerliYanitlar(satir.yazili, satir.bugunku) })));
  await surumAtlat(tx, b);
}

async function surumAtlat(tx: Tx, b: Belge): Promise<number> {
  const ys = await yeniSurumle(tx, b.branchId);
  await tx.update(s.magazaStokBelgeleri).set({ ...ys, updatedAt: new Date() }).where(eq(s.magazaStokBelgeleri.id, b.id));
  return ys.surum;
}

interface SonrakiMal {
  belge: number;
  u: number;
  n: number;
  bekliyor: boolean;
}

/**
 * Bölümlü depoda bitişten sonra hem gelen hem çıkan ürünün bitişte bölümlerinde en az kaç adet olduğu. Bir belgenin adedi bölümlere
 * tam yazılmamışsa (Bölümsüz), yazılan bölüm okutulan değil tahminse (`belgeBolumHareketleri`: kasa belgeleri başka sırayla uygulamış
 * olabilir) ya da ürün bitişten sonra bölümler arasında taşınmış veya sayılmışsa çıkan mal yeni gelen de olabilir: bütün depo
 * birlikte hesaplanır, fazlası bırakılmaz. Bölümü olmayan yerde ve Mağaza'da boştur
 */
async function bolumdeKalanlar(db: Exec, b: Belge, mallar: ReadonlyMap<number, readonly SonrakiMal[]>): Promise<Map<number, number>> {
  if (!mallar.size || b.depoId === null) return new Map();
  const d = s.magazaDepoBolumleri;
  const bolumler = (await db.select({ id: d.id }).from(d).where(eq(d.depoId, b.depoId))).map((x) => x.id);
  if (!bolumler.length) return new Map();
  const belgeler = [...new Set([...mallar.values()].flatMap((l) => l.map((x) => x.belge)))];
  const satirlar = (await db.execute(sql`
    select h.urun_id u, h.belge_id belge, h.bolum_id bolum, h.miktar n,
      (select coalesce(sum(o.adet), 0)::int from magaza_stok_okutmalari o where o.belge_id = h.belge_id and o.urun_id = h.urun_id and o.bolum_id = h.bolum_id and ${canli}) okutulan
    from magaza_stok_bolum_hareketleri h
    where h.bolum_id = any(${dizi(bolumler)}::int[]) and h.urun_id = any(${dizi([...mallar.keys()])}::int[])
      and (h.belge_id = any(${dizi(belgeler)}::int[]) or h.an > ${b.bittiAt!.toISOString()}::timestamptz)`)) as unknown as { u: number; belge: number | null; bolum: number; n: number; okutulan: number }[];
  return new Map(
    [...mallar].map(([urunId, l]) => {
      const kendi = satirlar.filter((x) => x.u === urunId);
      const belgesi = (id: number) => kendi.filter((x) => x.belge === id);
      const tam = l.every((x) => x.bekliyor || belgesi(x.belge).reduce((t, y) => t + y.n, 0) === x.n) && kendi.every((x) => Math.abs(x.n) === x.okutulan && l.some((y) => y.belge === x.belge));
      const sirayla = l.flatMap((x) => belgesi(x.belge));
      const parcalar = tam ? [...new Set(sirayla.map((x) => x.bolum))].map((id) => sirayla.filter((x) => x.bolum === id).map((x) => x.n)) : [l.map((x) => x.n)];
      return [urunId, parcalar.reduce((t, x) => t + bitisteKalan(x), 0)];
    }),
  );
}

/**
 * "Sıfırla"nın rakamları: sayılmayan ürünün bitişten sonra belgeyle çıkan malı bitişte buradaydı (`bitisteKalan`), satırın `fark`ı onsuz
 * yazılır. Satırları yerinde değiştirir; `degisen`: farkı kasanın bildirdiğinden ayrılanlar. `bekler`: rakam kasanın henüz
 * uygulamadığı bir belgeye bağlı. Kodu ortak ürün değişmez: kasada hangisinin çıktığı bilinmez. Bölümlü depoda mal hem gelip hem
 * çıktıysa her bölüm kendi içinde hesaplanır (`bolumdeKalanlar`): başka bölüme gelen, çıkanın yerini tutmaz
 */
export async function sifirlamaRakamlari(db: Exec, b: Belge, satirlar: readonly (OnaySatiri & { urunId: number })[]): Promise<{ degisen: { urunId: number; fark: number }[]; bekler: boolean }> {
  const sayilmayan = new Map(satirlar.filter((x) => sifirlamayaGirer(x) && x.beklenen !== null).map((x) => [x.urunId, x]));
  if (!sayilmayan.size || !b.bittiAt || b.sayimBolumleri) return { degisen: [], bekler: false };
  const rows = (await db.execute(sql`
    select m.id belge, m.urun_id u, m.adet n, m.bekliyor from (${yerinMallari(b)}) m
    where m.an > ${b.bittiAt.toISOString()}::timestamptz and m.urun_id = any(${dizi([...sayilmayan.keys()])}::int[]) order by m.an, m.id`)) as unknown as SonrakiMal[];
  const mallar = new Map<number, typeof rows>();
  for (const x of rows) mallar.set(x.u, [...(mallar.get(x.u) ?? []), x]);
  const ortak = mallar.size ? await subeninOrtakKodlulari(db, b.branchId) : new Set<number>();
  const bolumde = await bolumdeKalanlar(db, b, new Map([...mallar].filter(([u, l]) => !ortak.has(u) && l.some((x) => x.n > 0) && l.some((x) => x.n < 0))));
  const degisen: { urunId: number; fark: number }[] = [];
  let bekler = false;
  for (const [urunId, l] of mallar) {
    if (ortak.has(urunId)) continue;
    const kalan = bolumde.get(urunId) ?? bitisteKalan(l.map((x) => x.n));
    // Bölümü kasa uygulayınca yazılır: karışık harekette bekleyen belge rakamı hep değiştirebilir
    if (bolumde.has(urunId) ? l.some((x) => x.bekliyor) : kalan !== bitisteKalan(l.filter((x) => !x.bekliyor).map((x) => x.n))) bekler = true;
    if (!kalan) continue;
    const x = sayilmayan.get(urunId)!;
    x.fark = kalan - x.beklenen!;
    degisen.push({ urunId, fark: x.fark });
  }
  return { degisen, bekler };
}

/** Sıfırla'yla onaylanan satırların farkı; kasaya giden belge (stok-kasa-cikti.ts), kayıp raporu ve bölümlerin kaydı bundan okur */
export async function sifirlamayiYaz(tx: Tx, belgeId: number, l: readonly { urunId: number; fark: number }[]): Promise<void> {
  if (!l.length) return;
  await tx.execute(sql`
    update magaza_stok_belge_satirlari r set fark = x.f from unnest(${dizi(l.map((x) => x.urunId))}::int[], ${dizi(l.map((x) => x.fark))}::int[]) x(u, f)
    where r.belge_id = ${belgeId} and r.urun_id = x.u and r.sayilmadi`);
}

/**
 * "Bu belgedeki mal sayılan adetlerin içinde mi?" yanıtı: belgenin sayımdaki bütün ürünlerine yazılır, beklenen ve fark yeniden
 * hesaplanır. Yalnız onay bekleyen sayımda; onaya kadar değiştirilebilir. Yeni sürüm: başka bir yetkilinin açık ekranı eski rakamla
 * onaylayamaz
 */
export async function sayimBelgesiniYanitla(kisi: StokKisisi, belgeId: number, girdi: { belge: number; icinde: boolean; surum?: number | null }, db: DB = getDb()): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.onay");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  const sonuc = await db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    await bildirimSirasi(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    gecisDenetle(kisi, "onayla", b, girdi.surum);
    const l = b.sayimBolumleri ? await bolumBelgesiniYanitla(tx, b, girdi) : await duzSayimdaYanitla(tx, b, girdi);
    if (l === "kasa") {
      await sayimiKasayaDondur(tx, b, "kasada", b.kasaBildirimleri, new Date());
      await gecmiseYaz(tx, kisi, b.branchId, "Bölüm sayımı yeniden kasaya gitti", `${belgeEtiketi(b)}: sayım sürerken ${b.depoId === null ? "Mağaza'da" : "bu depoda"} bir belge uygulandı, fark yeniden hesaplanacak`);
      return { hata: b.depoId === null ? magazaHata.tr.belge.bolumSayimi.kasayaDonduMagaza : magazaHata.tr.belge.bolumSayimi.kasayaDondu };
    }
    if (!l.length) throw new UserError(BELGE_DEGISTI);
    const surum = await surumAtlat(tx, b);
    const adet = l.reduce((n, x) => n + Math.abs(x.adet), 0);
    const once = sayimdanOnce([girdi.belge, l[0].adet, girdi.icinde ? 1 : 0]);
    await gecmiseYaz(
      tx,
      kisi,
      b.branchId,
      "Sayımda belge yanıtlandı",
      `${belgeEtiketi(b)}: ${belgeEtiketi({ id: girdi.belge, tur: l[0].tur })} ile ${l[0].adet > 0 ? "gelen" : "çıkan"} ${l.length} ürün (${adet} adet) ${b.sayimBolumleri && l[0].adet < 0 ? (once ? "sayılan bölümlerden sayılmadan önce çıkmış" : "sonra çıkmış ya da sayılmayan yerdeymiş") : `sayılan adetlerin içinde${girdi.icinde ? "" : " değil"}`}; beklenen ${once ? "bu belgeyle düzeltildi" : "kasanın bildirdiği"}`,
    );
    return { id: b.id, durum: b.durum as EylemSonucu["durum"], surum };
  });
  // İşlemin dışında: kasaya dönüş yazılı kalır
  if ("hata" in sonuc) throw new UserError(sonuc.hata!);
  return sonuc;
}

/** Yanıtı düz sayımın satırlarına yazar; dönen: yanıtlanan ürünlerin belge satırları */
async function duzSayimdaYanitla(tx: Tx, b: Belge, girdi: { belge: number; icinde: boolean }): Promise<Pick<SonrakiSatir, "tur" | "adet">[]> {
  const satirlar = await satirlariOku(tx, b);
  const sorulan = satirlar.flatMap((x) => x.bugunku.filter((y) => y.belge === girdi.belge));
  if (!sorulan.length) return [];
  await yanitlariYaz(tx, b.id, satirlar.map((satir) => ({ satir, yanitlar: gecerliYanitlar(satir.yazili, satir.bugunku, girdi) })).filter((x) => x.satir.yazili.length || x.yanitlar.length));
  return sorulan;
}
