// Mağazanın Yardım'ı (src/lib/perakende/yardim-metin.ts, src/app/panel/yardim/magaza-yardim.tsx): seçili ya da okuyanın şubesi
// mağazaysa kafenin adımları ve soruları yerine mağazanınkiler, şubenin dilinde. Denetlenen: iki dil aynı içerik, ekranda
// olmayan düğme adı yazılmaz (ad ekranın kendi metninde ya da kasada geçer), kapalı ekranın sorusu ve bağlantısı çıkmaz,
// personele maliyet ve fark anlatılmaz, kafe sözcüğü sızmaz. Kafe şubesinin Yardım'ı değişmez.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { magazadaAcik, magazaMenusu, magazaYardimi, menuAdlari, metniCiz, yardimMagazasi } from "../src/app/panel/yardim/magaza-yardim";
import { textOf } from "../src/app/panel/yardim/faq-build";
import type { BranchRow } from "../src/lib/branches";
import type { Role } from "../src/lib/constants";
import { MAGAZA_YARDIM_METINLERI, magazaYardimMetinleri, YARDIM_ADIMLARI, YARDIM_EKRANLARI, YARDIM_GRUPLARI } from "../src/lib/perakende/yardim-metin";
import type { SubeDili } from "../src/lib/sube-tipi";

const KOK = join(process.cwd(), "src");
const TUM = ["barkod", "varyant", "stok", "malkabul", "sayim", "iade", "mobilpara", "haricikart", "musteri", "icdepo"];
const sube = (o: Partial<BranchRow> = {}): BranchRow =>
  ({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 4, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: TUM, ...o }) as BranchRow;
const KE = sube();
const TR = sube({ id: "izmir", name: "İzmir", country: "TR", currency: "TRY", locale: "tr" });
const ROLLER: readonly Role[] = ["staff", "manager", "admin"];
const DILLER: readonly SubeDili[] = ["tr", "en"];
const duz = (n: Parameters<typeof textOf>[0]) => textOf(n, () => undefined).replace(/\s+/g, " ").trim();
const kimlikler = (rol: Role, b: BranchRow) => magazaYardimi({ rol, sube: b, kisi: null }).gruplar.flatMap((g) => g.items.map((f) => f.id));
const metin = (rol: Role, b: BranchRow) => {
  const y = magazaYardimi({ rol, sube: b, kisi: null });
  return [...y.adimlar.map((a) => `${a.baslik} ${duz(a.govde)}`), ...y.gruplar.flatMap((g) => g.items.map((f) => `${g.title} ${f.q} ${duz(f.a)} ${f.links?.map((l) => l.label).join(" ") ?? ""}`))].join("\n");
};

test("yardimMagazasi: yalnız mağaza seçiliyken; kafede, Tümü'de ve kanalda null (kafenin Yardım'ı bugünkü gibi)", () => {
  const tuzla = sube({ id: "tuzla", name: "Tuzla", country: "TR", currency: "TRY", businessType: "kafe", sector: null, locale: "tr" });
  const online = sube({ id: "online", name: "Online", kind: "online", country: "TR", currency: "TRY", businessType: "kafe", sector: null, locale: "tr" });
  const kutuk = [tuzla, online, KE];
  assert.equal(yardimMagazasi("nairobi", KE, kutuk)?.id, "nairobi");
  assert.equal(yardimMagazasi("tuzla", tuzla, kutuk), null);
  assert.equal(yardimMagazasi("hepsi", null, kutuk), null);
  assert.equal(yardimMagazasi("online", null, kutuk), null);
  assert.equal(yardimMagazasi(null, KE, kutuk), null);
  assert.equal(yardimMagazasi("nairobi", KE, null), null);
  // Şubelerle sınırlı yönetici, "Tümü": şubelerinin hepsi mağaza (tip mağazanın), ilk açık mağaza
  assert.equal(yardimMagazasi("hepsi", KE, [sube({ id: "kapali", active: false }), KE])?.id, "nairobi");
});

