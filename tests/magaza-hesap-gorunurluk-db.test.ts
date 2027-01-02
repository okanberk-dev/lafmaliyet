// Mağaza ile kafelerin ayrılığı (docs/ROLLER.md › Mağaza ile kafeler; docs/MAGAZA-STOK.md §14), gerçek Postgres'te ve gerçek
// oturumla: mağazanın müdürü, personeli, şubenin kendi hesabı ve yalnız o mağazayla sınırlı yönetici kafelerin kaydını, adını ve
// kataloğunu; kafelerin şubesiz personeli mağazanın kaydını hiçbir yoldan görmez. Süpürme sınırlı yöneticininkiyle aynı araçla
// (tests/helpers/panel-supurmesi.ts): her şubenin kaydı "IZ-<şube>" izini taşır; sayfaların listesi dosya sisteminden, sunucu
// eylemlerininki modüllerin dışa açtıklarından okunur (yeni sayfa ve yeni eylem kendiliğinden süpürmeye girer).
// - sayfalar ve kabuk (istemciye giden veri dahil), seçim çerezi ve `?sube=` ne olursa olsun;
// - uçlar (canlı, dışa aktarma, PDF, dosyalar, okuma telefonu), zil, müdürün asistan araçları;
// - sunucu eylemleri: başka şubenin kimliğiyle çağrılınca yanıtta iz yok, öbür şubelerin hiçbir satırı değişmez;
// - kafelerin ortak listeleri ve ortak işleri (reçete önerisi, "Tükendi", site siparişi) mağazanın hesabına kapalı.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (ör. postgres://localhost/lm_test). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: YONETICI_KAPSAMI_TEST_DATABASE_URL=postgres://localhost/lm_test npx tsx --test tests/magaza-hesap-gorunurluk-db.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";

import { and, eq, inArray, sql } from "drizzle-orm";

import { addDays } from "../src/lib/reminders";
import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";

import * as s from "../src/server/db/schema";
import { izler, KAFE_MALZEMESI, katalogIzi, KISILER, SAYFALAR, sizinti, SUBELER, supurmeKur, type Kisi, type Sube, type Supurme } from "./helpers/panel-supurmesi";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
/** Mağazanın hesapları; `l` yalnız o mağazayla sınırlı yönetici */
const MAGAZA_HESAPLARI = ["magazaMuduru", "magazaPersoneli", "magazaHesabi", "l"] as const satisfies readonly Kisi[];
const HESAPLAR = [...MAGAZA_HESAPLARI, "subesiz"] as const satisfies readonly Kisi[];
const KATALOG = katalogIzi([KAFE_MALZEMESI, "Deneme latte", "Deneme kahve", "Deneme tedarikçi", "Ortak deneme"].join("|"));

/** Kafelerin kişileri (şubesiz personel dahil) mağazanın hesabında, mağazanın kişileri kafelerin şubesiz personelinde çıkmaz */
const KAFE_KISILERI = /.{0,60}Deneme (?:subesiz|mudur|personel|n|t)\b.{0,40}/;
const MAGAZA_KISILERI = /.{0,60}Deneme (?:magaza\w+|ikiMagaza|l)\b.{0,40}/;
/** Kafelerin şubesiz ortak tabloları: mağazanın hesabı hiçbirine satır ekleyemez, satırını değiştiremez */
const ORTAK_TABLOLAR = ["ingredients", "ingredient_prices", "products", "suppliers"];

