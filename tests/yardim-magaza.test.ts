// Mağazanın Yardım'ı (src/lib/perakende/yardim-metin.ts, src/app/panel/yardim/magaza-yardim.tsx): seçili ya da okuyanın şubesi
// mağazaysa kafenin adımları ve soruları yerine mağazanınkiler, şubenin dilinde. Denetlenen: iki dil aynı içerik, ekranda
// olmayan düğme adı yazılmaz (ad ekranın kendi metninde ya da kasada geçer), kapalı ekranın sorusu ve bağlantısı çıkmaz,
// personele maliyet ve fark anlatılmaz, kafe sözcüğü sızmaz. Kafe şubesinin Yardım'ı değişmez.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { kontrolMetin } from "../src/app/panel/kontrol/kontrol-metin";
import { vardiyaMetin } from "../src/app/panel/vardiya/vardiya-metin";
import { magazadaAcik, magazaMenusu, magazaYardimi, menuAdlari, metniCiz, yardimMagazasi } from "../src/app/panel/yardim/magaza-yardim";
import { textOf } from "../src/app/panel/yardim/faq-build";
import type { BranchRow } from "../src/lib/branches";
import { can, homeFor } from "../src/lib/roles";
import type { Role } from "../src/lib/constants";
import { bolumAdiMetinleri } from "../src/lib/perakende/bolum-adi-metin";
import { numaraliBolum } from "../src/lib/perakende/bolum-numarasi";
import { MAGAZA_YARDIM_METINLERI, magazaYardimMetinleri, YARDIM_ADIMLARI, YARDIM_EKRANLARI, YARDIM_GRUPLARI } from "../src/lib/perakende/yardim-metin";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { onayKasaMetin } from "../src/lib/onaylar-kasa-metin";
import { okutmaKabuguMetin } from "../src/lib/perakende/okutma-kabugu-metin";
import { sayimDosyaMetinleri } from "../src/lib/perakende/sayim-dosya-metin";
import { barkodMetinleri } from "../src/lib/barkod/metin";
import { magazaKasaSorulari, magazaMudurIsleri } from "../src/app/panel/yardim/personel/magaza-kasa";
import { MANAGER_HELP } from "../src/app/panel/yardim/personel/mudur";
import { STAFF_FAQ_GROUPS, staffPathText } from "../src/app/panel/yardim/personel/content";
import { ICE_GERI_ALMA_GUN } from "../src/lib/perakende/ice-aktarma-dosya";
import { urunMetinleri } from "../src/lib/perakende/urun-metin";
import type { SubeDili } from "../src/lib/sube-tipi";

const KOK = join(process.cwd(), "src");
const TUM = ["barkod", "varyant", "stok", "malkabul", "sayim", "iade", "mobilpara", "haricikart", "musteri", "icdepo", "etiket"];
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
  // Sayfanın başlığı ve menü kartı kafeyle ortak: Türkçesi bugünkü
  assert.deepEqual(tr.sayfa, { baslik: "Yardım", aciklama: "Ekranlarınızda ne yapılır, adım adım", yoneticiAciklama: "Ne zaman ne yapılır, sık sorular, formüller ve menüdeki ekranlar.", personelinki: "Personelin Yardım'ı" });
  assert.deepEqual([tr.ekranlar.sayfalari("Menü"), tr.ekranlar.sekmeleri("Menü"), en.ekranlar.baslik, en.sayfa.baslik], ["Menü sayfaları", "Menü sekmeleri", "Screens", "Help"]);
  assert.equal(magazaYardimMetinleri("sw"), tr, "tanınmayan dil Türkçe");
  assert.equal(magazaYardimMetinleri(null), tr);
});

