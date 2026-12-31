import "server-only";

import { and, asc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";

import { gecis, type BelgeDurumu, type BelgeTuru } from "@/lib/perakende/stok-belgesi";
import { ARSIV_SAYFA_EN_COK, DEVIR_SEVIYESI, duzeltmeleriIsle, imlecYaz, LISTE_EN_COK_BAYT, type GecisGovdesi, type SiraAnahtari } from "@/lib/perakende/stok-kasa";
import { isTuruOf } from "@/lib/sube-tipi";
import { getDb, schema as s, type DB } from "@/server/db";
import type { DevirOncesi } from "@/server/db/schema/perakende";

import { devriBolumlereAyir, type DevirBelgesi } from "./depo-bolumu";
import { rafIsaretiniOynat } from "./raf-yeri";
import { belgeEtiketi, gecmiseYaz, ilkGercekTamSayim, KASA, KasaBelgeHatasi, sayimiKasayaDondur, SILINMEDI, siradakiAn, subeninUrunleri, type Belge, type KasaBildirimKaydi, type Tx } from "./stok-belgesi";
import { stokSubesi } from "./stok-kasa";
import { arsivCikti, ciktiSatirlari } from "./stok-kasa-cikti";

/**
 * Denemenin devri (sözleşme docs/MAGAZA-STOK-SOZLESME.md › Denemenin devri; not docs/MAGAZA-STOK.md › Kasa uçları): deneme
 * bitince yalnız deneme satışları silinir, sayımlar ve öbür stok belgeleri gerçek stok olarak kalır. Kasa uyguladığı belgeleri
 * buradan okur (`uygulananBelgeler`) ve ne değiştiğini tek mesajla bildirir (`gecisiIsle`). Uçların imza ve gövde denetimi
 * src/server/asilpos/stok-belgesi.ts'te; şube her çağrıda imzanın şubesidir.
 *
 * Gerçek olan depo belgesi aynı işlemde bölümlerine ayrılır (depo-bolumu.ts `devriBolumlereAyir`): `gercek_oldu_at` devrin anıdır.
 */

const SUBE = { id: s.branches.id, kind: s.branches.kind, active: s.branches.active, businessType: s.branches.businessType, features: s.branches.features };

// ---------------------------------------------------------------- Uygulanan belgeler

/** Zarfın payı: `v`, `sube`, `simdi`, `devam` */
const ZARF_PAYI = 1024;
/** Bir sorguda okunan satır (en az bir belge) */
const SATIR_OBEGI = 5000;

/**
 * Bu kasanın uyguladığı belgeler, uygulama anına (eşitse kimliğe) göre sayfalı. `ids` verilirse yalnız o belgeler, kimliğe göre:
 * uygulananların yanında onaylı ve geri çekilmiş olanlar da, kasa kimliği bu kasanınki ya da boşsa. Bulunmayan ve başka kasanın
 * belgesi yanıtta yoktur. Yalnız okur: belgeye kasa kimliği ve çekilme anı yazılmaz. Yanıt 1 MB'ı ya da 200 belgeyi aşacaksa
 * gerisi sonraki sayfada (`devam`); her sayfada en az bir belge
 */
export async function uygulananBelgeler(subeId: string, kasa: string, ids: readonly number[] | null, devam: SiraAnahtari | null, db: DB = getDb()): Promise<{ belgeler: Record<string, unknown>[]; devam: string | null }> {
  const [sube] = await db.select(SUBE).from(s.branches).where(eq(s.branches.id, subeId));
  if (!sube || !stokSubesi(sube)) throw new KasaBelgeHatasi("perakende_degil");
  const t = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const kosul: (SQL | undefined)[] = ids
    ? [inArray(t.id, [...ids]), inArray(t.durum, ["uygulandi", "onaylandi", "geri_cekildi"]), or(isNull(t.kasaKimligi), eq(t.kasaKimligi, kasa)), devam ? sql`${t.id} > ${devam.id}` : undefined]
    : [eq(t.durum, "uygulandi"), eq(t.kasaKimligi, kasa), devam ? sql`(${t.uygulandiAt}, ${t.id}) > (${new Date(devam.an).toISOString()}::timestamptz, ${devam.id})` : undefined];
  const adaylar = await db
    .select()
    .from(t)
    .where(and(eq(t.branchId, subeId), ...kosul))
    .orderBy(...(ids ? [asc(t.id)] : [asc(t.uygulandiAt), asc(t.id)]))
    .limit(ARSIV_SAYFA_EN_COK + 1);
  if (!adaylar.length) return { belgeler: [], devam: null };
  const boylar = new Map(
    (await db.select({ id: sr.belgeId, n: sql<number>`count(*)::int` }).from(sr).where(inArray(sr.belgeId, adaylar.map((b) => b.id))).groupBy(sr.belgeId)).map((r) => [r.id, r.n]),
  );
  const imlec = (b: Belge) => imlecYaz({ grup: 0, an: ids ? 0 : (b.uygulandiAt?.getTime() ?? 0), id: b.id });
  let butce = LISTE_EN_COK_BAYT - ZARF_PAYI;
  const belgeler: Record<string, unknown>[] = [];
  let son: Belge | null = null;
  let satirlar: Awaited<ReturnType<typeof ciktiSatirlari>> = new Map();
  let okunan = 0;
  for (const [i, b] of adaylar.entries()) {
    if (son && i >= ARSIV_SAYFA_EN_COK) return { belgeler, devam: imlec(son) };
    if (i >= okunan) {
      let n = 0;
      do n += boylar.get(adaylar[okunan++].id) ?? 0;
      while (okunan < adaylar.length && n + (boylar.get(adaylar[okunan].id) ?? 0) <= SATIR_OBEGI);
      satirlar = await ciktiSatirlari(db, adaylar.slice(i, okunan).map((x) => x.id));
    }
    const c = arsivCikti(b, satirlar.get(b.id) ?? [], DEVIR_SEVIYESI);
    const boy = Buffer.byteLength(JSON.stringify(c), "utf8") + 1;
    if (son && boy > butce) return { belgeler, devam: imlec(son) };
    butce -= boy;
    belgeler.push(c);
    son = b;
  }
  return { belgeler, devam: null };
}

// ---------------------------------------------------------------- Geçiş

/** Belge başına saklanan tekrar anahtarı (son gelenler) */
const GECIS_ANAHTAR_EN_COK = 64;

export interface GecisSonucu {
  tekrar: boolean;
  /** Bu şubede olmayan, ya da uygulanmış sayılamayan (iptal, yeniden sayılan, onaylanmamış) belge */
  yok: number[];
  baskaKasa: number[];
  /** Günlük satırının sayıları */
  gercek: number;
  duzeltilen: number;
  dondu: number;
}

const gecisAnahtarlari = (k: KasaBildirimKaydi | undefined): string[] => (k ? [...new Set([...(k.anahtarlar ?? []), k.anahtar])] : []);
const pgDizi = (xs: readonly number[]) => `{${xs.join(",")}}`;
const GECIS_ADI = { deneme_bitti: "Deneme bitti: stok belgeleri gerçek stok oldu", geri_yukle: "Deneme stok belgeleri geri getirildi", gun_silindi: "Deneme günü silindi: sayımların farkı düzeltildi" } as const;

/**
 * Denemenin devri mesajı, tek işlemde (sözleşme › `gecis`). Önce şube, sonra ilgili bütün belgeler kimlik sırasıyla kilitlenir;
 * aynı anda gelen ikinci istek birincinin yazdığını görür. Mesaj yeniden, ters sırayla ya da parça parça gelse de sonuç aynıdır:
 * belge bir kez gerçek olur ve geri dönmez, ürünün düzeltmesini yalnız ANI DAHA YENİ mesajın düzeltmesi korur. Mesajın andığı
 * her belgeyi kasa uygulamıştır (yalnız düzeltmenin andığını da): o sayım kasaya dönmez, önce gelen parça döndürdüyse önceki
 * onayıyla geri alınır
 */
export async function gecisiIsle(subeId: string, g: GecisGovdesi, db: DB = getDb()): Promise<GecisSonucu> {
  // Bu mesajla uygulanan sayımların raf notları ürünün son bilinen yeridir: menü işareti işlemden sonra bir kez oynar
  const uygulananSayimlar: number[] = [];
  const devir = await db.transaction(async (tx) => {
    // `no key update`: şubenin stok yazanları (şubeyi `share` ile okur) bekler, şubeye bağlı satır ekleyen satış aktarımı beklemez
    const [sube] = await tx.select(SUBE).from(s.branches).where(eq(s.branches.id, subeId)).for("no key update");
    if (!sube || isTuruOf(sube.businessType) !== "perakende") throw new KasaBelgeHatasi("perakende_degil");
    const t = s.magazaStokBelgeleri;
    const anilan = [...new Set([...g.belgeler.map(([id]) => id), ...g.duzeltmeler.map(([id]) => id)])];
    const donecek = and(eq(t.tur, "sayim"), inArray(t.durum, ["incelemede", "onaylandi"]), eq(t.egitim, true), or(isNull(t.kasaKimligi), eq(t.kasaKimligi, g.kasa)));
    const acilislar = and(eq(t.tur, "sayim"), eq(t.durum, "uygulandi"), eq(t.acilis, true), isNull(t.depoId));
    const kilitli = await tx
      .select()
      .from(t)
      .where(and(eq(t.branchId, subeId), or(sql`${t.id} = any(${pgDizi(anilan)}::int[])`, acilislar, g.neden === "deneme_bitti" ? donecek : undefined)))
      .orderBy(asc(t.id))
      .for("update");
    const belgeler = new Map(kilitli.map((b) => [b.id, b]));

    const listede = new Map(g.belgeler.map(([id, an, uygulanmayan]) => [id, { an, uygulanmayan }]));
    const yok: number[] = [];
    const baskaKasa: number[] = [];
    const bizim: Belge[] = [];
    for (const id of anilan) {
      const b = belgeler.get(id);
      if (!b) yok.push(id);
      else if (b.kasaKimligi && b.kasaKimligi !== g.kasa) baskaKasa.push(id);
      else if (b.durum !== "uygulandi" && !gecis("kasa_uyguladi", b.tur as BelgeTuru, b.durum as BelgeDurumu).ok && !devirOncesi(b)) yok.push(id);
      else bizim.push(b);
    }
    const sonuc: GecisSonucu = { tekrar: false, yok, baskaKasa, gercek: 0, duzeltilen: 0, dondu: 0 };
    const yeniler = bizim.filter((b) => !gecisAnahtarlari(b.kasaBildirimleri?.gecis).includes(g.anahtar));
    if (bizim.length && !yeniler.length) return { ...sonuc, tekrar: true };
    if (!stokSubesi(sube)) throw new KasaBelgeHatasi("perakende_degil");

    const duzeltmeler = new Map<number, Map<number, [number, number]>>();
    for (const [belge, urun, beklenen, fark] of g.duzeltmeler) {
      const m = duzeltmeler.get(belge) ?? new Map<number, [number, number]>();
      if (!duzeltmeler.has(belge)) duzeltmeler.set(belge, m);
      m.set(urun, [beklenen, fark]);
    }
    const urunler = g.duzeltmeler.map(([, u]) => u);
    const subeninki = await subeninUrunleri(tx, subeId, urunler);
    if (urunler.some((u) => !subeninki.has(u)) || bizim.some((b) => b.tur !== "sayim" && duzeltmeler.has(b.id))) throw new KasaBelgeHatasi("invalid", { field: "duzeltmeler" });

    // Şubenin kilidi tutuluyor: sayımın önceki yanıtından sonradır, kural gerçek olan belgeyi görmediğini bilir (ayrilanlarEskidi)
    const simdi = await siradakiAn(tx, subeId);
    const yazilacak: [number, number, number, number][] = [];
    const uygulanmayanlar: [number, number, string][] = [];
    const katilmayan: Belge[] = [];
    /** Geri çekilip silinmişti, meğer uygulanmış: stoğu değiştirdi, listeye geri gelir */
    const donenler: Belge[] = [];
    /** Gerçek olanlar ve bu devirde önceki bir parçayla gerçek olmuş belgeler */
    const devrin: (DevirBelgesi & { yeni: boolean })[] = [];
    for (const anilanBelge of yeniler) {
      const oncesi = devirOncesi(anilanBelge);
      if (oncesi && anilanBelge.kasaBildirimleri.devir.gecOkutma) katilmayan.push(anilanBelge);
      const b = oncesi ? await devirdenGeriAl(tx, anilanBelge, oncesi, simdi) : anilanBelge;
      const l = listede.get(b.id);
      const kayit = b.kasaBildirimleri?.gecis;
      const duzelt = duzeltmeler.get(b.id);
      const d = duzeltmeleriIsle(kayit?.duzeltilen, g.an.getTime(), [...(duzelt?.keys() ?? [])]);
      for (const u of d.yazilacak) yazilacak.push([b.id, u, ...duzelt!.get(u)!]);
      const yeni = l !== undefined && (b.durum !== "uygulandi" || b.egitim === true);
      if (yeni && b.durum !== "uygulandi") for (const [u, neden] of l.uygulanmayan) uygulanmayanlar.push([b.id, u, neden]);
      if (yeni && b.durum !== "uygulandi" && b.tur === "sayim") uygulananSayimlar.push(b.id);
      if (yeni) sonuc.gercek++;
      const doner = yeni && b.durum !== "uygulandi" && b.silindiAt !== null;
      if (doner) donenler.push(b);
      if (yeni || (b.durum === "uygulandi" && b.gercekOlduAt?.getTime() === g.an.getTime())) devrin.push({ id: b.id, tur: b.tur, depoId: b.depoId, hedefDepoId: b.hedefDepoId, yeni });
      const eskiAn = kayit?.an ? Date.parse(kayit.an) : -Infinity;
      await tx
        .update(t)
        .set({
          ...(yeni ? { egitim: false, gercekOlduAt: g.an } : {}),
          ...(doner ? SILINMEDI : {}),
          ...(yeni && b.durum !== "uygulandi" ? { durum: "uygulandi", uygulandiAt: l.an.getTime() <= simdi.getTime() ? l.an : simdi, kasaDurumNeden: null, kasaDurumSayi: null, kasaDurumAt: null } : {}),
          kasaKimligi: g.kasa,
          kasaBildirimleri: {
            ...(b.kasaBildirimleri ?? {}),
            gecis: {
              surum: b.surum,
              anahtar: g.anahtar,
              anahtarlar: [...gecisAnahtarlari(kayit), g.anahtar].slice(-GECIS_ANAHTAR_EN_COK),
              an: new Date(Math.max(eskiAn, g.an.getTime())).toISOString(),
              ...(d.duzeltilen.length ? { duzeltilen: d.duzeltilen } : {}),
            },
          },
          updatedAt: simdi,
        })
        .where(eq(t.id, b.id));
    }
    const duzeltilenler = await duzeltmeleriYaz(tx, yazilacak);
    sonuc.duzeltilen = duzeltilenler.length;
    await uygulanmayanlariYaz(tx, uygulanmayanlar);
    const { duz, isaretsiz } = sonuc.gercek ? await tekAcilisBirak(tx, subeId, simdi) : { duz: 0, isaretsiz: [] };
    if (g.neden === "deneme_bitti") {
      const uygulanan = new Set(bizim.map((b) => b.id));
      for (const b of kilitli) {
        // Kasa yalnız uyguladığı sayımı düzeltir: bu sürümü başka mesajda düzeltilen de uygulanmıştır, onu anan parça yoldadır
        const kayit = b.kasaBildirimleri?.gecis;
        if (uygulanan.has(b.id) || (kayit?.duzeltilen?.length && kayit.surum === b.surum)) continue;
        if (b.egitim !== true || (b.kasaKimligi && b.kasaKimligi !== g.kasa)) continue;
        const gc = gecis("kasa_deneme_bitti", b.tur as BelgeTuru, b.durum as BelgeDurumu);
        if (!gc.ok) continue;
        const oncesi = b.durum === "onaylandi" ? await onayiSakla(tx, b) : devirOncesi(b);
        const surum = await sayimiKasayaDondur(tx, b, gc.hedef, b.kasaBildirimleri, simdi);
        if (oncesi) await tx.update(t).set({ kasaBildirimleri: { ...b.kasaBildirimleri, devir: { surum, anahtar: g.anahtar, oncesi } } }).where(eq(t.id, b.id));
        sonuc.dondu++;
      }
    }
    if (sonuc.gercek || sonuc.duzeltilen || sonuc.dondu || katilmayan.length) {
      const parca = [
        sonuc.gercek ? `${sonuc.gercek} belge gerçek stok` : "",
        sonuc.duzeltilen ? `${sonuc.duzeltilen} sayım satırı düzeltildi` : "",
        duz ? `${duz} açılış sayımı düz sayıma döndü` : "",
        isaretsiz.length ? `açılış işareti kaldırıldı (daha eski tam sayım gerçek stok oldu): ${isaretsiz.map(belgeEtiketi).join(", ")}` : "",
        sonuc.dondu ? `${sonuc.dondu} sayım yeniden hesaplanmak üzere kasaya döndü` : "",
        katilmayan.length ? `kasada uygulandıktan sonra gelen okutmalar katılmadı: ${katilmayan.map(belgeEtiketi).join(", ")}` : "",
        donenler.length ? `silinen sayım kasada uygulanmış, listeye geri geldi: ${donenler.map(belgeEtiketi).join(", ")}` : "",
      ].filter(Boolean);
      await gecmiseYaz(tx, KASA, subeId, GECIS_ADI[g.neden], parca.join(", "));
    }
    const farkiDegisen = new Set(duzeltilenler);
    await devriBolumlereAyir(tx, KASA, subeId, { kasa: g.kasa, an: g.an }, devrin.filter((b) => b.yeni || farkiDegisen.has(b.id)));
    return sonuc;
  });
  rafIsaretiniOynat(db, subeId, uygulananSayimlar);
  return devir;
}

/**
 * Devrin kasaya döndürdüğü onaylı sayımın önceki onayı ve satırları. Mesajlar parça parça ve ters sırayla gelir: döndüren parça
 * sayımın kasada uygulandığını bilmiyor olabilir. Geç gelen okutma ve barkod eşleşmesi saklananı düşürmez (stok-belgesi.ts
 * `devriTasi`; sınıra takılan sayım bu yolla `sayiliyor` da olur). Panelde yeniden açılan, bitirilen, iptal edilen ya da yeniden
 * onaylanan sayım yeni sürüm alır, saklanan onay geçersizdir (null)
 */
function devirOncesi(b: Belge): DevirOncesi | null {
  const d = b.kasaBildirimleri?.devir;
  return d?.oncesi && d.surum === b.surum ? d.oncesi : null;
}

async function onayiSakla(tx: Tx, b: Belge): Promise<DevirOncesi> {
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await tx.select().from(sr).where(eq(sr.belgeId, b.id)).orderBy(asc(sr.urunId));
  return {
    bitirenId: b.bitirenId,
    bittiAt: b.bittiAt?.toISOString() ?? null,
    kapsamUrunler: b.kapsamUrunler,
    sonucAt: b.sonucAt?.toISOString() ?? null,
    disarida: b.disarida,
    sayilmayanlar: b.sayilmayanlar,
    onaylayanId: b.onaylayanId,
    onaylayanAdi: b.onaylayanAdi,
    onaylandiAt: b.onaylandiAt?.toISOString() ?? null,
    satirlar: rows.map((r): DevirOncesi["satirlar"][number] => [r.urunId, r.sayilan, r.ilkOkutma?.toISOString() ?? null, r.sonOkutma?.toISOString() ?? null, r.kapsamDisi, r.sayilmadi, r.kasadaYok, r.beklenen, r.fark, r.hareketGordu, r.karar, ...(r.bolumHesabi ? ([r.bolumHesabi] as const) : ([] as const))]),
  };
}

/**
 * Kasanın uyguladığını söylediği sayım, devirden önceki onayına ve satırlarına döner; araya giren sonucun ve okutmanın satırları
 * gider (okutmalar belgede kalır). Sürüm geri alınmaz: şubenin işareti hep artar
 */
async function devirdenGeriAl(tx: Tx, b: Belge, o: DevirOncesi, simdi: Date): Promise<Belge> {
  const t = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  await tx.delete(sr).where(eq(sr.belgeId, b.id));
  await tx.execute(sql`
    insert into ${sr} (belge_id, urun_id, sayilan, ilk_okutma, son_okutma, kapsam_disi, sayilmadi, kasada_yok, beklenen, fark, hareket_gordu, karar, bolum_hesabi)
    select ${b.id}::int, (x->>0)::int, (x->>1)::int, (x->>2)::timestamptz, (x->>3)::timestamptz, (x->>4)::boolean, (x->>5)::boolean, (x->>6)::boolean, (x->>7)::int, (x->>8)::int, (x->>9)::boolean, x->>10, x->11
      from jsonb_array_elements(${JSON.stringify(o.satirlar)}::jsonb) as x`);
  const kasaBildirimleri = Object.fromEntries(Object.entries(b.kasaBildirimleri).filter(([tur]) => tur !== "devir"));
  const an = (x: string | null) => (x ? new Date(x) : null);
  // Kişi bu arada silindiyse boş; onaylayanın adı kalır
  const kisi = (id: number | null) => sql`(select ${s.users.id} from ${s.users} where ${s.users.id} = ${id})`;
  const [r] = await tx
    .update(t)
    .set({
      durum: "onaylandi",
      egitim: true,
      bitirenId: kisi(o.bitirenId),
      bittiAt: an(o.bittiAt),
      kapsamUrunler: o.kapsamUrunler,
      sonucAt: an(o.sonucAt),
      disarida: o.disarida,
      sayilmayanlar: o.sayilmayanlar,
      onaylayanId: kisi(o.onaylayanId),
      onaylayanAdi: o.onaylayanAdi,
      onaylandiAt: an(o.onaylandiAt),
      kasaDurumNeden: null,
      kasaDurumSayi: null,
      kasaDurumAt: null,
      kasaBildirimleri,
      updatedAt: simdi,
    })
    .where(eq(t.id, b.id))
    .returning();
  return r;
}

/**
 * Sayım satırlarının yeni beklenen miktarı ve farkı (tek sorgu); satırı olmayan ürün sayılmamış satır olarak açılır. Değişen
 * satırların belgeleri. Bölüm sayımında kasanın beklediği deponun tamamınındır, satırınki sayılan bölümlerin
 */
async function duzeltmeleriYaz(tx: Tx, xs: readonly (readonly [number, number, number, number])[]): Promise<number[]> {
  if (!xs.length) return [];
  const sutun = (i: number) => pgDizi(xs.map((x) => x[i]));
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await tx.execute<{ belge_id: number }>(sql`
    insert into ${sr} (belge_id, urun_id, sayilan, sayilmadi, hareket_gordu, beklenen, fark)
    select x.belge, x.urun, 0, true, false, x.beklenen, x.fark
      from unnest(${sutun(0)}::int[], ${sutun(1)}::int[], ${sutun(2)}::int[], ${sutun(3)}::int[]) as x(belge, urun, beklenen, fark)
     order by x.belge, x.urun
    on conflict (belge_id, urun_id) do update set
      beklenen = case when ${sr.bolumHesabi} is null then excluded.beklenen else ${sr.sayilan} - excluded.fark end,
      fark = excluded.fark,
      bolum_hesabi = ${sr.bolumHesabi} || jsonb_build_object('duzeltilen', excluded.beklenen)
      where (${sr.beklenen}, ${sr.fark}) is distinct from (case when ${sr.bolumHesabi} is null then excluded.beklenen else ${sr.sayilan} - excluded.fark end, excluded.fark)
         or coalesce(${sr.bolumHesabi}->>'duzeltilen', ${sr.bolumHesabi}->>'beklenen')::int <> excluded.beklenen
    returning belge_id`);
  return rows.map((r) => r.belge_id);
}

/** `uygulandi` bildirimi ulaşmamış belgenin kasada uygulanmayan satırları (belgede olmayan ürün yok sayılır, `uygulandi`'daki gibi) */
async function uygulanmayanlariYaz(tx: Tx, xs: readonly (readonly [number, number, string])[]): Promise<void> {
  if (!xs.length) return;
  const sr = s.magazaStokBelgeSatirlari;
  // Nedenler şemanın sabit kodlarıdır: dizi yazımında kaçış gerekmez
  await tx.execute(sql`
    update ${sr} set uygulanmadi = x.neden
      from unnest(${pgDizi(xs.map((x) => x[0]))}::int[], ${pgDizi(xs.map((x) => x[1]))}::int[], ${`{${xs.map((x) => x[2]).join(",")}}`}::text[]) as x(belge, urun, neden)
     where ${sr.belgeId} = x.belge and ${sr.urunId} = x.urun`);
}

/**
 * Mağaza'nın uygulanmış gerçek açılış sayımlarından yalnız en eski uygulanan açılış kalır; sonrakiler düz sayım olur, farkları
 * kayıp raporuna girer. Yöneticinin işaretlediği sayım (`isaret`) ayrıca Mağaza'nın ilk gerçek tam sayımı değilse açılış olmaktan
 * çıkar; ilk sayımı yönetici işaretler. Açılış sayımı olarak açılmış sayımda buna bakılmaz: kişi onu açılış diye saydı. Bu devirde gerçek
 * olanlar yazılmış, belgeler kilitlidir. Dönen: düz sayıma çevrilen açılış sayımlarının sayısı ve işareti kalkan sayımlar
 */
async function tekAcilisBirak(tx: Tx, subeId: string, an: Date): Promise<{ duz: number; isaretsiz: Pick<Belge, "id" | "tur">[] }> {
  const t = s.magazaStokBelgeleri;
  const rows = await tx
    .select({ id: t.id, tur: t.tur, isaretli: sql<boolean>`${t.kasaBildirimleri} ? 'isaret'` })
    .from(t)
    .where(and(eq(t.branchId, subeId), eq(t.tur, "sayim"), eq(t.durum, "uygulandi"), eq(t.acilis, true), eq(t.egitim, false), isNull(t.depoId)))
    .orderBy(asc(t.uygulandiAt), asc(t.id));
  const ilk = rows.some((r) => r.isaretli) ? await ilkGercekTamSayim(tx, subeId) : null;
  const isaretsiz = rows.filter((r) => r.isaretli && r.id !== ilk);
  const cikan = rows.filter((r, i) => i > 0 || isaretsiz.includes(r)).map((r) => r.id);
  if (cikan.length) await tx.update(t).set({ acilis: false, kasaBildirimleri: sql`${t.kasaBildirimleri} - 'isaret'`, updatedAt: an }).where(inArray(t.id, cikan));
  return { duz: cikan.length - isaretsiz.length, isaretsiz };
}
