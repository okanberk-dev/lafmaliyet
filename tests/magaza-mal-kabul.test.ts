// Mağazada mal kabul ve stok çıkışı ekranlarının saf kuralları (KP-49; docs/MAGAZA-STOK.md › Mal kabul ve stok çıkışı
// ekranları). Veritabanıyla uçtan uca akış tests/magaza-mal-kabul-db.test.ts'te, tarayıcıda scripts/magaza-mal-kabul-e2e.ts'te.
//
// engel      Tamamla'yı durduranlar veri katmanının sırasıyla; cümle ekranın koduna geri çevrilir (sunucu ile ekran aynı kural).
// belge no   Aynı belge numarası harf ve rakamlarıyla karşılaştırılır; iptal ve geri çekilmiş sayılmaz; kendisi hariç.
// durum      Listedeki ve belgedeki durum; personel hazırlayan çıkış yetkiliye "onay bekliyor".
// eylem      Yetkiye göre: mal kabulü sayan tamamlar, çıkışı yalnız yetkili; iptal ve geri çekme yetkilide.
// form       İstemcinin denetimi veri katmanının şemasıyla aynı kural, aynı sıra, aynı kod.
// metin      İki dil aynı anahtarlarla; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok.
// kuyruk     Telefondaki kuyruk belgenin türünü taşır; sayımın kaydı eskisi gibi (tür yazılmaz).
// menü       Mağaza ekranları paletin sonunda, yalnız mağazada; kafe ve Tümü'nün paleti aynı; Zayi perakendede kapalı.
// sayfa      Başlık şubenin dilinde; belge numarası ve tedarikçi kutuları okutma saymaz; ekranlar stok ve beklenen göstermez.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { NAV_FOOTER, NAV_GROUPS, paletSayfalari, screenFeatureOn } from "../src/components/panel/nav";
import { BRANCH_FEATURE_IDS, featureInScope, kapsamSubeTipi } from "../src/lib/branch-features";
import { ALL_BRANCHES, type BranchRow } from "../src/lib/branches";
import { fisAltSatiri, transferYonu } from "../src/app/panel/magaza/_fis/ortak";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import {
  ayniBelgeNolar,
  FIS_TURLERI,
  fisAcmaHatasi,
  fisDurumu,
  fisEylemHatasi,
  fisEylemleriOf,
  fisFormEksigi,
  fisTuruMu,
  fisUygulandi,
  gecKalanOnayiGerekir,
  tamamlamaEngeliMetni,
  tamamlamaEngelleri,
  tamamlamaOzeti,
  tamamlayamaz,
  type FisDurumu,
  type TamamlamaEngeli,
} from "../src/lib/perakende/mal-kabul";
import { fisMetinleri, fisSayfaBasligi, kuyrukRedMetni } from "../src/lib/perakende/mal-kabul-metin";
import { belgeYolu, fisYolu, MAGAZA_DEPO_TRANSFERI_YOLU, MAGAZA_MAL_KABUL_YOLU, MAGAZA_STOK_CIKISI_YOLU, magazaEkraniMi } from "../src/lib/perakende/magaza-ekranlari";
import { kuyrukEtiketle, kuyrukOku, reddedilenSatirlari, telefondakiKuyruklar, kuyrukAnahtari } from "../src/lib/perakende/sayim-kuyruk";
import { onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { redMetni } from "../src/lib/perakende/sayim-metin";
import { BELGE_SATIR_EN_COK, belgeAcmaSemasi, belgeNoAnahtari, CIKIS_NEDENLERI, KAYNAK_TURLERI } from "../src/lib/perakende/stok-belgesi";
import { NUMUNE_KASA_ESKI } from "../src/lib/perakende/stok-kasa";
import { ekranTipteAcik, OZELLIK_KATALOGU } from "../src/lib/sube-tipi";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

// ---------------------------------------------------------------- Tamamla'yı durduranlar

const satir = (ad: string, sayilan: number, o: { arsivde?: boolean; adetli?: boolean } = {}) => ({ ad, sayilan, arsivde: o.arsivde ?? false, adetli: o.adetli ?? true });

test("engel: sıra bilinmeyen, boş, satır sınırı, arşiv, kesirli; geri alınan satır girmez", () => {
  assert.deepEqual(tamamlamaEngelleri({ bilinmeyen: 0, satirlar: [satir("A", 2)] }), []);
  assert.deepEqual(tamamlamaEngelleri({ bilinmeyen: 2, satirlar: [satir("A", 2)] }), [{ kod: "bilinmeyen", sayi: 2 }]);
  // Okutulup geri alınan (toplam 0) satır yok sayılır: belge boş
  assert.deepEqual(tamamlamaEngelleri({ bilinmeyen: 0, satirlar: [satir("A", 0)] }), [{ kod: "bos" }]);
  assert.deepEqual(tamamlamaEngelleri({ bilinmeyen: 1, satirlar: [] }), [{ kod: "bilinmeyen", sayi: 1 }, { kod: "bos" }]);
  // Arşivdeki ürünün adı ilk olanınki (satırlar ürün kimliğine göre sıralı gelir), sayısı hepsi
  assert.deepEqual(tamamlamaEngelleri({ bilinmeyen: 0, satirlar: [satir("A", 1), satir("B", 1, { arsivde: true }), satir("C", 1, { arsivde: true }), satir("D", 1, { adetli: false })] }), [
    { kod: "arsiv", ad: "B", sayi: 2 },
    { kod: "kesirli", ad: "D" },
  ]);
  // Arşivde ama geri alınmış: engel değil
  assert.deepEqual(tamamlamaEngelleri({ bilinmeyen: 0, satirlar: [satir("A", 1), satir("B", 0, { arsivde: true })] }), []);
  const cok = Array.from({ length: BELGE_SATIR_EN_COK + 1 }, (_, i) => satir(`U${i}`, 1));
  assert.deepEqual(tamamlamaEngelleri({ bilinmeyen: 0, satirlar: cok }), [{ kod: "cok_satir" }]);
  assert.deepEqual(tamamlamaOzeti([satir("A", 3), satir("B", 0), satir("C", 2)]), { urun: 2, adet: 5 });
});

test("engel: veri katmanının cümlesi ekranın koduna geri çevrilir (aynı kural iki yerde değil, tek yerde)", () => {
  const ornekler: [TamamlamaEngeli, string][] = [
    [{ kod: "bilinmeyen", sayi: 3 }, "bilinmeyen"],
    [{ kod: "bos" }, "bos"],
    [{ kod: "cok_satir" }, "cok_satir"],
    [{ kod: "arsiv", ad: "Duvet Cover (Beige)", sayi: 1 }, "arsiv"],
    [{ kod: "kesirli", ad: "Curtain Roll" }, "kesirli"],
  ];
  for (const [e, kod] of ornekler) {
    const h = fisEylemHatasi(tamamlamaEngeliMetni(e));
    assert.equal(h.kod, kod, tamamlamaEngeliMetni(e));
    if (e.kod === "bilinmeyen") assert.deepEqual(h, { kod: "bilinmeyen", sayi: 3 });
    if (e.kod === "arsiv") assert.deepEqual(h, { kod: "arsiv", ad: "Duvet Cover (Beige)" });
  }
  // Ekranın cümlesi iki dilde her engel için yazılı
  for (const dil of ["tr", "en"] as const) for (const [e] of ornekler) assert.ok(fisMetinleri(dil).engel(e).length > 10, `${dil} ${e.kod}`);
  // Veri katmanı aynı işlevle reddeder (cümle elle yazılmaz)
  const veri = read("src/server/perakende/stok-belgesi.ts");
  assert.match(veri, /tamamlamaEngelleri\(\{ bilinmeyen: 0, satirlar \}\)/);
  assert.match(veri, /tamamlamaEngeliMetni\(/);
});

// ---------------------------------------------------------------- Aynı belge numarası

test("belge no: harf ve rakamla karşılaştırma; iptal ve geri çekilmiş sayılmaz; kendisi hariç; sıralı", () => {
  assert.equal(belgeNoAnahtari(" INV-0042 "), "inv0042");
  assert.equal(belgeNoAnahtari("inv/0042"), "inv0042");
  assert.equal(belgeNoAnahtari("ＩＮＶ００４２"), "inv0042", "tam genişlikli karakter (NFKC)");
  assert.equal(belgeNoAnahtari(" - "), null);
  assert.equal(belgeNoAnahtari(null), null);
  const adaylar = [
    { id: 9, kaynakNo: "INV 0042", durum: "onaylandi" as const },
    { id: 3, kaynakNo: "inv-0042", durum: "uygulandi" as const },
    { id: 4, kaynakNo: "INV-0042", durum: "iptal" as const },
    { id: 5, kaynakNo: "INV-0042", durum: "geri_cekildi" as const },
    { id: 6, kaynakNo: "INV-00421", durum: "taslak" as const },
    { id: 7, kaynakNo: "INV-0042", durum: "taslak" as const },
  ];
  assert.deepEqual(
    ayniBelgeNolar("INV-0042", adaylar).map((x) => x.id),
    [3, 7, 9],
  );
  assert.deepEqual(
    ayniBelgeNolar("INV-0042", adaylar, 7).map((x) => x.id),
    [3, 9],
  );
  assert.deepEqual(ayniBelgeNolar("", adaylar), []);
});

// ---------------------------------------------------------------- Durum ve eylemler

test("durum: taslak mal kabul okutuluyor; personelin hazırladığı çıkış yetkiliye onay bekliyor", () => {
  assert.equal(fisDurumu("mal_kabul", "taslak", { yetkili: false, urun: 3 }), "okutuluyor");
  assert.equal(fisDurumu("cikis", "taslak", { yetkili: true, urun: 0 }), "okutuluyor");
  assert.equal(fisDurumu("cikis", "taslak", { yetkili: true, urun: 2 }), "onay_bekliyor");
  assert.equal(fisDurumu("cikis", "taslak", { yetkili: false, urun: 2 }), "hazirlaniyor");
  const tablo: [string, FisDurumu][] = [
    ["onaylandi", "kasaya_gidiyor"],
    ["uygulandi", "uygulandi"],
    ["iptal", "iptal"],
    ["geri_cekildi", "geri_cekildi"],
  ];
  for (const [d, beklenen] of tablo) for (const t of ["mal_kabul", "cikis"] as const) assert.equal(fisDurumu(t, d as never, { yetkili: true, urun: 1 }), beklenen, `${t} ${d}`);
  // Her durumun iki dilde adı ve cümlesi var
  for (const dil of ["tr", "en"] as const)
    for (const [, d] of [...tablo, ["", "okutuluyor"], ["", "onay_bekliyor"], ["", "hazirlaniyor"], ["", "uygulandi_egitim"]] as [string, FisDurumu][])
      assert.ok(fisMetinleri(dil).durum[d] && fisMetinleri(dil).durumMetni[d], `${dil} ${d}`);
});

test("durum: kasa eğitimde uyguladıysa ayrı ('Eğitimde uygulandı'); gerçek stok güncellendi demez", () => {
  for (const t of ["mal_kabul", "cikis"] as const) {
    assert.equal(fisDurumu(t, "uygulandi", { yetkili: true, urun: 1, egitim: true }), "uygulandi_egitim", t);
    assert.equal(fisDurumu(t, "uygulandi", { yetkili: false, urun: 1, egitim: false }), "uygulandi", t);
    assert.equal(fisDurumu(t, "uygulandi", { yetkili: false, urun: 1, egitim: null }), "uygulandi", `${t}: eski kayıt (egitim yok) gerçek`);
    // Eğitim yalnız uygulanmış belgede anlam taşır
    assert.equal(fisDurumu(t, "onaylandi", { yetkili: true, urun: 1, egitim: true }), "kasaya_gidiyor", t);
  }
  assert.equal(fisUygulandi("uygulandi"), true);
  assert.equal(fisUygulandi("uygulandi_egitim"), true, "eğitimde uygulanan da geri çekilemez");
  assert.equal(fisUygulandi("kasaya_gidiyor"), false);
  assert.equal(fisMetinleri("en").durum.uygulandi_egitim, "Applied in training");
  assert.equal(fisMetinleri("tr").durum.uygulandi_egitim, "Eğitimde uygulandı");
  for (const dil of ["tr", "en"] as const) {
    const m = fisMetinleri(dil);
    assert.notEqual(m.durumMetni.uygulandi_egitim, m.durumMetni.uygulandi, dil);
    assert.doesNotMatch(m.durumMetni.uygulandi_egitim, /güncellendi|is updated/, dil);
  }
  // Belge ve liste eğitimi fisDurumu'na taşır; durum kartı eğitim notunu gösterir
  for (const f of ["src/app/panel/magaza/_fis/belge.tsx", "src/app/panel/magaza/_fis/liste.tsx"]) assert.match(read(f), /fisDurumu\(tur, \w+\.durum, \{ yetkili, urun: \w+\.netUrun, egitim: \w+\.egitim \}\)/, f);
  assert.match(read("src/app/panel/magaza/_fis/belge.tsx"), /d === "uygulandi_egitim" \? \([\s\S]*fm\.egitimNotu/);
});

test("eylem: mal kabulü sayan tamamlar, çıkışı yalnız yetkili; iptal ve geri çekme yetkilide; uygulanınca hiçbiri", () => {
  assert.deepEqual(fisEylemleriOf("mal_kabul", "taslak", "staff"), ["tamamla"]);
  assert.deepEqual(fisEylemleriOf("mal_kabul", "taslak", "manager"), ["tamamla", "iptal"]);
  assert.deepEqual(fisEylemleriOf("cikis", "taslak", "staff"), []);
  assert.deepEqual(fisEylemleriOf("cikis", "taslak", "manager"), ["tamamla", "iptal"]);
  assert.deepEqual(fisEylemleriOf("cikis", "taslak", "admin"), ["tamamla", "iptal"]);
  assert.deepEqual(fisEylemleriOf("mal_kabul", "onaylandi", "staff"), []);
  assert.deepEqual(fisEylemleriOf("mal_kabul", "onaylandi", "manager"), ["geri_cek"]);
  for (const d of ["uygulandi", "iptal", "geri_cekildi"] as const) for (const r of ["admin", "manager", "staff"] as const) assert.deepEqual(fisEylemleriOf("cikis", d, r), [], `${d} ${r}`);
  // Muhasebeci mağaza belgesine dokunmaz
  assert.deepEqual(fisEylemleriOf("mal_kabul", "taslak", "accountant"), []);
  assert.equal(tamamlayamaz("cikis", "staff"), true);
  assert.equal(tamamlayamaz("cikis", "manager"), false);
  assert.equal(tamamlayamaz("mal_kabul", "staff"), false);
  assert.equal(fisTuruMu("mal_kabul"), true);
  assert.equal(fisTuruMu("sayim"), false);
  // Depo transferi (İç depolar): toplam değişmez, mal kabul gibi sayan tamamlar; iptal ve geri çekme yetkilide
  assert.deepEqual(FIS_TURLERI, ["mal_kabul", "cikis", "transfer"]);
  assert.equal(fisTuruMu("transfer"), true);
  assert.deepEqual(fisEylemleriOf("transfer", "taslak", "staff"), ["tamamla"]);
  assert.deepEqual(fisEylemleriOf("transfer", "taslak", "manager"), ["tamamla", "iptal"]);
  assert.deepEqual(fisEylemleriOf("transfer", "onaylandi", "staff"), []);
  assert.deepEqual(fisEylemleriOf("transfer", "onaylandi", "admin"), ["geri_cek"]);
  assert.equal(tamamlayamaz("transfer", "staff"), false);
  assert.deepEqual(fisEylemleriOf("transfer", "uygulandi", "admin"), []);
});

test("hata: veri katmanının cümleleri ekranın koduna; iki dilde metni var", () => {
  assert.deepEqual(fisEylemHatasi("Belge değişti, yeniden yükleyin"), { kod: "belge_degisti" });
  assert.deepEqual(fisEylemHatasi("Belgede okutulmuş ürün yok: önce okutun ya da belgeyi iptal edin"), { kod: "bos" });
  assert.equal(fisEylemHatasi("Bu mal kabul zaten tamamlandı").kod, "zaten_tamamlandi");
  assert.equal(fisEylemHatasi("Bu belge henüz onaylanmadı: geri çekmek yerine iptal edin").kod, "tamamlanmadi");
  assert.equal(fisEylemHatasi("Bu işlemi yalnız yönetici ve müdür yapar").kod, "yetki_yok");
  for (const dil of ["tr", "en"] as const)
    for (const h of [{ kod: "belge_degisti" }, { kod: "bos" }, { kod: "zaten_tamamlandi" }, { kod: "tamamlanmadi" }, { kod: "yetki_yok" }, { kod: "bilinmeyen", sayi: 1 }, { kod: "arsiv", ad: "X" }] as const)
      for (const t of ["mal_kabul", "cikis"] as const) assert.ok(fisMetinleri(dil).hata(h as never, t), `${dil} ${h.kod}`);
});

// ---------------------------------------------------------------- Açma formu

test("form: istemcinin denetimi şemanın kuralıyla aynı (sıra ve kod)", () => {
  const ornekler = [
    { tur: "mal_kabul" as const, kaynakTur: "ithalat" as const, kaynakNo: "", tedarikciAdi: "", not: "" },
    { tur: "mal_kabul" as const, kaynakTur: "tedarikci" as const, kaynakNo: "", tedarikciAdi: "Acme", not: "" },
    { tur: "mal_kabul" as const, kaynakTur: "tedarikci" as const, kaynakNo: "INV-1", tedarikciAdi: "", not: "" },
    { tur: "mal_kabul" as const, kaynakTur: "tedarikci" as const, kaynakNo: "INV-1", tedarikciAdi: "Acme", not: "" },
    { tur: "mal_kabul" as const, kaynakTur: "ithalat" as const, kaynakNo: "24KE1", tedarikciAdi: "", not: "" },
    { tur: "mal_kabul" as const, kaynakTur: "duzeltme" as const, kaynakNo: "", tedarikciAdi: "", not: "" },
    { tur: "mal_kabul" as const, kaynakTur: "duzeltme" as const, kaynakNo: "", tedarikciAdi: "", not: "Unutulan koli" },
  ];
  for (const g of ornekler) {
    const r = belgeAcmaSemasi.safeParse({ tur: g.tur, kaynakTur: g.kaynakTur, kaynakNo: g.kaynakNo || null, tedarikciAdi: g.tedarikciAdi || null, not: g.not || null });
    const sunucu = r.success ? null : fisAcmaHatasi(r.error.issues[0].message);
    assert.equal(fisFormEksigi(g), sunucu, JSON.stringify(g));
  }
  for (const neden of CIKIS_NEDENLERI)
    for (const not of ["", "Depoda 2 koli"]) {
      const r = belgeAcmaSemasi.safeParse({ tur: "cikis", neden, not: not || null });
      const sunucu = r.success ? null : fisAcmaHatasi(r.error.issues[0].message);
      assert.equal(fisFormEksigi({ tur: "cikis", neden, not }), sunucu, `${neden} "${not}"`);
    }
  assert.equal(fisFormEksigi({ tur: "mal_kabul", kaynakTur: null, kaynakNo: "", tedarikciAdi: "", not: "" }), "kaynak_sec");
  assert.equal(fisFormEksigi({ tur: "cikis", neden: null, not: "" }), "neden_sec");
  // Her kod iki dilde
  for (const dil of ["tr", "en"] as const)
    for (const h of ["kaynak_sec", "neden_sec", "ithalat_no", "fatura_no", "tedarikci", "duzeltme_notu", "kayip_notu", "diger_notu", "numune_kasa", "sube_kapali", "yetki_yok", "genel"] as const) assert.ok(fisMetinleri(dil).formHatasi(h), `${dil} ${h}`);
  // Sunucunun numune reddi (kasa seviye 2'den düşük) formda kendi cümlesine düşer
  assert.equal(fisAcmaHatasi(NUMUNE_KASA_ESKI), "numune_kasa");
});

// ---------------------------------------------------------------- Metinler

test("metin: iki dil aynı anahtarlarla; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok", () => {
  const tr = fisMetinleri("tr");
  const en = fisMetinleri("en");
  assert.equal(fisMetinleri("sw"), tr, "tanınmayan dil Türkçe");
  const anahtarlar = (v: unknown, yol = ""): string[] =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v).flatMap(([k, x]) => [`${yol}${k}`, ...anahtarlar(x, `${yol}${k}.`)]) : [];
  assert.deepEqual(anahtarlar(en).sort(), anahtarlar(tr).sort());
  const ornek: TamamlamaEngeli = { kod: "arsiv", ad: "Ada", sayi: 3 };
  const duz = (v: unknown): string[] =>
    typeof v === "string"
      ? [v]
      : typeof v === "function"
        ? [String((v as (...a: unknown[]) => unknown)(3, "Ada")), String((v as (...a: unknown[]) => unknown)(ornek, "mal_kabul"))]
        : v && typeof v === "object"
          ? Object.values(v).flatMap(duz)
          : [];
  for (const metin of duz(en)) assert.doesNotMatch(metin, /[çğışöüÇĞİŞÖÜ]/, metin);
  for (const k of KAYNAK_TURLERI) assert.ok(tr.kaynak[k] && en.kaynak[k] && tr.kaynakAciklama[k] && en.kaynakAciklama[k], k);
  for (const n of CIKIS_NEDENLERI) assert.ok(tr.neden[n] && en.neden[n] && tr.nedenAciklama[n] && en.nedenAciklama[n], n);
  // Numune ayrı neden (S-14): mağaza kullanımının adı artık numuneyi söylemez
  assert.equal(tr.neden.ic_kullanim, "Mağaza kullanımı");
  assert.equal(en.neden.ic_kullanim, "Store use");
  assert.equal(tr.neden.numune, "Numune");
  assert.equal(en.neden.numune, "Sample");
  for (const m of [tr, en]) assert.doesNotMatch(`${m.neden.ic_kullanim} ${m.nedenAciklama.ic_kullanim}`, /numune|sample/i);
  assert.ok(tr.numuneKasaEski && en.numuneKasaEski);
  // Açma formunun notu açılan çıkışı anlatmaz: "bu çıkış" yalnız tamamlanmış numune çıkışının uyarısında
  assert.ok(tr.numuneFormNotu && en.numuneFormNotu);
  assert.doesNotMatch(tr.numuneFormNotu, /bu çıkış/);
  assert.doesNotMatch(en.numuneFormNotu, /this removal/);
  for (const m of [tr, en])
    for (const t of FIS_TURLERI) {
      const x = m.tur[t];
      for (const b of [x.baslik, x.yeni, x.ac, x.tamamlaBaslik, x.iptalBaslik, x.geriCekBaslik, x.belgeAdi(7), m.engelBaslik, m.urunler, m.bilinmeyenler, m.uygulanmayanlar, m.durumBaslik]) assert.doesNotMatch(b, /\.$/, b);
    }
  // İptal düğmesi belgenin türüyle (sayımın "Cancel count"u değil)
  assert.deepEqual([en.tur.mal_kabul.iptal, en.tur.cikis.iptal], ["Cancel receipt", "Cancel removal"]);
  assert.deepEqual([tr.tur.mal_kabul.iptal, tr.tur.cikis.iptal], ["Mal kabulü iptal et", "Çıkışı iptal et"]);
  for (const m of [tr, en]) for (const t of ["mal_kabul", "cikis"] as const) assert.doesNotMatch(m.tur[t].iptal, /count|sayım/i, t);
  const eylemler = read("src/components/magaza/fis-eylemleri.tsx");
  assert.doesNotMatch(eylemler, /om\.iptal\b/, "fişin iptal düğmesi sayımın metnini kullanmaz");
  assert.equal((eylemler.match(/tm\.iptal\b/g) ?? []).length, 2, "satırdaki düğme ve penceredeki onay");
  // Geç kalan okutma: fişte yazılmaz (sayımın "geç gelen yazılır" notu fişte yok)
  assert.match(tr.gecKalanNotu, /yazılmaz/);
  assert.match(en.gecKalanNotu, /won't be added/);
  assert.match(onayMetinleri("en").geriKalanNotu, /late scans are recorded/, "sayımın notu aynı kalır");
  // Tamamla penceresi kasaya gittiğini ve geri çekilebildiğini söyler
  assert.match(tr.tur.mal_kabul.tamamlaAciklama, /Tamamlanan mal kabul kasaya gider; kasa uygulamadan önce yetkili geri çekebilir/);
  assert.equal(fisSayfaBasligi({ locale: "en" }, "mal_kabul", "liste"), "Goods receipt");
  assert.equal(fisSayfaBasligi({ locale: "en" }, "cikis", "12"), "Removal #12");
  assert.equal(fisSayfaBasligi(null, "cikis", "yeni"), "Stok çıkışı aç");
  assert.equal(fisSayfaBasligi({ locale: "tr" }, "mal_kabul", "abc"), "Mal kabul");
});

test("depo transferi: yol, alt satırda yerler (Mağaza şubenin dilinde), kaynak uyarısının metni; yer seçimi yalnız depo varken", () => {
  assert.equal(fisYolu("transfer"), MAGAZA_DEPO_TRANSFERI_YOLU);
  assert.equal(belgeYolu("transfer", 9), "/panel/magaza/depo-transferi/9");
  const b = { kaynakTur: null, kaynakNo: null, tedarikciAdi: null, neden: null, acan: "Asha" };
  assert.equal(fisAltSatiri({ ...b, depo: { id: 1, ad: "Arka depo" }, hedefDepo: null }, "transfer", "tr"), "Arka depo → Mağaza · Açan: Asha".replace("Açan: Asha", fisMetinleri("tr").acan("Asha")));
  assert.equal(transferYonu({ depo: null, hedefDepo: { id: 2, ad: "Üst kat" } }, "en"), "Shop floor → Üst kat");
  // Mal kabulün ve çıkışın alt satırı yerden bağımsız (yer rozette)
  assert.equal(fisAltSatiri({ ...b, neden: "hasar", depo: { id: 1, ad: "Arka depo" } }, "cikis", "tr"), fisAltSatiri({ ...b, neden: "hasar" }, "cikis", "tr"));
  const tr = fisMetinleri("tr");
  const en = fisMetinleri("en");
  assert.equal(tr.kaynakUyarisi(2, "21 Ara 10:00"), "Kaynakta bilinen adetten fazlası aktarılıyor (2 ürün). Kasanın 21 Ara 10:00 tarihli bildirimine göre; transfer yine de tamamlanabilir");
  assert.equal(en.kaynakUyarisi(2, "21 Dec 10:00"), "More than the last known quantity at the source is being moved (2 products). Based on the till's report from 21 Dec 10:00; you can still complete the transfer");
  // Bilinen adede kasayı bekleyen belge girdiyse cümle söyler: Stok özeti'ndeki sayıdan farkının nedeni budur
  assert.equal(tr.kaynakUyarisi(2, "21 Ara 10:00", true), "Kaynakta bilinen adetten fazlası aktarılıyor (2 ürün). Kasanın 21 Ara 10:00 tarihli bildirimine ve henüz uygulamadığı belgelere göre; transfer yine de tamamlanabilir");
  assert.equal(en.kaynakUyarisi(2, "21 Dec 10:00", true), "More than the last known quantity at the source is being moved (2 products). Based on the till's report from 21 Dec 10:00 and the documents it hasn't applied yet; you can still complete the transfer");
  // Geri çekilen ya da uygulanmış transferin düzeltmesi ters yönde transferdir; sayım ve stok çıkışı önerilmez. Öbür fişler eskisi gibi
  const uygulanmis = magazaHata.tr.belge.gecis.uygulandiGeriCekilmez;
  assert.deepEqual(fisEylemHatasi(uygulanmis.transfer), { kod: "uygulandi" });
  assert.deepEqual(fisEylemHatasi(magazaHata.en.belge.gecis.uygulandiGeriCekilmez.transfer), { kod: "uygulandi" });
  for (const x of [uygulanmis.transfer, tr.tur.transfer.geriCekAciklama, tr.hata({ kod: "uygulandi" }, "transfer")]) {
    assert.match(x, /ters yönde yeni bir transfer/);
    assert.doesNotMatch(x, /sayım|stok çıkışı/);
  }
  for (const x of [magazaHata.en.belge.gecis.uygulandiGeriCekilmez.transfer, en.tur.transfer.geriCekAciklama, en.hata({ kod: "uygulandi" }, "transfer")]) {
    assert.match(x, /new transfer in the opposite direction/);
    assert.doesNotMatch(x, /count|removal/);
  }
  assert.equal(tr.hata({ kod: "uygulandi" }, "cikis"), "Kasa uyguladı: geri çekilemez, düzeltmeyi yeni belgeyle yapın");
  assert.match(uygulanmis.mal_kabul, /yeni sayımla ya da stok çıkışıyla/);
  // Bölüm sorusunun reddi: eski sekme veri katmanının cümlesini, yeni sekme kendi kodunun metnini gösterir
  assert.deepEqual(fisEylemHatasi(magazaHata.tr.belge.tamamla.bolumYanitsiz), { kod: "bolum_yanitsiz" });
  assert.deepEqual(fisEylemHatasi(magazaHata.en.belge.tamamla.bolumYanitsiz), { kod: "bolum_yanitsiz" });
  assert.match(tr.hata({ kod: "bolum_yanitsiz" }, "transfer"), /Bilmiyorum/);
  assert.match(en.hata({ kod: "bolum_yanitsiz" }, "cikis"), /I don't know/);
  // Personelin uyarısı: kaynağa bakması söylenir, sayı ve ürün geçmez
  assert.match(tr.kaynagaBak, /kaynağı kontrol edin/);
  assert.match(en.kaynagaBak, /Check the source/);
  for (const m of [tr, en]) assert.doesNotMatch(m.kaynagaBak, /\d|stok|stock|bilinen|known/i);
  assert.deepEqual([tr.yerSoru, en.yerSoru], [
    { mal_kabul: "Giriş yeri", cikis: "Çıkış yeri", nereden: "Nereden", nereye: "Nereye" },
    { mal_kabul: "Receive into", cikis: "Take from", nereden: "From", nereye: "To" },
  ]);
  assert.deepEqual([tr.tur.transfer.yeni, tr.tur.transfer.tamamlaOnay, en.tur.transfer.yeni, en.tur.transfer.tamamlaOnay], ["Transfer aç", "Transferi tamamla", "Start transfer", "Complete transfer"]);
  // Bekleme nedeni depo_yok iki dilde; ham kimlik görünmez
  for (const d of ["tr", "en"] as const) {
    const x = onayMetinleri(d).kasaBekliyor.depo_yok;
    assert.ok(x && !/depo_yok/.test(x), d);
  }
  // Form: yer seçimi yalnız sunucunun verdiği depolarla (boşsa hiç çizilmez); deposuz belge alanı taşımaz
  const form = read("src/components/magaza/fis-ac-formu.tsx");
  assert.match(form, /depolar = \[\]/);
  assert.match(form, /\{tur !== "transfer" && depolar\.length \? /);
  assert.match(form, /const yerAlani = \(\) => \(depolar\.length && yerOf\(yer\) != null \? \{ depo: yerOf\(yer\) \} : \{\}\);/);
  // Personelin önizleme yanıtında kaynak uyarısı yok (veri katmanı); pencere yalnız gelirse çizer
  assert.match(read("src/components/magaza/fis-tamamla.tsx"), /veri\.kaynakUyarisi \? \(/);
  assert.match(read("src/components/magaza/fis-tamamla.tsx"), /veri\.kaynagaBak \? \(/);
  assert.match(read("src/components/magaza/fis-tamamla.tsx"), /stokBelgesiniTamamla\(belgeId, surum, veri\?\.dosyaOlayi, /, "pencerenin gördüğü dosyalarla gider");
  assert.match(read("src/server/perakende/stok-belgesi.ts"), /if \(tur === "transfer" && beklenenGorur\(kisi\.role\)\) onizleme\.kaynakUyarisi = /);
});

// ---------------------------------------------------------------- Telefondaki kuyruk

test("form (sahibin kararı, 15 Aralık 2026: Türkiye ve Kenya ayrı): belge numarasının örneği şubenin ülkesine göre, dilden bağımsız", () => {
  const tr = fisMetinleri("tr");
  const en = fisMetinleri("en");
  // Türkiye: gümrük beyannamesinin tescil numarası ve e-Fatura numarası biçimi; Kenya bugünkü örnekler
  assert.deepEqual(tr.belgeNoYerTutucu.TR, { ithalat: "Örn. 26341300IM000123", tedarikci: "Örn. ABC2026000000042" });
  assert.deepEqual(en.belgeNoYerTutucu.TR, { ithalat: "e.g. 26341300IM000123", tedarikci: "e.g. ABC2026000000042" });
  assert.deepEqual(tr.belgeNoYerTutucu.KE, { ithalat: "Örn. 24KE0001234", tedarikci: "Örn. INV-0042" });
  assert.deepEqual(en.belgeNoYerTutucu.KE, { ithalat: "e.g. 24KE0001234", tedarikci: "e.g. INV-0042" });
  for (const m of [tr, en]) assert.doesNotMatch(JSON.stringify(m.belgeNoYerTutucu.TR), /KE/, "Türkiye örneğinde Kenya numarası yok");
  // Form örneği ülkeden seçer; ülke sayfada şubenin ülkesinden (branches.country), dilden değil
  const form = read("src/components/magaza/fis-ac-formu.tsx");
  assert.ok(form.includes("placeholder={fm.belgeNoYerTutucu[ulke][kaynak]}"), "formun yer tutucusu ülkeye göre");
  assert.ok(read("src/app/panel/magaza/_fis/yeni.tsx").includes("ulke={ulkeOf(k.sube.country).kod}"), "sayfa şubenin ülkesini verir");
});

test("kuyruk: belgenin türü kayıtta; sayımın kaydı eskisi gibi; eski kayıt sayım sayılır", () => {
  const bos = kuyrukOku(null, 5, 12);
  const mk = kuyrukEtiketle(bos, "nairobi", "en", "mal_kabul");
  assert.equal(mk.tur, "mal_kabul");
  assert.equal(kuyrukEtiketle(mk, "nairobi", "en", "mal_kabul"), mk, "değişmeyen kayıt aynı nesne");
  const sayim = kuyrukEtiketle(bos, "nairobi", "en", "sayim");
  assert.equal("tur" in sayim, false, "sayımın kaydına tür yazılmaz");
  assert.equal("tur" in kuyrukEtiketle(bos, "nairobi", "en"), false);
  // Okuma türü korur; bozuk tür düşer
  assert.equal(kuyrukOku(JSON.parse(JSON.stringify(mk)), 5, 12).tur, "mal_kabul");
  assert.equal(kuyrukOku({ ...mk, tur: "zayi" }, 5, 12).tur, undefined);
  // Depo transferi de mal kabul gibi okutulur: türü kayıtta kalır (başka ekranda adı ve bağlantısı transferin)
  const tr = kuyrukEtiketle(bos, "nairobi", "en", "transfer");
  assert.equal(kuyrukOku(JSON.parse(JSON.stringify(tr)), 5, 12).tur, "transfer");
  assert.equal(belgeYolu(kuyrukOku(tr, 5, 12).tur, 12), "/panel/magaza/depo-transferi/12");
  const oge ={ tur: "okutma", olay: { id: "a", barkod: "1", adet: 1, geriAlinan: null, bolum: null, zaman: new Date().toISOString() } };
  const liste = telefondakiKuyruklar([
    { anahtar: kuyrukAnahtari(5, 12), deger: { ...mk, bekleyen: [oge] } },
    { anahtar: kuyrukAnahtari(5, 3), deger: { ...kuyrukEtiketle(kuyrukOku(null, 5, 3), "nairobi", "en"), bekleyen: [oge] } },
  ]);
  assert.deepEqual(
    liste.map((x) => [x.belge, x.tur]),
    [
      [3, "sayim"],
      [12, "mal_kabul"],
    ],
  );
});

// ---------------------------------------------------------------- Menü, palet ve Zayi

const tuzla: BranchRow = { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 0, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"], country: "TR", currency: "TRY", businessType: "kafe", locale: "tr" };
const marina: BranchRow = { ...tuzla, id: "marina", name: "Marina", sortOrder: 1, features: ["siparis", "garson", "yemek_karti", "site"] };
const nairobi: BranchRow = { ...tuzla, id: "nairobi", name: "Nairobi", sortOrder: 4, features: ["barkod", "varyant", "stok", "malkabul"], country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" };
const stoksuz: BranchRow = { ...nairobi, id: "kisumu", name: "Kisumu", features: ["barkod"] };
const online: BranchRow = { ...tuzla, id: "online", name: "Online", kind: "online", sortOrder: 9, features: ["siparis"] };
const SUBELER = [tuzla, marina, nairobi, stoksuz, online];

function palet(scope: string, role: "admin" | "manager" | "staff") {
  const features = BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, scope, SUBELER));
  const tip = kapsamSubeTipi(scope, SUBELER);
  return paletSayfalari((i) => i.roles.includes(role) && screenFeatureOn(i.href, features, tip)).map((i) => i.href);
}

test("menü: mağaza ekranları paletin sonunda yalnız mağazada; kafe ve Tümü'nün paleti eskisi gibi", () => {
  for (const role of ["admin", "manager", "staff"] as const) {
    for (const scope of ["tuzla", "marina", ALL_BRANCHES, "online", "kisumu"]) {
      const features = BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, scope, SUBELER));
      const tip = kapsamSubeTipi(scope, SUBELER);
      const eski = [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER].filter((i) => i.roles.includes(role) && screenFeatureOn(i.href, features, tip)).map((i) => i.href);
      assert.deepEqual(palet(scope, role), eski, `${scope} ${role}: palet değişmez`);
      assert.equal(palet(scope, role).some(magazaEkraniMi), false, `${scope} ${role}`);
    }
    // Ürünler (KP-23) katalog.yonet: yönetici ve müdür; Stok özeti (KP-24a) ve Bölümler stok.onay: yönetici ve müdür; Ürün bul herkes
    const urunler = role === "staff" ? [] : ["/panel/magaza/urunler"];
    const stokOzeti = role === "staff" ? [] : ["/panel/magaza/stok", "/panel/magaza/bolumler"];
    assert.deepEqual(palet("nairobi", role).filter(magazaEkraniMi), ["/panel/magaza/sayim", MAGAZA_MAL_KABUL_YOLU, MAGAZA_STOK_CIKISI_YOLU, ...stokOzeti, ...urunler, "/panel/magaza/urun-bul"], role);
  }
  // Tümü gerçek değeriyle: stok ve mal kabul açık (Nairobi'den), tip yok; mağaza ekranı palete girmez
  assert.equal(featureInScope("stok", ALL_BRANCHES, SUBELER), true);
  assert.equal(featureInScope("malkabul", ALL_BRANCHES, SUBELER), true);
  assert.equal(kapsamSubeTipi(ALL_BRANCHES, SUBELER), null);
  assert.equal(featureInScope("siparis", "online", SUBELER), true, "online şube SUBELER'de");
  // Yardım'ın ve asistanın ekran listesi (NAV_GROUPS) mağaza ekranı taşımaz
  assert.deepEqual([...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER].map((i) => i.href).filter(magazaEkraniMi), []);
  assert.equal(fisYolu("mal_kabul"), "/panel/magaza/mal-kabul");
  assert.equal(belgeYolu("cikis", 4), "/panel/magaza/stok-cikisi/4");
  assert.equal(belgeYolu("sayim", 4), "/panel/magaza/sayim/4");
  assert.equal(belgeYolu(null, 4), "/panel/magaza/sayim/4");
});

test("Zayi: perakendede kapalı, kafede ve Tümü'de açık; eylemleri aynı kapıyla", () => {
  assert.equal(ekranTipteAcik("/panel/zayi", kapsamSubeTipi("nairobi", SUBELER)), false);
  assert.equal(ekranTipteAcik("/panel/zayi", { businessType: "perakende", country: "TR" }), false);
  assert.equal(ekranTipteAcik("/panel/zayi", kapsamSubeTipi("tuzla", SUBELER)), true);
  assert.equal(ekranTipteAcik("/panel/zayi", kapsamSubeTipi(ALL_BRANCHES, SUBELER)), true);
  assert.equal(ekranTipteAcik("/panel/zayi", null), true);
  // Para birimi boyutu P10b'den beri açık (Zayi & ikram "hazir"; kayıt adetle): ekranın para kapısı yok, istekler Onaylar'a gider
  for (const f of ["src/server/actions/waste.ts", "src/server/actions/waste-requests.ts"]) {
    const src = read(f);
    assert.match(src, /ekranAcikOlmali\("\/panel\/zayi"/, f);
    assert.doesNotMatch(src, /paraAcikOlmali\(/, f);
  }
});

test("katalog: Mal kabul özelliğinin açıklaması bugünkü ekranı söyler; kafenin kartları değişmez", () => {
  const mk = OZELLIK_KATALOGU.find((o) => o.id === "malkabul");
  assert.equal(mk?.aciklama, "Gelen ürün telefonla ya da okuyucuyla okutularak stoğa girer.");
  assert.equal(mk?.gorev, "KP-49");
  assert.equal(mk?.tipler.kafe, undefined, "kafede Mal kabul kartı yok");
});

// ---------------------------------------------------------------- Sayfalar

test("kuyruk: kapanmış belgenin ekranı yazılmayan okutmaları nedeniyle gösterir; neden belgenin türüyle", () => {
  const olay = (id: string, barkod: string) => ({ tur: "okutma" as const, olay: { id, barkod, adet: 1, geriAlinan: null, bolum: null, zaman: new Date().toISOString() }, eklendi: 1 });
  const k = {
    ...kuyrukOku(null, 5, 10),
    reddedilen: [
      { id: "a", kod: "belge_kapali", oge: olay("a", "6290000000017"), an: 1 },
      {
        id: "g",
        kod: "belge_kapali",
        oge: { tur: "duzeltme" as const, duzeltme: { olayId: "a", geriAlmaId: "g", yeniOlayId: null, yeniAdet: 0 } as never, eklendi: 2, yerel: { barkod: "6290000000024", eskiAdet: 1 } },
        an: 2,
      },
    ],
  };
  assert.deepEqual(reddedilenSatirlari(k), [
    { id: "a", barkod: "6290000000017", kod: "belge_kapali" },
    { id: "g", barkod: "6290000000024", kod: "belge_kapali" },
  ]);
  assert.equal(kuyrukRedMetni("belge_kapali", "en", "mal_kabul"), fisMetinleri("en").tur.mal_kabul.belgeKapali);
  assert.match(kuyrukRedMetni("belge_kapali", "en", "cikis"), /stock removal is closed/);
  assert.equal(kuyrukRedMetni("belge_kapali", "en", "sayim"), redMetni("belge_kapali", "en"), "sayımın cümlesi aynı");
  assert.equal(kuyrukRedMetni("gecersiz", "tr", "mal_kabul"), redMetni("gecersiz", "tr"));
  // Kapanmış fişin ve sayımın ekranı kendi kuyruğunu `bu` ile verir (bağlantı aynı sayfaya dönmez, nedenler ve "Listeden kaldır")
  assert.match(read("src/app/panel/magaza/_fis/belge.tsx"), /<TelefondakiKuyruklar [^>]*bu=\{belge\.id\}/);
  assert.match(read("src/app/panel/magaza/sayim/[id]/page.tsx"), /<TelefondakiKuyruklar [^>]*bu=\{belge\.id\}/);
  const kk = read("src/components/magaza/telefondaki-kuyruklar.tsx");
  assert.match(kk, /buBelge \? null : buMagaza \?/, "bulunulan belgeye bağlantı yok");
  assert.match(kk, /reddedilenleriTemizle/, "Listeden kaldır");
});

test("Tamamla: gönderilmemiş okutma varken fişte ek onay; sayımın 'yine de bitirebilirsiniz' notu fişte yok", () => {
  assert.equal(gecKalanOnayiGerekir({ geride: 0, yerel: 0 }), false);
  assert.equal(gecKalanOnayiGerekir({ geride: 1, yerel: 0 }), true);
  assert.equal(gecKalanOnayiGerekir({ geride: 0, yerel: 2 }), true);
  const src = read("src/components/magaza/fis-tamamla.tsx");
  assert.match(src, /<OkutanCihazlar [^>]*geriKalanNotu=\{null\}/);
  assert.match(src, /disabled=\{!veri \|\| engelli \|\| yanitsiz > 0 \|\| bekliyor \|\| \(gecKalan && !gecKalanBiliniyor\)\}/);
  assert.match(src, /fm\.gecKalanNotu/);
  const tr = fisMetinleri("tr");
  const en = fisMetinleri("en");
  // Kapalı düğmenin nedeni her zaman altbilgide: yanıtsız soru ya da işaretlenmemiş onay kutusu (oraya götürür)
  assert.match(src, /const onayBekliyor = gecKalan && !engelli && !gecKalanBiliniyor;/);
  assert.match(src, /yanitsiz > 0 \? \([\s\S]*?\) : onayBekliyor \? \([\s\S]*?fm\.gecKalanOnayBekliyor/);
  assert.match(tr.gecKalanOnayBekliyor, /yazılmayacağını/);
  assert.match(en.gecKalanOnayBekliyor, /won't be added/);
  // Kaynak uyarısının cümlesi özetin altında, sorulardan ve cihazlardan önce; ürünler altında katlı
  const govde = src.slice(src.indexOf('data-tamamla-ozeti=""'));
  assert.ok(govde.indexOf("data-kaynak-uyarisi=") > 0 && govde.indexOf("data-kaynak-uyarisi=") < govde.indexOf("<BolumSorulari "));
  assert.match(govde, /<details data-kaynak-urunleri="">/);
  assert.deepEqual([tr.kaynakUrunleri(25), en.kaynakUrunleri(1), en.kaynakUrunleri(25)], ["25 ürünü göster", "Show 1 product", "Show 25 products"]);
  // Sayımın Bitir'i eski notla (varsayılan)
  assert.match(read("src/components/magaza/sayim-bitir.tsx"), /<OkutanCihazlar veri=\{veri\} kisiId=\{kisiId\} dil=\{dil\} \/>/);
});

test("sayfa: uzun belge numarası ve tedarikçi adı satır kırar (320 px'te taşmaz)", () => {
  assert.match(read("src/app/panel/magaza/_fis/belge.tsx"), /description=\{<span className="\[overflow-wrap:anywhere\]">\{fisAltSatiri\(/);
  assert.match(read("src/app/panel/magaza/_fis/liste.tsx"), /\[overflow-wrap:anywhere\]">\{fisAltSatiri\(/);
  // Aynı numara uyarısı (belge ve form) Uyari'nın içinde: Uyari kırar
  assert.match(read("src/components/magaza/sayim-bitir.tsx"), /<span className="min-w-0 \[overflow-wrap:anywhere\]">\{children\}<\/span>/);
});

test("sayfa: başlık şubenin dilinde; kutular okutma saymaz; ekranlar stok ve beklenen göstermez", () => {
  for (const [klasor, tur] of [
    ["mal-kabul", "mal_kabul"],
    ["stok-cikisi", "cikis"],
    ["depo-transferi", "transfer"],
  ] as const) {
    for (const alt of ["page.tsx", "yeni/page.tsx", "[id]/page.tsx"]) {
      const yol = `src/app/panel/magaza/${klasor}/${alt}`;
      const sayfa = read(yol);
      assert.doesNotMatch(sayfa, /export const metadata/, `${yol}: sabit Türkçe başlık yok`);
      assert.match(sayfa, new RegExp(`generateMetadata[\\s\\S]*fisSayfaBasligi\\([\\s\\S]*"${tur}"`), `${yol}: başlık şubenin dilinde`);
      assert.match(sayfa, new RegExp(`tur="${tur}"`), yol);
    }
  }
  const form = read("src/components/magaza/fis-ac-formu.tsx");
  // Belge no ve tedarikçi, transferin yerleri, mal kabulün ve çıkışın yeri ve not kutusunun sarmalı işaretli
  assert.equal((form.match(/data-barkod-yok=""/g) ?? []).length, 4, "kutuların dört sarmalı işaretli");
  assert.match(form, /data-barkod-yok=""[\s\S]*fis-nereden[\s\S]*fis-nereye[\s\S]*data-barkod-yok=""[\s\S]*id="fis-belge-no"[\s\S]*id="fis-tedarikci"[\s\S]*data-barkod-yok=""[\s\S]*fis-yer[\s\S]*data-barkod-yok=""[\s\S]*id="fis-not"/);
  for (const f of ["src/app/panel/magaza/_fis/liste.tsx", "src/app/panel/magaza/_fis/belge.tsx", "src/components/magaza/fis-tamamla.tsx", "src/components/magaza/fis-ac-formu.tsx"]) {
    // Yorumlar dışında (yorum "stok ve beklenen yok" diyebilir)
    const src = read(f)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    for (const yasak of [/\.beklenen\b/, /\.fark\b/, /farkListesi/, /stokOzeti/, /bakiye/i]) assert.doesNotMatch(src, yasak, `${f}: ${yasak}`);
  }
  // Kapı sayımınki: kafe şubesinde ve Tümü'de belgeye inilmez; depo transferinde ayrıca İç depolar açık olmalı (depoKapisi)
  for (const f of ["src/app/panel/magaza/_fis/liste.tsx", "src/app/panel/magaza/_fis/yeni.tsx", "src/app/panel/magaza/_fis/belge.tsx"]) {
    const src = read(f);
    assert.match(src, /const kapi = await magazaKapisi\(\)|\[kapi, \{ id \}\] = await Promise\.all\(\[magazaKapisi\(\)/, f);
    assert.match(src, /const k = tur === "transfer" \? depoKapisi\(kapi\) : kapi;/, f);
    assert.match(src, /if \(!k\.acik\)/, f);
  }
});