/** Kasanın (AsilPOS) ekranındaki adlar; kasanın dil sözlüğünden (shared/dil), oradaki ad değişince elle güncellenir */
const KASA_ADLARI: Readonly<Record<SubeDili, readonly string[]>> = {
  tr: ["Yönetim", "Ürünler", "Menüyü yenile", "Kasa", "Açılış nakdi", "Günü aç", "Farkın nedeni", "Gün sonu (Z)", "Günü kapat", "Kasayı say", "Devredecek nakit", "Günü yeniden aç", "Harcama", "Teslim", "Kasaya giriş", "Kasayı devret", "Ödeme al", "Öbür renk ve ebatlar", "M-Pesa kodu", "İşlemler", "Beklet", "Bekleyen satışlar", "Geri çağır", "İade"],
  en: ["Admin", "Products", "Refresh products", "Till", "Opening cash", "Open the day", "Reason for the difference", "End of day (Z)", "Close day", "Count the till", "Carry-over cash", "Close the day", "Reopen the day", "Expense", "Cash drop", "Cash in", "Hand over till", "Take payment", "Other colours and sizes", "M-Pesa code", "Actions", "Hold sale", "Held sales", "Recall", "Return"],
};
/** Panelin, dil seçmeyen yöneticide mağazada da Türkçe olan ekranlarının düğmeleri: kaynakta aynen geçer */
const TURKCE_EKRANLAR = ["app/panel/kontrol/kontrol-metin.ts", "app/panel/kullanicilar/users-client.tsx", "lib/onaylar-kasa-metin.ts", "app/panel/vardiya/vardiya-metin.ts"];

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
  // Mal kabulün dosya ekranı sayımınkinin farkları: ikinci değişkenle gelir
  for (const dil of DILLER) gez(sayimDosyaMetinleri(dil, "mal_kabul"), dil);
  // Bölümün adını sistem verir: hazır üç bölüm ve listenin altındaki düğme, ekrandaki işlevlerden
  for (const dil of DILLER) for (const ad of [1, 2, 3].map((n) => numaraliBolum(dil, n)).concat(bolumAdiMetinleri(dil).yeniEkle(numaraliBolum(dil, 4)))) adlar[dil].add(ad);
  for (const dil of DILLER) gez(okutmaKabuguMetin(dil), dil);
  // Düğme olmayan metinler: arama sürerken görünen yazı düğme adı diye yazılmaz
  for (const dil of DILLER) adlar[dil].delete(urunMetinleri(dil).bul);
  const turkce = TURKCE_EKRANLAR.map((d) => readFileSync(join(KOK, d), "utf8")).join("\n");
  const eksik: string[] = [];
  for (const dil of DILLER) {
    const t = MAGAZA_YARDIM_METINLERI[dil];
    for (const [id, s] of [...Object.entries(t.soru).map(([k, v]) => [k, v.c]), ...Object.entries(t.adim).map(([k, v]) => [k, v.metin])])
      for (const [, ad] of s.matchAll(/\*\*([^*]+)\*\*/g)) if (!adlar[dil].has(ad) && !turkce.includes(ad)) eksik.push(`${dil} ${id}: ${ad}`);
  }
  assert.deepEqual(eksik, []);
});

/** Ekranda yazısı görünmeyen (yalnız simge, en azından telefonda) düğmeler: metin simgeyi de söyler */
test("yalnız simge olan düğme simgesiyle anlatılır: klavye, kamera, fener, bekleyen satışlar", () => {
  for (const dil of DILLER) {
    const b = barkodMetinleri(dil);
    const cevaplar = Object.entries(MAGAZA_YARDIM_METINLERI[dil].soru).map(([id, v]) => [id, v.c] as const);
    for (const ad of [b.klavyeAc, b.kameraAc, b.kameraFenerAc, dil === "tr" ? "Bekleyen satışlar" : "Held sales"]) {
      const gecen = cevaplar.filter(([, c]) => c.includes(`**${ad}**`));
      assert.ok(gecen.length > 0, `${dil}: ${ad} anlatılmıyor`);
      for (const [id, c] of gecen)
        for (const cumle of c.split(/(?<=[.:;]) /).filter((x) => x.includes(`**${ad}**`))) assert.match(cumle, dil === "tr" ? /simge/ : /icon/, `${dil} ${id}: ${ad}`);
    }
  }
});