test("iki dil aynı içerik: boş metin yok, işaretler aynı sayıda, yollar aynı", () => {
  const { tr, en } = MAGAZA_YARDIM_METINLERI;
  const yollar = (s: string) => [...s.matchAll(/\{yol:([^}]+)\}/g)].map((m) => m[1]);
  for (const g of YARDIM_GRUPLARI)
    for (const s of g.sorular) {
      for (const t of [tr, en]) {
        assert.ok(t.soru[s.id].s.trim(), s.id);
        // Adların listesi menüden yazılır; yalnız İngilizce mağazada çıkar
        if (s.id !== "menu-adlari") assert.ok(t.soru[s.id].c.trim(), s.id);
        assert.ok(t.soru[s.id].c.length <= 800, `${s.id}: ${t.soru[s.id].c.length} harf`);
      }
      if (s.id !== "menu-adlari") assert.doesNotMatch(en.soru[s.id].c, /undefined|NaN/);
    }
  for (const a of YARDIM_ADIMLARI) for (const t of [tr, en]) assert.ok(t.adim[a.id].metin && t.adim[a.id].metin.length <= 400, a.id);
  const ids = YARDIM_GRUPLARI.flatMap((g) => g.sorular.map((s) => s.id));
  assert.equal(new Set(ids).size, ids.length, "kimlik benzersiz");
  assert.deepEqual([...ids].sort(), Object.keys(tr.soru).sort(), "her metnin sorusu var");
  for (const t of [tr, en])
    for (const s of [...Object.values(t.soru).map((x) => x.c), ...Object.values(t.adim).map((x) => x.metin)])
      for (const y of yollar(s)) assert.ok((YARDIM_EKRANLARI as readonly string[]).includes(y), y);
  assert.equal(magazaYardimMetinleri("sw"), tr, "tanınmayan dil Türkçe");
  assert.equal(magazaYardimMetinleri(null), tr);
});

/** Kasanın (AsilPOS) ekranındaki adlar; kasanın dil sözlüğünden (shared/dil), oradaki ad değişince elle güncellenir */
const KASA_ADLARI: Readonly<Record<SubeDili, readonly string[]>> = {
  tr: ["Kasa", "Açılış nakdi", "Günü aç", "Farkın nedeni", "Gün sonu (Z)", "Günü kapat", "Kasayı say", "Devredecek nakit", "Günü yeniden aç", "Harcama ekle", "Teslim ekle", "Kasaya giriş", "Kasayı devret", "Ödeme al", "Öbür renk ve ebatlar", "M-Pesa kodu", "İşlemler", "Beklet", "Bekleyen satışlar", "Satışa devam et", "İade"],
  en: ["Till", "Opening cash", "Open the day", "Reason for the difference", "End of day (Z)", "Close day", "Count the till", "Carry-over cash", "Close the day", "Reopen the day", "Add expense", "Add cash drop", "Cash in", "Hand over till", "Take payment", "Other colours and sizes", "M-Pesa code", "Actions", "Hold sale", "Held sales", "Resume sale", "Return"],
};
/** Panelin mağazada da Türkçe olan ekranlarının düğmeleri: kaynakta aynen geçer */
const TURKCE_EKRANLAR = ["app/panel/kontrol/tabs.tsx", "app/panel/kontrol/duzenle/templates-client.tsx", "app/panel/kullanicilar/users-client.tsx", "app/panel/vardiya/page.tsx", "app/panel/vardiya/shift-grid.tsx"];