describe("Mağaza ile kafeler: hesap görünürlüğü süpürmesi", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let panel: Supurme;
  const gercekFetch = globalThis.fetch;

  before(async () => {
    panel = await supurmeKur(SERVER_URL!, `lm_magaza_gorunurluk_${process.pid}`);
    // Dışarıya istek yok (site, e-posta): eylem denenirse hata alır
    globalThis.fetch = (async () => {
      throw new Error("testte ağ kapalı");
    }) as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = gercekFetch;
    await panel?.kapat();
  });

  /** Kişinin görmemesi gereken: öbür şubelerin izi, adı, kimliği; mağazanın hesabında kafelerin kataloğu ve ortak listesi de */
  const sorun = (k: Kisi, agac: string) => [...sizinti({ agac }, k), ...(k === "subesiz" ? (MAGAZA_KISILERI.exec(agac) ?? []) : [...(KATALOG.exec(agac) ?? []), ...(KAFE_KISILERI.exec(agac) ?? [])])];
  /** Kişinin göremediği bir şube (seçimde ve adreste denenir) */
  const gizli = (k: Kisi): Sube[] => SUBELER.filter((b) => !KISILER[k].gorur.includes(b));

  /** "Listeye ekle"nin geçerli girdisi */
  const yeniKalem = (b?: Sube, name = "Deneme yeni kalem") => ({ month: panel.bugun.slice(0, 7), name, group: "SÜT", countUnit: "LT", packageSize: 1, packagePrice: 90, branchId: b }) as never;

  test("sayfalar ve kabuk: seçim ne olursa olsun görünmeyen şubelerin izi, adı ve kataloğu yok; kendi kayıtları gelir", async () => {
    const sorunlar: string[] = [];
    const kendi: Record<string, Set<string>> = {};
    for (const k of HESAPLAR) {
      kendi[k] = new Set();
      const baska = gizli(k)[0];
      for (const yol of ["kabuk", ...SAYFALAR])
        for (const [cerez, sube, kayit] of [
          [KISILER[k].gorur[0], null, KISILER[k].gorur[0]],
          ["hepsi", "hepsi", baska],
          [baska, baska, baska],
        ] as const) {
          const r = await panel.ciz(k, yol, { cerez, sp: sube ? { sube } : {}, id: panel.kayitOf(yol, kayit) });
          const bulunan = "agac" in r ? sorun(k, r.agac) : sizinti(r, k);
          sorunlar.push(...bulunan.map((x) => `${k} ${yol} (${cerez}): ${x}`));
          if (izler(r).length) kendi[k].add(yol);
        }
    }
    assert.deepEqual(sorunlar, []);
    // Süpürme boş değil: herkes kendi şubesinin kaydını görür
    for (const yol of ["/panel/kasa", "/panel/kontrol/gecmis", "/panel/vardiya"]) for (const k of HESAPLAR) assert.ok(kendi[k].has(yol), `${k} ${yol}: ${[...kendi[k]]}`);
    for (const yol of ["/panel/magaza/urun-bul", "/panel/magaza/sayim"]) assert.ok(SAYFALAR.includes(yol), yol);
    for (const k of MAGAZA_HESAPLARI) assert.ok(kendi[k].has("/panel/magaza/sayim"), k);
  });

  test("uçlar: öbür şube adresle istenince de dosyası ve verisi gelmez; canlı uç ve zil iz taşımaz", async () => {
    const { NextRequest } = await import("next/server");
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    const uclar = ["canli", "export", "faturalar/[id]/belge", "faturalar/[id]/kalemler", "foto/[id]", "hammaddeler/[id]/fiyatlar", "kontrol/pdf", "magaza/sayim/belge", "magaza/sayim/durum", "magaza/sayim/sozluk", "muhasebe/paket", "muhasebe/yabanci-aylik", "personel/belge/[id]", "vardiya/pdf"];
    const sorunlar: string[] = [];
    const acilan = new Set<string>();
    for (const k of HESAPLAR)
      for (const cerez of ["hepsi", gizli(k)[0]]) {
        const zil = JSON.stringify(await panel.kisiyle(k, { cerez }, () => loadPanelNotifications()));
        sorunlar.push(...sorun(k, zil).map((x) => `${k} zil (${cerez}): ${x}`));
        if (zil.includes("Nairobi")) acilan.add(`${k} zil`);
        for (const u of uclar) {
          const { GET } = (await import(`../src/app/api/${u}/route`)) as { GET: (r: Request, c: unknown) => Promise<Response> };
          for (const id of u.includes("[id]") ? [1, 2, 3, 4] : [1])
            for (const b of SUBELER) {
              const sayim = panel.kimlik["/panel/magaza/sayim/[id]"]?.[b] ?? "1";
              const url = `http://localhost:3000/api/${u.replace("[id]", String(id))}?ay=${panel.ay}&sube=${b}&id=${sayim}&belge=${sayim}`;
              const r = await panel.kisiyle(k, { cerez }, () => GET(new NextRequest(url, { headers: { "sec-fetch-site": "same-origin" } }), { params: Promise.resolve({ id: String(id) }) }));
              const govde = Buffer.from(await r.arrayBuffer()).toString("utf8");
              sorunlar.push(...sorun(k, govde).map((x) => `${k} ${u} ${b} (${cerez}): ${x}`));
              if (!r.ok) continue;
              acilan.add(`${k} ${u} ${b}`);
              // Sıkıştırılmış dosyanın içi okunmaz: görünmeyen şube için hiç açılmaz (canlı uç şube almaz; sınırlı
              // yöneticinin dosyası istenen şubeyle değil kendi şubeleriyle kurulur, tests/yonetici-kapsami-para-db.test.ts)
              if (u !== "canli" && k !== "l" && gizli(k).includes(b)) sorunlar.push(`${k} ${u} ${b} (${cerez}): ${r.status}`);
            }
        }
      }
    assert.deepEqual(sorunlar, []);
    for (const beklenen of ["subesiz vardiya/pdf tuzla", "magazaPersoneli vardiya/pdf nairobi", "magazaPersoneli magaza/sayim/sozluk nairobi", "magazaMuduru zil", "l kontrol/pdf nairobi"]) assert.ok(acilan.has(beklenen), `${beklenen}: ${[...acilan].join(", ")}`);
  });

  /** Aracı ucun sırasıyla çalıştırır: önce oturum okunur (okunmadan kapı kimin sorduğunu bilmez, araç kapalıdır; arac-kapisi.ts) */
  const oturumla = <T>(is: () => Promise<T>) => async () => {
    assert.ok(await panel.dal.getCurrentUser(), "oturum");
    return is();
  };

  test("müdürün asistan araçları: mağazanın müdürüne kafenin kişisi, malzemesi ve şubesi yok", async () => {
    const { MANAGER_TOOLS } = await import("../src/server/ai/assistant/tools");
    const { runToolUse } = await import("../src/server/ai/assistant/tool-adapter");
    const hafta = { gun: panel.bugun, metin: "10-18" };
    const girdiler: Record<string, object[]> = {
      stok_durumu: [{}],
      stok_hareketleri: [{}],
      zayi_ikram_ekle: [{ tur: "zayi", urun: "Dene", miktar: 1 }, { tur: "zayi", hammadde: "Dene", miktar: 1 }],
      sayim_miktari: [{ hammadde: "Dene", miktar: 1 }],
      vardiya_hucre_yaz: ["Deneme", "IZ"].map((kisi) => ({ kisi, gunler: [hafta] })),
      vardiya_hafta_yaz: ["Deneme", "IZ"].map((kisi) => ({ kisiler: [{ kisi, gunler: [hafta] }] })),
      vardiya_hafta_kopyala: [{ kaynakHafta: panel.bugun, hedefHafta: "2027-02-01" }],
      vardiya_gun_bosalt: [{ gun: panel.bugun }],
      // Madde, liste, karaoke oturumu ve hatırlatıcı başka şubenin ya da kişinin adıyla aranınca da iz dönmez
      kontrol_maddesi_yanitla: [...["IZ", "Deneme", "madde"].map((madde) => ({ madde, durum: "tamam" })), { madde: "madde", liste: "IZ", durum: "tamam" }],
      karaoke_islemi: [{ is: "bitir" }, { is: "uzat", sure: 30 }, { is: "baslat", sure: 60 }],
      hatirlaticim_islemi: [{ is: "tamamla", hatirlatici: "IZ" }, { is: "ertele", hatirlatici: "Deneme", kadar: "gun" }],
    };
    assert.deepEqual(MANAGER_TOOLS.map((t) => t.name).sort(), Object.keys(girdiler).sort(), "yeni araç süpürmeye girsin");
    const kime = { id: panel.ids.magazaMuduru, role: "manager", branchId: "nairobi" };
    const sorunlar: string[] = [];
    let kendi = 0;
    for (const [name, liste] of Object.entries(girdiler))
      for (const g of liste)
        for (const sube of [undefined, "Nairobi", "Tuzla", "tümü"]) {
          const r = await panel.kisiyle("magazaMuduru", { cerez: "tuzla" }, oturumla(() => runToolUse(MANAGER_TOOLS, { id: "t", name, input: { ...g, ...(sube ? { sube } : {}) } }, { ctx: { base: "http://localhost:3000", now: new Date(), user: kime } as never, timeoutMs: 60_000, onError: () => {} })));
          const metin = JSON.stringify(r);
          // Müdürün yazdığı şube adı ret cümlesinde aynen döner ("Şube bulunamadı: “Tuzla”")
          sorunlar.push(...sorun("magazaMuduru", metin.replaceAll("“Tuzla”", "")).map((x) => `${name} (${sube}): ${x}`));
          if (metin.includes("Deneme genel")) sorunlar.push(`${name} (${sube}): Deneme genel`);
          if (metin.includes("Nairobi")) kendi++;
        }
    assert.deepEqual(sorunlar, []);
    assert.ok(kendi > 4, String(kendi));
  });

  test("sunucu eylemleri: öbür şubenin kimliğiyle çağrılınca yanıtta iz yok, o şubelerin hiçbir satırı değişmez", async () => {
    const satirlar = async (k: Kisi) => {
      const tablolar = (await panel.db.execute(sql`select c.table_name t from information_schema.columns c join information_schema.tables x using (table_schema, table_name) where c.table_schema = 'public' and c.column_name = 'branch_id' and x.table_type = 'BASE TABLE' order by 1`)) as unknown as { t: string }[];
      const out: Record<string, string> = {};
      for (const { t } of tablolar)
        for (const b of gizli(k)) {
          const [r] = (await panel.db.execute(sql`select count(*) || ' ' || md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from ${sql.identifier(t)} x where x.branch_id = ${b}`)) as unknown as { h: string }[];
          out[`${t} ${b}`] = r.h;
        }
      if (k !== "subesiz")
        for (const t of ORTAK_TABLOLAR) {
          const [r] = (await panel.db.execute(sql`select count(*) || ' ' || md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from ${sql.identifier(t)} x`)) as unknown as { h: string }[];
          out[`${t} (ortak)`] = r.h;
        }
      return out;
    };
    // Rolü yönetici olan kapı (requireAdmin) bu hesaplara baştan kapalı: yalnız yetenekle ya da girişle açılan eylemler
    const eylemler: { ad: string; fn: (...a: unknown[]) => unknown }[] = [];
    const dosyalar = [
      ...readdirSync("src/server/actions").map((f) => `src/server/actions/${f}`),
      // Sayfaların yanındaki eylem dosyaları
      ...(readdirSync("src/app", { recursive: true }) as string[]).map((f) => `src/app/${f}`).filter((f) => f.endsWith(".ts") && /^"use server"/.test(readFileSync(f, "utf8"))),
    ];
    for (const f of dosyalar.filter((f) => f.endsWith(".ts") && !f.endsWith("/auth.ts"))) {
      const kaynak = readFileSync(f, "utf8");
      const parcalar = kaynak.split(/^export async function /m).slice(1);
      const acik = parcalar.filter((p) => /require(?:Can|User)\(/.exec(p.slice(0, 1500)) && !/^[\s\S]*?requireAdmin/.test(p.slice(0, p.search(/require(?:Can|User)\(/)))).map((p) => /^\w+/.exec(p)![0]);
      if (!acik.length) continue;
      const modul = (await import(`../${f}`)) as Record<string, (...a: unknown[]) => unknown>;
      for (const ad of acik) if (typeof modul[ad] === "function") eylemler.push({ ad: `${f.split("/").at(-1)} ${ad}`, fn: modul[ad] });
    }
    // Genel girdisi şemasına uymayan eylemler geçerli girdiyle de denenir (`b`: istenen şube; boş: hesabın kendi şubesi)
    const gecerli: Record<string, (b?: Sube) => unknown[]> = {
      addCountItem: (b) => [yeniKalem(b)],
      saveStaffStockExtras: (b) => [panel.bugun.slice(0, 7), [{ name: "Deneme ek kalem", unit: "ADET", qty: 2 }], undefined, b],
    };
    for (const ad of Object.keys(gecerli)) assert.ok(eylemler.some((e) => e.ad.endsWith(` ${ad}`)), `${ad} süpürmede`);
    assert.ok(eylemler.length > 40, String(eylemler.length));
    // Mağaza reddinin bilinen cümleleri: kafelerin şubesiz personeline mağazanın, mağazanın müdürüne öbür mağazanın adını söyler
    const ret = (m: string) => m.replace(/Bu kayıt \w+ şubesinin; hesabınız bu şubeye bağlı değil|\w+ mağaza ya da yurt dışı şubesi; hesabınız bu şubeye bağlı değil, yazamazsınız/g, "").replace(/Bu katalog Mombasa şubesinin/g, "");
    const sorunlar: string[] = [];
    const calisan = new Set<string>();
    const hataYaz = console.error;
    const bilgiYaz = console.warn;
    console.error = console.warn = () => {};
    try {
      for (const k of ["magazaMuduru", "magazaPersoneli", "subesiz"] as const) {
        const once = await satirlar(k);
        for (const { ad, fn } of eylemler)
          for (const b of k === "subesiz" ? (["nairobi"] as const) : (["tuzla", "mombasa"] as const)) {
            const nesne = (id: number) => ({ id, branchId: b, branch: b, sube: b, subeId: b, date: panel.dun, day: panel.dun, week: panel.bugun, month: panel.ay, dateFrom: panel.dun, dateTo: panel.dun, name: "Deneme yazım", title: "Deneme yazım", reason: "Deneme yazım", kind: "zayi", qty: 1, unit: "adet", amount: 5, rows: [], items: [], tur: "sayim", kapsam: "tam", templateId: id, itemId: id });
            const denemeler: unknown[][] = [[b], [b, "IZ"], ...[1, 2, 3, 4].flatMap((id) => [[id], [b, id], [nesne(id)]]), ...(gecerli[ad.split(" ")[1]] ? [gecerli[ad.split(" ")[1]](b), gecerli[ad.split(" ")[1]]()] : [])];
            for (const a of denemeler) {
              let metin: string;
              try {
                const r = await panel.kisiyle(k, { cerez: b }, async () => fn(...a));
                if ((r as { ok?: boolean })?.ok) calisan.add(ad);
                metin = JSON.stringify(r) ?? "";
              } catch (e) {
                metin = (e as Error).message;
              }
              sorunlar.push(...sorun(k, ret(metin)).map((x) => `${k} ${ad} ${JSON.stringify(a).slice(0, 40)}: ${x}`));
            }
          }
        const sonra = await satirlar(k);
        sorunlar.push(...Object.keys(sonra).filter((t) => sonra[t] !== once[t]).map((t) => `${k}: ${t} değişti`));
      }
    } finally {
      console.error = hataYaz;
      console.warn = bilgiYaz;
    }
    assert.deepEqual(sorunlar, []);
    assert.ok(calisan.size > 3, [...calisan].join(", "));
  });

  test("kafelerin ortak işi mağazanın hesabına kapalı: reçete ve yeni ürün önerisi, Tükendi, site siparişi; metin kafeyi söylemez", async () => {
    const { NextRequest } = await import("next/server");
    const { setSoldOut } = await import("../src/server/actions/menu-status");
    const oneri = await import("../src/server/actions/recipe-requests");
    const { POST } = await import("../src/app/api/siparisler/route");
    const kapali = { ok: false, error: KAPSAM_METINLERI.en.YAZIM };
    for (const k of ["magazaMuduru", "magazaPersoneli", "magazaHesabi"] as const) {
      const olarak = <T>(is: () => Promise<T>) => panel.kisiyle(k, {}, is);
      assert.deepEqual(await olarak(() => setSoldOut({ siteMenuId: "latte", soldOut: true })), kapali, k);
      assert.deepEqual(await olarak(() => oneri.proposeRecipeChanges({} as never)), kapali, k);
      assert.deepEqual(await olarak(() => oneri.proposeNewProduct({} as never)), kapali, k);
      assert.deepEqual(await olarak(() => oneri.addProposalIngredient({} as never)), kapali, k);
      const r = await olarak(() => POST(new NextRequest("http://localhost:3000/api/siparisler", { method: "POST", body: JSON.stringify({ maxAgeMs: 60_000 }) })));
      assert.deepEqual([r.status, await r.json()], [403, { error: KAPSAM_METINLERI.en.YAZIM }], k);
    }
    // Kafede bugünkü gibi: kapı geçilir, girdinin kendi hatası gelir
    for (const k of ["mudur", "personel", "subesiz"] as const) assert.notDeepEqual(await panel.kisiyle(k, {}, () => oneri.proposeNewProduct({} as never)), kapali, k);
  });

  test("stok sayımının listesi kafelerindir: mağazanın hesabı ve kafesi olmayan sınırlı yönetici kalem ekleyemez, ek kalem yazamaz", async () => {
    const { addCountItem, saveStaffStockExtras } = await import("../src/app/panel/sayim/actions");
    const ay = panel.bugun.slice(0, 7);
    const gelecek = addDays(`${ay}-01`, 40).slice(0, 7);
    // Kafelerde ileri bir ayda başlayan kalem ve geçen ayın fiyatlı ek kalemi
    const [ileri] = await panel.db.insert(s.ingredients).values({ name: "Deneme ileri kalem", unit: "ml", countUnit: "LT", category: "Süt", countFrom: gelecek }).returning({ id: s.ingredients.id });
    await panel.db.insert(s.stockExtras).values({ month: panel.gecenAy, branchId: "tuzla", name: "Deneme ek kalem", unit: "ADET", qty: 1, unitPrice: 77 });
    const kalemler = async () => (await panel.db.select({ id: s.ingredients.id, countFrom: s.ingredients.countFrom }).from(s.ingredients)).map((r) => `${r.id} ${r.countFrom}`).sort();
    const once = await kalemler();
    const magazaEki = () => panel.db.select().from(s.stockExtras).where(inArray(s.stockExtras.branchId, ["nairobi", "mombasa"]));
    for (const k of [...MAGAZA_HESAPLARI, "ikiMagaza", "magazaKanal", "kanal"] as const) {
      const dil = k === "ikiMagaza" || k === "magazaKanal" || k === "kanal" ? null : "en";
      for (const ad of ["Deneme bambaşka", "Deneme ileri kalem", KAFE_MALZEMESI])
        for (const b of [undefined, "nairobi", "tuzla"] as const) {
          const r = (await panel.kisiyle(k, {}, () => addCountItem(yeniKalem(b, ad)))) as { ok: boolean; error?: string };
          assert.ok(!r.ok && [KAPSAM_METINLERI.en.YAZIM, ...(dil ? [] : [KAPSAM_METINLERI.tr.YAZIM])].includes(r.error!), `${k} ${ad} ${b}: ${JSON.stringify(r)}`);
        }
      // Personelin ek kalem kaydı sınırlı yöneticiye baştan kapalı (KAPSAMLI_EYLEMLER)
      if (KISILER[k].branchScoped) continue;
      const ek = (await panel.kisiyle(k, {}, () => saveStaffStockExtras(ay, [{ name: "Deneme ek kalem", unit: "ADET", qty: 2 }]))) as { ok: boolean };
      assert.equal(ek.ok, false, `${k}: ${JSON.stringify(ek)}`);
    }
    assert.deepEqual(await kalemler(), once);
    assert.deepEqual(await magazaEki(), []);
    // Kafede bugünkü gibi: kalem öne çekilir, ek kalem öbür kafenin son fiyatını alır; mağazanın eski satırının fiyatı taşınmaz
    await panel.db.insert(s.stockExtras).values({ month: panel.gecenAy, branchId: "nairobi", name: "Deneme mağaza eki", unit: "ADET", qty: 1, unitPrice: 5_000 });
    const one = (await panel.kisiyle("personel", {}, () => addCountItem(yeniKalem("marina", "Deneme ileri kalem")))) as { ok: boolean; data?: { id: number; existed: boolean } };
    assert.deepEqual([one.ok, one.data?.id, one.data?.existed], [true, ileri.id, true], JSON.stringify(one));
    const ek = await panel.kisiyle("personel", {}, () => saveStaffStockExtras(ay, [{ name: "Deneme ek kalem", unit: "ADET", qty: 2 }, { name: "Deneme mağaza eki", unit: "ADET", qty: 1 }], undefined, "marina"));
    assert.deepEqual(ek, { ok: true, data: [{ name: "Deneme ek kalem", unit: "ADET", qty: 2, priced: true }, { name: "Deneme mağaza eki", unit: "ADET", qty: 1, priced: false }] });
  });

  test("kasanın kişileri: mağazanın kasasında yalnız mağazanın hesapları, ne listede ne kimlikle; kafenin listesi bugünkü gibi", async () => {
    const { cashCounters, handoverAdmins } = await import("../src/server/data/cash-reports");
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const adlar = (xs: { name: string }[]) => xs.map((x) => x.name.replace("Deneme ", "")).sort();
    const say = (k: Kisi, b?: Sube) => panel.kisiyle(k, {}, async () => adlar(await cashCounters(b)));
    const kime = (k: Kisi, b: Sube) => panel.kisiyle(k, {}, async () => adlar(await handoverAdmins(b)));
    const ekip = ["IZ-nairobi hesap", "ikiMagaza", "l", "magazaHesabi", "magazaKanal", "magazaMuduru", "magazaPersoneli"].sort();
    for (const k of MAGAZA_HESAPLARI) {
      assert.deepEqual(await say(k, "nairobi"), ekip, k);
      assert.deepEqual(await kime(k, "nairobi"), ["ikiMagaza", "l", "magazaKanal"], k);
    }
    // Bütün şubeleri gören yönetici mağazanın raporunu kendi adıyla da girer: yöneticiler ona görünür, kafelerin personeli değil
    assert.deepEqual(await say("genel", "nairobi"), [...ekip, "genel"].sort());
    assert.deepEqual(await kime("genel", "nairobi"), ["genel", "ikiMagaza", "l", "magazaKanal"]);
    const kafe = ["IZ-tuzla hesap", "genel", "mudur", "n", "subesiz", "t"].sort();
    for (const k of ["genel", "mudur", "subesiz"] as const) assert.deepEqual(await say(k, "tuzla"), kafe, k);

    const rapor = (countedBy: number | null, ek: object = {}) => ({ date: panel.bugun, branchId: "nairobi", zNo: null, receipts: null, zTotal: 100, cash: 100, card: 0, mealCard: 0, online: 0, other: 0, openingCash: 283, cashIn: 0, cashOut: 0, cashOutNote: null, countedCash: 383, handedOver: 0, bankPos: null, offRevenue: null, note: "Deneme", countedBy, revision: 0, photos: [], ...ek }) as never;
    const gonder = async (k: Kisi, r: never) => (await panel.kisiyle(k, {}, () => submitCashReport(r))) as { ok: boolean; error?: string };
    const bugunku = and(eq(s.cashReports.date, panel.bugun), eq(s.cashReports.branchId, "nairobi"));
    for (const k of ["magazaPersoneli", "magazaHesabi", "magazaMuduru", "l"] as const)
      for (const kisi of ["subesiz", "personel", "mudur", "genel", "n"] as const) {
        assert.deepEqual(await gonder(k, rapor(panel.ids[kisi])), { ok: false, error: k === "l" ? "Sayan kişi bulunamadı; listeden seçin" : "The person who counted wasn’t found; choose from the list" }, `${k} sayan ${kisi}`);
        const teslim = await gonder(k, rapor(null, { handedOver: 10, handedTo: { kind: "user", id: panel.ids[kisi] } }));
        assert.equal(teslim.ok, false, `${k} kime ${kisi}`);
        assert.doesNotMatch(JSON.stringify(teslim), /Deneme/, `${k} kime ${kisi}`);
      }
    assert.deepEqual(await panel.db.select().from(s.cashReports).where(bugunku), []);
    // Mağazanın kendi kişisi yazılır; kafenin raporuna mağazanın kişisi yazılmaz
    const kendi = await gonder("magazaPersoneli", rapor(panel.ids.magazaMuduru, { handedOver: 10, handedTo: { kind: "user", id: panel.ids.l } }));
    assert.equal(kendi.ok, true, JSON.stringify(kendi));
    const [yazilan] = await panel.db.select().from(s.cashReports).where(bugunku);
    assert.deepEqual([yazilan.countedByName, yazilan.handedTo], ["Deneme magazaMuduru", "Deneme l"]);
    for (const kisi of ["magazaPersoneli", "l"] as const) assert.deepEqual(await gonder("mudur", { ...(rapor(panel.ids[kisi]) as object), branchId: "tuzla", openingCash: 83, countedCash: 183 } as never), { ok: false, error: "Sayan kişi bulunamadı; listeden seçin" }, `kafede sayan ${kisi}`);
    // Bütün şubeleri gören yönetici kendi adıyla
    const mombasa = await gonder("genel", { ...(rapor(null) as object), branchId: "mombasa", openingCash: 383, countedCash: 483 } as never);
    assert.equal(mombasa.ok, true, JSON.stringify(mombasa));
  });

  test("asistanın hafta kopyası: mağazanın kendi personeli ve o mağazayla sınırlı yöneticisi kopyalanır, kafenin personeli kopyalanmaz", async () => {
    const { MANAGER_TOOLS } = await import("../src/server/ai/assistant/tools");
    const { runToolUse } = await import("../src/server/ai/assistant/tool-adapter");
    const { userRef } = await import("../src/lib/vardiya");
    await panel.db.insert(s.shifts).values((["l", "magazaPersoneli", "subesiz"] as const).map((k) => ({ date: "2027-03-02", branchId: "nairobi", personRef: userRef(panel.ids[k]), userId: panel.ids[k], personName: `Deneme ${k}`, kind: "work" as const, startMin: 600, endMin: 900 })));
    const kime = { id: panel.ids.magazaMuduru, role: "manager", branchId: "nairobi" };
    const r = await panel.kisiyle("magazaMuduru", {}, oturumla(() => runToolUse(MANAGER_TOOLS, { id: "t", name: "vardiya_hafta_kopyala", input: { kaynakHafta: "2027-03-02", hedefHafta: "2027-03-09" } }, { ctx: { base: "http://localhost:3000", now: new Date(), user: kime } as never, timeoutMs: 60_000, onError: () => {} })));
    const metin = JSON.stringify(r);
    for (const kisi of ["l", "magazaPersoneli"]) assert.ok(metin.includes(`Deneme ${kisi} · Sal 9`), `${kisi}: ${metin}`);
    assert.doesNotMatch(metin, KAFE_KISILERI);
  });
});