test("cevaplar ekranın ve kuralın dediğini söyler: elle kod, geri çağırma, giriş ekranı, profil, vergi alanı, geri alma, geç okutma", () => {
  const { tr, en } = MAGAZA_YARDIM_METINLERI;
  const urun = { tr: urunMetinleri("tr"), en: urunMetinleri("en") };
  // Ürün bul: elle yazılan kod Enter ile gider, düğme yalnız ad aramasında
  for (const [t, m] of [[tr, urun.tr], [en, urun.en]] as const) {
    assert.match(t.soru["urun-bul"].c, /Enter/);
    assert.ok(t.soru["urun-bul"].c.includes(`**${m.ara}**`));
    // Vergi kodu alanı kapalı bölümün içinde: bölümün adı önce geçer
    const kdv = t.soru["kdv-kenya"].c;
    assert.ok(kdv.indexOf(`**${m.kra}**`) > 0 && kdv.indexOf(`**${m.kra}**`) < kdv.indexOf(`**${m.vergiKodu}**`));
    assert.ok(t.soru["ice-aktar"].c.includes(String(ICE_GERI_ALMA_GUN)));
  }
  assert.match(en.soru["ice-aktar"].c, /only the latest import/);
  assert.match(tr.soru["ice-aktar"].c, /yalnız son yükle/);
  // Yöneticinin giriş ekranı Genel bakış (src/lib/roles.ts homeFor), profil menüsü bilgisayarda sağ üstte (top-actions.tsx)
  assert.equal(homeFor("admin"), "/panel");
  for (const rol of ["staff", "manager"] as const) assert.equal(homeFor(rol), "/panel/bugun");
  assert.match(en.soru.bugun.c, /for staff and managers it opens when you sign in/);
  assert.match(tr.soru.bugun.c, /personelde ve müdürde girişte/);
  assert.match(en.soru.hesabim.c, /administrators.*top right/);
  assert.match(tr.soru.hesabim.c, /yöneticide.*sağ üst/);
  // Geç gelen okutma sayım onaylanana dek yazılır
  assert.match(en.soru["sayim-bitir"].c, /until the count is approved/);
  assert.match(tr.soru["sayim-bitir"].c, /onaylanana dek/);
});

test("vardiya: personele kendi haftası, yetkiliye planı yazmak; tabloda olmayan kişi ve elle yazma adımları söylenir", () => {
  for (const b of [KE, TR]) {
    assert.ok(kimlikler("staff", b).includes("vardiya"), b.id);
    assert.ok(!kimlikler("staff", b).includes("vardiya-yaz"), b.id);
    // "Benim haftam" yalnız planı yazamayanın ekranında (shift-grid.tsx canEdit): yetkiliye o soru çıkmaz, ekranın bağlantısı kalır
    for (const rol of ["manager", "admin"] as const) {
      assert.ok(!kimlikler(rol, b).includes("vardiya"), `${b.id} ${rol}`);
      const yaz = magazaYardimi({ rol, sube: b, kisi: null }).gruplar.flatMap((g) => g.items).find((f) => f.id === "vardiya-yaz");
      assert.deepEqual(yaz?.links?.map((l) => l.href), ["/panel/vardiya"], `${b.id} ${rol}`);
    }
  }
  for (const dil of DILLER) {
    const c = MAGAZA_YARDIM_METINLERI[dil].soru["vardiya-yaz"].c;
    // Boş haftada tabloda kimse yok, hazır vardiyası olan şubede kutular seçerek açılır: iki adım da saatten önce
    for (const ad of ["Bu hafta yazılmayanlar", "Elle yaz"]) assert.ok(c.includes(`**${ad}**`) && c.indexOf(`**${ad}**`) < c.indexOf("10-18"), `${dil}: ${ad}`);
  }
  assert.match(MAGAZA_YARDIM_METINLERI.tr.soru.vardiya.c, /haftanız yazılınca/);
  assert.match(MAGAZA_YARDIM_METINLERI.en.soru.vardiya.c, /once your shifts for the week are written/);
});