test("her koyu ad ekranda aynen var: mağaza ekranlarının metninde, kasada ya da panelin Türkçe ekranında", async () => {
  const dosyalar = [
    ...readdirSync(join(KOK, "lib/perakende")).filter((f) => f.includes("metin") && f !== "yardim-metin.ts").map((f) => `lib/perakende/${f}`),
    "lib/perakende/magaza-gunu.ts",
    "lib/barkod/metin.ts",
  ];
  const adlar: Record<SubeDili, Set<string>> = { tr: new Set(KASA_ADLARI.tr), en: new Set(KASA_ADLARI.en) };
  const gez = (v: unknown, dil: SubeDili) => {
    if (typeof v === "string") adlar[dil].add(v);
    else if (v && typeof v === "object") for (const x of Object.values(v)) gez(x, dil);
  };
  for (const d of dosyalar)
    for (const [k, m] of Object.entries((await import(join(KOK, d))) as Record<string, unknown>))
      for (const dil of DILLER) {
        if (typeof m === "function" && /Metinleri$/.test(k) && k !== "eslesmeMetinleri") gez((m as (dil: string) => unknown)(dil), dil);
        else if (m && typeof m === "object" && "tr" in m && "en" in m) gez((m as Record<SubeDili, unknown>)[dil], dil);
      }
  const turkce = TURKCE_EKRANLAR.map((d) => readFileSync(join(KOK, d), "utf8")).join("\n");
  const eksik: string[] = [];
  for (const dil of DILLER) {
    const t = MAGAZA_YARDIM_METINLERI[dil];
    for (const [id, s] of [...Object.entries(t.soru).map(([k, v]) => [k, v.c]), ...Object.entries(t.adim).map(([k, v]) => [k, v.metin])])
      for (const [, ad] of s.matchAll(/\*\*([^*]+)\*\*/g)) if (!adlar[dil].has(ad) && !turkce.includes(ad)) eksik.push(`${dil} ${id}: ${ad}`);
  }
  assert.deepEqual(eksik, []);
});

test("Kenya mağazası: İngilizce; sayım, mal kabul, stok çıkışı, Ürün bul, içe aktarma, stok özeti ve KDV; personelde mağazanın günü", () => {
  const admin = kimlikler("admin", KE);
  for (const id of ["sayim", "mal-kabul", "stok-cikisi", "urun-bul", "ice-aktar", "stok-ozeti", "kdv-kenya", "sayim-onay", "depolar", "depo-transferi", "bilinmeyen-barkod", "kamera", "liste-duzenle", "mpesa", "menu-adlari"]) assert.ok(admin.includes(id as never), id);
  assert.ok(!admin.includes("kdv-turkiye"));
  const personel = magazaYardimi({ rol: "staff", sube: KE, kisi: null });
  assert.equal(personel.dil, "en");
  assert.deepEqual(personel.adimlar.map((a) => a.id), YARDIM_ADIMLARI.map((a) => a.id));
  assert.equal(personel.gruplar[0].title, "At the till");
  for (const id of ["gun-ac", "satis", "okutma", "gun-sonu"]) assert.ok(kimlikler("staff", KE).includes(id), id);
  // Yetkilinin işleri personele çıkmaz, müdüre çıkar; yöneticininki müdüre çıkmaz
  for (const id of ["sayim-onay", "stok-ozeti", "urunler", "ice-aktar", "kdv-kenya", "depolar"]) {
    assert.ok(!kimlikler("staff", KE).includes(id), `personel: ${id}`);
    assert.ok(kimlikler("manager", KE).includes(id), `müdür: ${id}`);
  }
  for (const id of ["kacak", "hesap-ac", "liste-duzenle"]) assert.ok(!kimlikler("manager", KE).includes(id), `müdür: ${id}`);
  assert.doesNotMatch(metin("staff", KE), /purchase cost|difference in value|value of the (stock|difference)|expected stock/i);
});

test("Türkiye mağazası: Türkçe, kendi KDV sorusu; M-Pesa ve menü adları yok", () => {
  const ids = kimlikler("admin", TR);
  assert.ok(ids.includes("kdv-turkiye"));
  for (const yok of ["kdv-kenya", "mpesa", "menu-adlari"]) assert.ok(!ids.includes(yok), yok);
  assert.equal(magazaYardimi({ rol: "admin", sube: TR, kisi: null }).dil, "tr");
  assert.doesNotMatch(metin("staff", TR), /alış maliyet|para değeri|stoğun değeri/i);
});

test("kafeye özgü iş ve ekran adı mağazanın Yardım'ında yok", () => {
  for (const rol of ROLLER) {
    assert.doesNotMatch(metin(rol, TR), /Bar ekranı|karaoke|reçete|zayi|ikram|hammadde|barista|garson|ModPOS|Tuzla|Marina/i, rol);
    assert.doesNotMatch(metin(rol, KE), /bar screen|karaoke|recipe|barista|ingredient|table call|Tuzla|Marina/i, rol);
  }
});

