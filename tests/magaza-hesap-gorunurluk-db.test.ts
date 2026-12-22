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

import { sql } from "drizzle-orm";

import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";

import { izler, KAFE_MALZEMESI, katalogIzi, KISILER, SAYFALAR, sizinti, SUBELER, supurmeKur, type Kisi, type Sube, type Supurme } from "./helpers/panel-supurmesi";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
/** Mağazanın hesapları; `l` yalnız o mağazayla sınırlı yönetici */
const MAGAZA_HESAPLARI = ["magazaMuduru", "magazaPersoneli", "magazaHesabi", "l"] as const satisfies readonly Kisi[];
const HESAPLAR = [...MAGAZA_HESAPLARI, "subesiz"] as const satisfies readonly Kisi[];
const KATALOG = katalogIzi([KAFE_MALZEMESI, "Deneme latte", "Deneme kahve", "Deneme tedarikçi", "Ortak deneme"].join("|"));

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
  const sorun = (k: Kisi, agac: string) => [...sizinti({ agac }, k), ...(k === "subesiz" ? [] : (KATALOG.exec(agac) ?? []))];
  /** Kişinin göremediği bir şube (seçimde ve adreste denenir) */
  const gizli = (k: Kisi): Sube[] => SUBELER.filter((b) => !KISILER[k].gorur.includes(b));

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
    const uclar = ["canli", "export", "faturalar/[id]/belge", "faturalar/[id]/kalemler", "foto/[id]", "hammaddeler/[id]/fiyatlar", "kontrol/pdf", "magaza/sayim/belge", "magaza/sayim/sozluk", "muhasebe/paket", "muhasebe/yabanci-aylik", "personel/belge/[id]", "vardiya/pdf"];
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
    };
    assert.deepEqual(MANAGER_TOOLS.map((t) => t.name).sort(), Object.keys(girdiler).sort(), "yeni araç süpürmeye girsin");
    const kime = { id: panel.ids.magazaMuduru, role: "manager", branchId: "nairobi" };
    const sorunlar: string[] = [];
    let kendi = 0;
    for (const [name, liste] of Object.entries(girdiler))
      for (const g of liste)
        for (const sube of [undefined, "Nairobi", "Tuzla", "tümü"]) {
          const r = await panel.kisiyle("magazaMuduru", { cerez: "tuzla" }, () => runToolUse(MANAGER_TOOLS, { id: "t", name, input: { ...g, ...(sube ? { sube } : {}) } }, { ctx: { base: "http://localhost:3000", now: new Date(), user: kime } as never, timeoutMs: 60_000, onError: () => {} }));
          const metin = JSON.stringify(r);
          // Müdürün yazdığı şube adı ret cümlesinde aynen döner ("Şube bulunamadı: “Tuzla”")
          sorunlar.push(...sorun("magazaMuduru", metin.replaceAll("“Tuzla”", "")).map((x) => `${name} (${sube}): ${x}`));
          for (const kisi of ["Deneme subesiz", "Deneme personel", "Deneme genel"]) if (metin.includes(kisi)) sorunlar.push(`${name} (${sube}): ${kisi}`);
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
      return out;
    };
    // Rolü yönetici olan kapı (requireAdmin) bu hesaplara baştan kapalı: yalnız yetenekle ya da girişle açılan eylemler
    const eylemler: { ad: string; fn: (...a: unknown[]) => unknown }[] = [];
    for (const f of readdirSync("src/server/actions").filter((f) => f.endsWith(".ts") && f !== "auth.ts")) {
      const kaynak = readFileSync(`src/server/actions/${f}`, "utf8");
      const parcalar = kaynak.split(/^export async function /m).slice(1);
      const acik = parcalar.filter((p) => /require(?:Can|User)\(/.exec(p.slice(0, 1500)) && !/^[\s\S]*?requireAdmin/.test(p.slice(0, p.search(/require(?:Can|User)\(/)))).map((p) => /^\w+/.exec(p)![0]);
      if (!acik.length) continue;
      const modul = (await import(`../src/server/actions/${f}`)) as Record<string, (...a: unknown[]) => unknown>;
      for (const ad of acik) if (typeof modul[ad] === "function") eylemler.push({ ad: `${f} ${ad}`, fn: modul[ad] });
    }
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
          for (const b of k === "subesiz" ? ["nairobi"] : ["tuzla", "mombasa"]) {
            const nesne = (id: number) => ({ id, branchId: b, branch: b, sube: b, subeId: b, date: panel.dun, day: panel.dun, week: panel.bugun, month: panel.ay, dateFrom: panel.dun, dateTo: panel.dun, name: "Deneme yazım", title: "Deneme yazım", reason: "Deneme yazım", kind: "zayi", qty: 1, unit: "adet", amount: 5, rows: [], items: [], tur: "sayim", kapsam: "tam", templateId: id, itemId: id });
            const denemeler: unknown[][] = [[b], [b, "IZ"], ...[1, 2, 3, 4].flatMap((id) => [[id], [b, id], [nesne(id)]])];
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
});