test("Ürün bul: sayımda gizlenen stok yalnız personelin (stok.onay yetkisi olan görür)", () => {
  assert.ok(!can("staff", "stok.onay"));
  for (const rol of ["manager", "admin"] as const) assert.ok(can(rol, "stok.onay"), rol);
  assert.match(MAGAZA_YARDIM_METINLERI.tr.soru["urun-bul"].c, /Sayım sürerken sayılan ürünün stoğu personele gösterilmez/);
  assert.match(MAGAZA_YARDIM_METINLERI.en.soru["urun-bul"].c, /While a count is running, staff don't see the stock of the products being counted/);
});

test("okutma: kamera penceresindeki düzeltme de anlatılır (eksi ve adet), sayfanın düğmeleri pencerede yok", () => {
  const { tr, en } = MAGAZA_YARDIM_METINLERI;
  assert.match(tr.soru.okutma.c, /Kamera penceresinde[^.]*−[^.]*sayı/);
  assert.match(en.soru.okutma.c, /In the camera window[^.]*−[^.]*number/);
  const pencere = ["kamera-okutma.tsx", "kamera-listesi.tsx"].map((d) => readFileSync(join(KOK, "components/barkod", d), "utf8")).join("\n");
  for (const im of ["data-kamera-azalt", "data-kamera-adet"]) assert.ok(pencere.includes(im), im);
});

test("Türkiye mağazası: kasa raporunun soruları ve müdürün kartı mağazanın sözcüğüyle, kafenin işi yok; kafede aynı", () => {
  const kafeSozu = /(?<!\p{L})kafe|zayi|ikram|karaoke|reçete|Bar ekranı|masa çağrı|siteden/iu;
  const gruplar = magazaKasaSorulari(TR, () => true);
  const ids = gruplar.flatMap((g) => g.items.map((f) => f.id));
  for (const id of ["kasa-aksam", "kasa-gec", "kasa-kapali", "isteklerim"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("kasa-fiyatlar"), "mağazanın fiyatı kasaya kendiliğinden gider");
  for (const g of gruplar) for (const f of g.items) assert.doesNotMatch(`${g.title} ${f.q} ${textOf(f.a, staffPathText)}`, kafeSozu, f.id);
  const kapali = gruplar.flatMap((g) => g.items).find((f) => f.id === "kasa-kapali")!;
  assert.match(textOf(kapali.a, staffPathText), /Mağaza kapalıydı/);
  const isler = magazaMudurIsleri(TR);
  assert.deepEqual(isler.map((m) => m.href), MANAGER_HELP.map((m) => m.href));
  for (const m of isler) assert.doesNotMatch(`${m.title} ${textOf(m.body, () => undefined)}`, kafeSozu, m.href);
  assert.match(textOf(isler[0].body, () => undefined), /mağaza kapalıydı/);
  // Kafenin metni yerinde
  assert.match(textOf(STAFF_FAQ_GROUPS[0].items.find((f) => f.id === "kasa-kapali")!.a, staffPathText), /zayi, açılan liste, karaoke/);
  assert.match(textOf(MANAGER_HELP[1].body, () => undefined), /zayi \/ ikram[\s\S]*reçete önerileri ve karaoke/);
  // Sayfa ekranı kapalı olanı sormaz
  assert.deepEqual(magazaKasaSorulari(TR, () => false), []);
});

test("Kenya mağazası: İngilizce; sayım, mal kabul, stok çıkışı, Ürün bul, içe aktarma, stok özeti ve KDV; personelde mağazanın günü", () => {
  const admin = kimlikler("admin", KE);
  for (const id of ["sayim", "mal-kabul", "stok-cikisi", "urun-bul", "ice-aktar", "stok-ozeti", "kdv-kenya", "sayim-onay", "depolar", "bolumler", "depo-bolumleri", "bolum-sec", "bolum-tasi", "bolum-sayimi", "bolum-sayimi-onay", "depo-transferi", "bilinmeyen-barkod", "kamera", "liste-duzenle", "mpesa", "menu-adlari"]) assert.ok(admin.includes(id as never), id);
  assert.ok(!admin.includes("kdv-turkiye"));
  const personel = magazaYardimi({ rol: "staff", sube: KE, kisi: null });
  assert.equal(personel.dil, "en");
  assert.deepEqual(personel.adimlar.map((a) => a.id), YARDIM_ADIMLARI.map((a) => a.id));
  assert.equal(personel.gruplar[0].title, "At the till");
  for (const id of ["gun-ac", "satis", "okutma", "gun-sonu"]) assert.ok(kimlikler("staff", KE).includes(id), id);
  // Yetkilinin işleri personele çıkmaz, müdüre çıkar; yöneticininki müdüre çıkmaz
  for (const id of ["sayim-onay", "stok-ozeti", "urunler", "ice-aktar", "kdv-kenya", "depolar", "bolumler", "depo-bolumleri", "bolum-sayimi-onay"]) {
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

test("kişinin dili: seçen mağazanın Yardım'ını kendi dilinde okur, menüdeki adlar menünün dilinde", () => {
  // Menüsü İngilizce olan kişiye menü adlarının karşılığı listelenmez, yol ekrandaki menü gibi yazılır
  const en = magazaYardimi({ rol: "manager", sube: TR, kisi: null, dil: "en", menuDili: "en" });
  assert.equal(en.gruplar[0].title, "At the till");
  assert.ok(!en.gruplar.flatMap((g) => g.items).some((f) => f.id === "menu-adlari"));
  assert.ok(en.gruplar.every((g) => g.items.length));
  const agac = magazaMenusu("manager", KE, null);
  const yol = (menuDili?: SubeDili) => duz(metniCiz("{yol:/panel/kontrol}", agac, en.t, menuDili));
  assert.equal(yol("en"), "Checklists");
  assert.equal(yol(), "Kontrol listeleri");
  // Türkçe seçen kişi İngilizce mağazada Türkçe okur
  const tr = magazaYardimi({ rol: "manager", sube: KE, kisi: null, dil: "tr", menuDili: "tr" });
  assert.equal(tr.t, MAGAZA_YARDIM_METINLERI.tr);
  assert.ok(tr.gruplar.flatMap((g) => g.items).some((f) => f.id === "kdv-kenya"), "sorular mağazanın ülkesine göre");
  // Menü dili verilmezse Türkçe
  assert.deepEqual(kimlikler("manager", KE), magazaYardimi({ rol: "manager", sube: KE, kisi: null, dil: "en", menuDili: "tr" }).gruplar.flatMap((g) => g.items.map((f) => f.id)));
});

test("İngilizce Yardım düğmeyi okuyanın ekranındaki adıyla söyler: ekranı Türkçe olana Türkçesi ve karşılığı, İngilizce olana İngilizcesi", () => {
  const cevap = (menuDili: SubeDili | undefined, id: string) =>
    (["manager", "staff"] as const)
      .flatMap((rol) => magazaYardimi({ rol, sube: KE, kisi: null, dil: "en", menuDili }).gruplar.flatMap((g) => g.items))
      .filter((f) => f.id === id)
      .map((f) => `${f.q} ${duz(f.a)}`)[0];
  const [k, v] = [kontrolMetin, vardiyaMetin];
  // Ekranın adı → sorunun düğmeleri; `en` yarısı İngilizce, `tr` yarısı Türkçe ekranda yazar
  const adlar: Record<string, (d: SubeDili) => string[]> = {
    "liste-gecmis": (d) => [k[d].gecmis],
    vardiya: (d) => [v[d].benimHaftam],
    "vardiya-yaz": (d) => [v[d].buHaftaYazilmayanlar, v[d].elleYaz, v[d].kisiEkle],
  };
  for (const [id, ad] of Object.entries(adlar)) {
    for (const x of ad("tr")) {
      assert.ok(cevap("tr", id).includes(x) && cevap(undefined, id).includes(x), `${id}: ${x}`);
      assert.ok(!cevap("en", id).includes(x), `${id}: ${x}`);
    }
    for (const x of ad("en")) assert.ok(cevap("en", id).includes(x), `${id}: ${x}`);
  }
  assert.match(cevap("tr", "vardiya-yaz"), /^Writing the rota .*S, A and İ buttons.*\(copy last week\)/);
  assert.match(cevap("en", "vardiya-yaz"), /^Writing the shift plan .*M, E and O buttons/);
  // Onaylar ekranının düğmeleri: personelin isteği
  assert.match(cevap("tr", "istek-onay"), /press Onayla \(approve\) or Reddet \(reject\)/);
  for (const ad of ["onayla", "reddet", "duzeltipOnayla"] as const) assert.ok(cevap("en", "istek-onay").includes(onayKasaMetin.en[ad]) && !cevap("en", "istek-onay").includes(onayKasaMetin.tr[ad]), ad);
  // Ekranı İngilizce olan müdürün ve personelin Yardım'ında hiç Türkçe yok
  for (const rol of ["manager", "staff"] as const) {
    const y = magazaYardimi({ rol, sube: KE, kisi: null, dil: "en", menuDili: "en" });
    const hepsi = [...y.adimlar.map((a) => `${a.baslik} ${duz(a.govde)}`), ...y.gruplar.flatMap((g) => g.items.map((f) => `${g.title} ${f.q} ${duz(f.a)} ${f.links?.map((l) => l.label).join(" ") ?? ""}`))];
    assert.deepEqual(hepsi.filter((x) => turkceKalanlar(x, TURKCE_ASCII).length), [], rol);
  }
  // Düzenleme sorusu yalnız yöneticinin
  const duzenle = (d: SubeDili) => duz(magazaYardimi({ rol: "admin", sube: KE, kisi: null, dil: "en", menuDili: d }).gruplar.flatMap((g) => g.items).find((f) => f.id === "liste-duzenle")!.a);
  assert.match(duzenle("tr"), /Listeler \(lists\) › Yeni liste \(new list\)/);
  assert.match(duzenle("en"), /› Checklists › New checklist/);
  // İngilizce metindeki her koyu ad ekranın İngilizce kataloğunda
  const ekranda = new Set([...Object.values(k.en), ...Object.values(v.en)].filter((x): x is string => typeof x === "string"));
  const en = magazaYardimMetinleri("en", "en").soru;
  for (const id of ["liste-gecmis", "liste-duzenle", "vardiya", "vardiya-yaz"] as const)
    for (const [, ad] of en[id].c.matchAll(/\*\*([^*]+)\*\*/g)) if (ad !== "PDF") assert.ok(ekranda.has(ad), `${id}: ${ad}`);
  // Öteki sorular iki okuyanda aynı
  const oz = magazaYardimMetinleri("en").soru;
  assert.deepEqual(Object.keys(oz).filter((id) => oz[id as keyof typeof oz] !== en[id as keyof typeof en]).sort(), ["istek-onay", "liste-duzenle", "liste-gecmis", "vardiya", "vardiya-yaz"]);
});

test("kafeye özgü iş ve ekran adı mağazanın Yardım'ında yok", () => {
  for (const rol of ROLLER) {
    assert.doesNotMatch(metin(rol, TR), /Bar ekranı|karaoke|reçete|zayi|ikram|hammadde|barista|garson|ModPOS|Tuzla|Marina/i, rol);
    assert.doesNotMatch(metin(rol, KE), /bar screen|karaoke|recipe|barista|ingredient|table call|Tuzla|Marina/i, rol);
  }
});

test("kapalı özellik ve ekran anlatılmaz: depo kapalıyken depo, stok kapalıyken stok soruları ve adımları yok", () => {
  const deposuz = kimlikler("admin", sube({ features: TUM.filter((f) => f !== "icdepo") as never }));
  for (const yok of ["depolar", "depo-transferi", "depo-bolumleri", "bolum-sec", "bolum-tasi", "bolum-sayimi", "bolum-sayimi-onay"]) assert.ok(!deposuz.includes(yok), yok);
  assert.ok(deposuz.includes("mal-kabul"));
  assert.ok(deposuz.includes("bolumler"), "mağazanın bölümleri depo özelliği istemez");
  // Etiket özelliği kapalı mağazada "Etiket bas" yok, sorusu da yok; açıkken yalnız ürünü düzenleyebilene
  assert.ok(!kimlikler("admin", sube({ features: TUM.filter((f) => f !== "etiket") as never })).includes("etiket"));
  for (const b of [KE, TR]) {
    for (const rol of ["manager", "admin"] as const) assert.ok(kimlikler(rol, b).includes("etiket"), `${b.id} ${rol}`);
    assert.ok(!kimlikler("staff", b).includes("etiket"), b.id);
  }
  const stoksuz = magazaYardimi({ rol: "admin", sube: sube({ features: ["barkod"] as never }), kisi: null });
  const ids = stoksuz.gruplar.flatMap((g) => g.items.map((f) => f.id));
  for (const yok of ["sayim", "mal-kabul", "stok-cikisi", "stok-ozeti", "urunler", "urun-bul", "etiket", "iade", "mpesa"]) assert.ok(!ids.includes(yok), yok);
  for (const var_ of ["gun-ac", "gun-sonu", "liste-doldur", "vardiya-yaz"]) assert.ok(ids.includes(var_), var_);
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
  // Başlık da içerik de aynı şubeden; içerik okunurken başlık okuyanın dilinde görünür
  assert.match(oku("page.tsx"), /await requireAdmin\("isletme"\);[\s\S]{0,700}<YoneticiYardimBasligi magaza=\{magaza\} \/>\s+<Suspense fallback=\{<PageSkeleton rows=\{6\} \/>\}>\{magaza \? <ShopHelpContent sube=\{magaza\} \/> : <HelpContent \/>\}/);
  assert.match(oku("personel/page.tsx"), /await requireUser\("sube"\);[\s\S]{0,1200}if \(magaza\) return <StaffShopHelp/);
  // Şube kütüğü okunamazsa yöneticinin Yardım'ı bugünkü içerikle açılır; ön getirme çiziminin bitişi yutulmaz
  assert.match(oku("page.tsx"), /selectedBranchRow\(\)\.catch\([\s\S]{0,120}onGetirmeBitti\(e\)\) throw e;\s*return null;/);
  // Mağaza dalı yalnız mağazada: kafe metni, yöneticinin sayfası personelinkine girmez
  assert.doesNotMatch(oku("magaza-yardim.tsx"), /from "(@\/server\/|\.\/personel|\.\/page)/);
});