test("kapalı özellik ve ekran anlatılmaz: depo kapalıyken depo, stok kapalıyken stok soruları ve adımları yok", () => {
  const deposuz = kimlikler("admin", sube({ features: TUM.filter((f) => f !== "icdepo") as never }));
  for (const yok of ["depolar", "depo-transferi"]) assert.ok(!deposuz.includes(yok), yok);
  assert.ok(deposuz.includes("mal-kabul"));
  const stoksuz = magazaYardimi({ rol: "admin", sube: sube({ features: ["barkod"] as never }), kisi: null });
  const ids = stoksuz.gruplar.flatMap((g) => g.items.map((f) => f.id));
  for (const yok of ["sayim", "mal-kabul", "stok-cikisi", "stok-ozeti", "urunler", "urun-bul", "iade", "mpesa"]) assert.ok(!ids.includes(yok), yok);
  for (const var_ of ["gun-ac", "gun-sonu", "liste-doldur", "vardiya"]) assert.ok(ids.includes(var_), var_);
  assert.deepEqual(stoksuz.adimlar.map((a) => a.id), ["acilis", "gun-sonu", "kapanis"]);
});

test("her bağlantı ve metindeki her yol okuyana açık ve menüsünde; personelin mağazasında menü adı şubenin diliyle eşleşir", () => {
  for (const b of [KE, TR])
    for (const rol of ROLLER) {
      const acik = magazadaAcik(rol, b, null);
      const agac = magazaMenusu(rol, b, null);
      const y = magazaYardimi({ rol, sube: b, kisi: null });
      for (const h of [...y.adimlar.map((a) => a.href), ...y.gruplar.flatMap((g) => g.items.flatMap((f) => f.links?.map((l) => l.href) ?? []))]) assert.ok(acik(h), `${b.id} ${rol}: ${h}`);
      for (const f of y.gruplar.flatMap((g) => g.items)) {
        const s = f.id === "menu-adlari" ? "" : y.t.soru[f.id as keyof typeof y.t.soru].c;
        for (const [, h] of s.matchAll(/\{yol:([^}]+)\}/g)) {
          assert.ok(acik(h), `${rol} ${f.id}: ${h}`);
          // Yol menüden çözülür: İngilizce metinde de menüdeki Türkçe ad yazar
          assert.notEqual(duz(metniCiz(`{yol:${h}}`, agac, y.t)), "", h);
        }
      }
    }
  // İngilizce mağazanın menüsündeki her ekranın İngilizce adı yazılı (yeni ekran eklenince ad da eklenir)
  for (const rol of ROLLER) {
    const agac = magazaMenusu(rol, KE, null);
    const hepsi = agac.flatMap((n) => (n.children ?? [n]).map((c) => c.href!)).filter((h) => !h.startsWith("/panel/yardim"));
    assert.deepEqual(hepsi.filter((h) => !menuAdlari(agac, magazaYardimMetinleri("en")).some((m) => m.href === h)), [], rol);
  }
});

test("sayfalar: mağazada mağazanın Yardım'ı, kafede bugünkü içerik; mağaza dalı oturum denetiminden sonra", () => {
  const oku = (p: string) => readFileSync(join(KOK, "app/panel/yardim", p), "utf8");
  assert.match(oku("page.tsx"), /await requireAdmin\("isletme"\);[\s\S]{0,300}if \(magaza\) return <ShopHelpContent sube=\{magaza\} \/>;/);
  assert.match(oku("personel/page.tsx"), /await requireUser\("sube"\);[\s\S]{0,1200}if \(magaza\) return <StaffShopHelp/);
  // Mağaza dalı yalnız mağazada: kafe metni, yöneticinin sayfası personelinkine girmez
  assert.doesNotMatch(oku("magaza-yardim.tsx"), /from "(@\/server\/|\.\/personel|\.\/page)/);
});
