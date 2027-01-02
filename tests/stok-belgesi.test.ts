// Mağaza stok belgesi (KP-46a; docs/MAGAZA-STOK.md, sözleşme docs/MAGAZA-STOK-SOZLESME.md), veritabanısız:
// - saf durum makinesi (src/lib/perakende/stok-belgesi.ts): her eylem × tür × durum geçişi açık tabloyla, sürümün değiştiği
//   geçişler, eylemin yetkisi, okutmanın kabulü (açık belgede normal, bitirilmiş onaysız sayımda geç gelen, onaydan sonra red);
// - olay anı (cihazın saat farkı düzelir), satır özeti (t* geri alınmamış en eski olay), şemalar;
// - yetki: `stok.say` yönetici, müdür, personel; `stok.onay` yönetici ve müdür;
// - sızıntı kapısı: tabloları ve veri katmanını yalnız izinli dosyalar okur; kafenin okuyucuları, stok sayımı ekranı, Zayi,
//   dışa aktarım ve muhasebe paketi okumaz; yedek tabloları tam alır;
// - göç yalnız ekleme; şube profili kilidi öbür kilitlerden sonra; tasarım notu asistanın bilgi tabanında yok.
// Çalıştırma: npx tsx --test tests/stok-belgesi.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { test } from "node:test";

import { EXCLUDED_DOCS } from "../src/lib/assistant/knowledge-build";
import { KNOWLEDGE } from "../src/lib/assistant/knowledge-data";
import { TABLE_RULES } from "../src/lib/backup/format";
import {
  adetleSayilir,
  BELGE_DURUMLARI,
  BELGE_KAPALI,
  BELGE_TURLERI,
  belgeAcmaSemasi,
  belgeSemaHatasi,
  CIKIS_NEDENLERI,
  EYLEMLER,
  eylemYetkisi,
  gecis,
  ilkDurum,
  kasayaGider,
  nedenSemasi,
  OLAY_TOPLU_EN_COK,
  okutmaBarkodu,
  okutmaGonderimiSemasi,
  okutmaKabulu,
  olayAni,
  satirOzeti,
  turunDurumlari,
  type BelgeDurumu,
  type BelgeEylemi,
  type BelgeTuru,
} from "../src/lib/perakende/stok-belgesi";
import { can } from "../src/lib/roles";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = (f: string) => readFileSync(f, "utf8");

function kaynaklar(dir: string): string[] {
  const out: string[] = [];
  for (const ad of readdirSync(dir)) {
    const p = join(dir, ad);
    if (statSync(p).isDirectory()) out.push(...kaynaklar(p));
    else if (/\.(ts|tsx|mts|mjs)$/.test(ad)) out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- Durum makinesi

/** Beklenen geçişler (sözleşme › Durumlar): `eylem tür kaynak → hedef (sürüm)` */
const BEKLENEN: Record<string, { hedef: BelgeDurumu; surum: boolean }> = {
  "bitir sayim sayiliyor": { hedef: "kasada", surum: true },
  "tamamla mal_kabul taslak": { hedef: "onaylandi", surum: true },
  "tamamla cikis taslak": { hedef: "onaylandi", surum: true },
  "devam sayim kasada": { hedef: "sayiliyor", surum: true },
  "devam sayim incelemede": { hedef: "sayiliyor", surum: true },
  "onayla sayim incelemede": { hedef: "onaylandi", surum: true },
  "iptal sayim sayiliyor": { hedef: "iptal", surum: true },
  "iptal sayim kasada": { hedef: "iptal", surum: true },
  "iptal sayim incelemede": { hedef: "iptal", surum: true },
  "iptal mal_kabul taslak": { hedef: "iptal", surum: true },
  "iptal cikis taslak": { hedef: "iptal", surum: true },
  "geri_cek sayim onaylandi": { hedef: "geri_cekildi", surum: true },
  "geri_cek mal_kabul onaylandi": { hedef: "geri_cekildi", surum: true },
  "geri_cek cikis onaylandi": { hedef: "geri_cekildi", surum: true },
  "kasa_sonucu sayim kasada": { hedef: "incelemede", surum: false },
  "kasa_yeniden sayim onaylandi": { hedef: "kasada", surum: true },
  // Denemenin devri: denemede hesaplanan, uygulanmamış sayım yeni sürümle kasaya döner
  "kasa_deneme_bitti sayim incelemede": { hedef: "kasada", surum: true },
  "kasa_deneme_bitti sayim onaylandi": { hedef: "kasada", surum: true },
  "kasa_uyguladi sayim onaylandi": { hedef: "uygulandi", surum: false },
  "kasa_uyguladi sayim geri_cekildi": { hedef: "uygulandi", surum: false },
  "kasa_uyguladi mal_kabul onaylandi": { hedef: "uygulandi", surum: false },
  "kasa_uyguladi mal_kabul geri_cekildi": { hedef: "uygulandi", surum: false },
  "kasa_uyguladi cikis onaylandi": { hedef: "uygulandi", surum: false },
  "kasa_uyguladi cikis geri_cekildi": { hedef: "uygulandi", surum: false },
  // Depo transferi (iç depolar, sözleşme seviyesi 3): mal kabulün yaşam döngüsü; sayıma özel eylemler yok
  "tamamla transfer taslak": { hedef: "onaylandi", surum: true },
  "iptal transfer taslak": { hedef: "iptal", surum: true },
  "geri_cek transfer onaylandi": { hedef: "geri_cekildi", surum: true },
  "kasa_uyguladi transfer onaylandi": { hedef: "uygulandi", surum: false },
  "kasa_uyguladi transfer geri_cekildi": { hedef: "uygulandi", surum: false },
};

test("durum makinesi: her eylem × tür × durum açık tabloyla; tabloda olmayan her geçiş doğal cümleyle reddedilir", () => {
  let izinli = 0;
  for (const eylem of EYLEMLER) {
    for (const tur of BELGE_TURLERI) {
      for (const durum of turunDurumlari(tur)) {
        const g = gecis(eylem, tur, durum);
        const b = BEKLENEN[`${eylem} ${tur} ${durum}`];
        if (b) {
          assert.deepEqual(g, { ok: true, ...b }, `${eylem} ${tur} ${durum}`);
          assert.ok(turunDurumlari(tur).includes(b.hedef), `${tur} ${b.hedef} türün durumu`);
          izinli++;
        } else {
          assert.equal(g.ok, false, `${eylem} ${tur} ${durum} izinli olmamalı`);
          if (!g.ok) {
            assert.ok(g.hata.length >= 10, `${eylem} ${tur} ${durum}: ${g.hata}`);
            assert.doesNotMatch(g.hata, /undefined|null|\b(sayim|mal_kabul|cikis|transfer|geri_cek|kasa_\w+)\b/, `${eylem} ${tur} ${durum}: ${g.hata}`);
            assert.doesNotMatch(g.hata, /\.$/, "cümle noktasız");
          }
        }
      }
    }
  }
  assert.equal(izinli, Object.keys(BEKLENEN).length, "tablonun her satırı geçerli bir (tür, durum) çiftinde");
});

test("durum makinesi: doğal cümleler (onaydan sonra iptal yok, uygulanmış belge geri çekilmez, sayım Tamamla ile kapanmaz)", () => {
  const hata = (e: BelgeEylemi, t: BelgeTuru, d: BelgeDurumu) => {
    const g = gecis(e, t, d);
    assert.equal(g.ok, false);
    return g.ok ? "" : g.hata;
  };
  assert.equal(hata("iptal", "sayim", "onaylandi"), "Sayım onaylandı: iptal edilmez, kasada uygulanmadıysa geri çekin");
  assert.equal(hata("geri_cek", "mal_kabul", "uygulandi"), "Mal kabul kasada uygulandı: geri çekilmez, düzeltmeyi yeni sayımla ya da stok çıkışıyla yapın");
  assert.equal(hata("geri_cek", "transfer", "uygulandi"), "Depo transferi kasada uygulandı: geri çekilmez, düzeltmeyi ters yönde yeni bir transferle yapın");
  assert.equal(hata("geri_cek", "sayim", "incelemede"), "Sayım henüz onaylanmadı: geri çekmek yerine iptal edin");
  assert.equal(hata("onayla", "sayim", "kasada"), "Fark henüz kasada hesaplanıyor: kasanın sonucu gelince onaylayın");
  assert.equal(hata("onayla", "sayim", "sayiliyor"), "Sayım henüz bitirilmedi: önce Bitir'e basın");
  assert.equal(hata("bitir", "sayim", "kasada"), "Sayım zaten bitirildi: fark kasada hesaplanıyor");
  assert.equal(hata("tamamla", "sayim", "sayiliyor"), "Sayım Tamamla ile değil, Bitir ile kasaya gider");
  assert.equal(hata("bitir", "cikis", "taslak"), "Stok çıkışı belgesi sayım gibi bitirilmez: Tamamla ile kapanır");
  assert.equal(hata("devam", "sayim", "onaylandi"), "Sayım onaylandı: saymaya devam edilemez");
  assert.equal(hata("iptal", "sayim", "iptal"), "Sayım iptal edilmiş");
  // Depo transferi Tamamla ile kapanır; sayıma özel eylemler transferde yok
  assert.equal(hata("bitir", "transfer", "taslak"), "Depo transferi belgesi sayım gibi bitirilmez: Tamamla ile kapanır");
  assert.equal(hata("onayla", "transfer", "taslak"), "Depo transferi belgesi sayım gibi bitirilmez: Tamamla ile kapanır");
  assert.equal(hata("devam", "transfer", "onaylandi"), "Depo transferi belgesi sayım gibi bitirilmez: Tamamla ile kapanır");
  assert.equal(hata("kasa_sonucu", "transfer", "onaylandi"), "Depo transferi belgesinde bu işlem yok");
  assert.equal(hata("kasa_yeniden", "transfer", "onaylandi"), "Depo transferi belgesinde bu işlem yok");
  assert.equal(hata("iptal", "transfer", "onaylandi"), "Depo transferi onaylandı: iptal edilmez, kasada uygulanmadıysa geri çekin");
});

test("sürüm: kasanın işini başlatan ve kaldıran geçişte değişir; incelemede ve uygulandı geçişinde değişmez", () => {
  for (const [k, v] of Object.entries(BEKLENEN)) {
    const hedef = v.hedef;
    assert.equal(v.surum, hedef !== "incelemede" && hedef !== "uygulandi", k);
  }
  assert.deepEqual(BELGE_DURUMLARI.filter(kasayaGider), ["kasada", "onaylandi"]);
  assert.equal(ilkDurum("sayim"), "sayiliyor");
  assert.equal(ilkDurum("mal_kabul"), "taslak");
  assert.equal(ilkDurum("cikis"), "taslak");
  assert.equal(ilkDurum("transfer"), "taslak");
  assert.deepEqual(turunDurumlari("transfer"), turunDurumlari("mal_kabul"));
  assert.deepEqual([...BELGE_TURLERI], ["sayim", "mal_kabul", "cikis", "transfer"]);
});

test("eylemin yetkisi: sayan bitirir ve mal kabulü tamamlar; onay, devam, iptal, geri çekme ve çıkışın tamamlanması yetkilide", () => {
  assert.equal(eylemYetkisi("bitir", "sayim"), "stok.say");
  assert.equal(eylemYetkisi("tamamla", "mal_kabul"), "stok.say");
  assert.equal(eylemYetkisi("tamamla", "cikis"), "stok.onay");
  // Transfer toplam stoğu değiştirmez: sayan tamamlar (mal kabulün kuralı)
  assert.equal(eylemYetkisi("tamamla", "transfer"), "stok.say");
  for (const e of ["devam", "onayla", "iptal", "geri_cek"] as const) for (const t of BELGE_TURLERI) assert.equal(eylemYetkisi(e, t), "stok.onay", `${e} ${t}`);
  for (const e of ["kasa_sonucu", "kasa_yeniden", "kasa_uyguladi"] as const) assert.equal(eylemYetkisi(e, "sayim"), null);
});

test("okutmanın kabulü: açık belgede normal; bitirilmiş onaysız sayımda geç gelen; onaydan sonra red", () => {
  assert.deepEqual(okutmaKabulu("sayiliyor"), { kabul: "normal" });
  assert.deepEqual(okutmaKabulu("taslak"), { kabul: "normal" });
  assert.deepEqual(okutmaKabulu("kasada"), { kabul: "gec", hedef: "kasada" });
  assert.deepEqual(okutmaKabulu("incelemede"), { kabul: "gec", hedef: "kasada" });
  for (const d of ["onaylandi", "uygulandi", "iptal", "geri_cekildi"] as const) assert.deepEqual(okutmaKabulu(d), { kabul: "red", hata: BELGE_KAPALI }, d);
});

// ---------------------------------------------------------------- Saat ve satır özeti

test("olayın anı: cihazın saat farkı düzelir, varıştan sonraya düşmez", () => {
  const varis = new Date("2026-12-11T10:00:00Z");
  // Cihaz 5 dakika geri: gönderim 09:55, olay 09:50 → panelde 09:55
  assert.equal(olayAni(new Date("2026-12-11T09:50:00Z"), new Date("2026-12-11T09:55:00Z"), varis).toISOString(), "2026-12-11T09:55:00.000Z");
  // Cihaz ileride ve olay gönderimden sonra (bozuk saat): varış
  assert.equal(olayAni(new Date("2026-12-11T10:30:00Z"), new Date("2026-12-11T10:00:00Z"), varis).toISOString(), varis.toISOString());
});

test("olayın anı belgenin açılışından önceye düşmez: saati kuyruktayken düzelen cihazın eski olayı t*'ı yıllar geriye çekmez", () => {
  const varis = new Date("2026-12-11T16:30:00Z");
  const acildi = new Date("2026-12-11T16:29:49Z");
  // Olay yanlış saatle (2000) kuyruğa girdi, gönderim düzelmiş saatle: alt sınır yokken 2000'e düşerdi
  assert.equal(olayAni(new Date("2000-01-01T00:00:00Z"), varis, varis).toISOString(), "2000-01-01T00:00:00.000Z");
  assert.equal(olayAni(new Date("2000-01-01T00:00:00Z"), varis, varis, acildi).toISOString(), acildi.toISOString());
  // Saati tutarlı biçimde geri cihaz (gönderim ve olay ikisi de 1999–2000): fark düzeltmesi yeter, açılıştan sonraki an değişmez
  assert.equal(olayAni(new Date("1999-12-31T23:59:59Z"), new Date("2000-01-01T00:00:00Z"), varis, acildi).toISOString(), "2026-12-11T16:29:59.000Z");
  // Açılış varıştan sonra olamaz ama olsa da an varışı aşmaz
  assert.equal(olayAni(new Date("2000-01-01T00:00:00Z"), varis, varis, new Date("2026-12-12T00:00:00Z")).toISOString(), varis.toISOString());
});

test("satır özeti: ürün başına toplam; t* geri alınmamış en eski olay (geri alınan ve geri alan girmez); bilinmeyen barkod girmez", () => {
  const z = (dk: number) => new Date(Date.UTC(2026, 11, 11, 9, dk));
  const ozet = satirOzeti([
    { id: "a", urunId: 7, adet: 1, zaman: z(1), geriAlinan: null },
    { id: "b", urunId: 7, adet: 3, zaman: z(5), geriAlinan: null },
    { id: "c", urunId: 7, adet: -1, zaman: z(9), geriAlinan: "a" },
    { id: "d", urunId: 3, adet: 2, zaman: z(2), geriAlinan: null },
    { id: "e", urunId: 3, adet: -2, zaman: z(3), geriAlinan: "d" },
    { id: "f", urunId: null, adet: 4, zaman: z(4), geriAlinan: null },
    { id: "g", urunId: 9, adet: 2, zaman: z(6), geriAlinan: null },
  ]);
  assert.deepEqual(ozet, [
    { urunId: 7, sayilan: 3, ilkOkutma: z(5), sonOkutma: z(5) },
    { urunId: 9, sayilan: 2, ilkOkutma: z(6), sonOkutma: z(6) },
  ]);
});

// ---------------------------------------------------------------- Şemalar

const hataOf = (r: { success: boolean; error?: unknown }) => (r.success ? null : belgeSemaHatasi(r.error as never));

test("belge açma şeması: sayımın kapsamı, bölümün kategorisi, mal kabulün kaynağı, çıkışın nedeni", () => {
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "sayim", kapsam: "tam" }), { tur: "sayim", kapsam: "tam", depo: null, not: null });
  // Bölümün kategori yolları katalogdaki gibi yazılır, tekrar düşer
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "sayim", kapsam: "bolum", kategoriler: [" Bedroom >  Bed Linen ", "Bedroom > Bed Linen", "Kitchen"] }), { tur: "sayim", kapsam: "bolum", kategoriler: ["Bedroom > Bed Linen", "Kitchen"], depo: null, not: null });
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "sayim", kapsam: "bolum" })), "Kategori sayımı için en az bir kategori seçin");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "sayim", kapsam: "tam", kategoriler: ["A"] })), "Tam sayımda kategori seçilmez");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "sayim", kapsam: "bolum", kategoriler: ["A"], acilis: true })), "Açılış sayımı tam sayımdır");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "sayim", kapsam: "tam", beklenen: 3 })), "Tanınmayan alan: beklenen");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "mal_kabul", kaynakTur: "ithalat" })), "İthalat beyanının numarasını yazın");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "mal_kabul", kaynakTur: "tedarikci" })), "Tedarikçi faturasının numarasını yazın");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "mal_kabul", kaynakTur: "duzeltme" })), "Düzeltmenin nedenini nota yazın");
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: " INV-12 ", tedarikciAdi: "Acme" }), { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-12", tedarikciAdi: "Acme", depo: null, bolum: null, not: null });
  // Numune ayrı neden (S-14; kasanın seviyesine belgeAc bakar), bilinmeyen neden seçilmemiş sayılır
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "cikis", neden: "numune" }), { tur: "cikis", neden: "numune", depo: null, bolum: null, not: null });
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "cikis", neden: "hediye" })), "Stok çıkışının nedenini seçin");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "cikis", neden: "diger" })), "Çıkışın nedenini nota yazın");
  assert.deepEqual([...CIKIS_NEDENLERI], ["hasar", "kayip", "tedarikciye_iade", "ic_kullanim", "numune", "diger"]);
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "zayi" })), "Belge türünü seçin: sayım, mal kabul, stok çıkışı ya da depo transferi");
  // Yer (iç depo): mal kabulde giriş yeri, çıkışta çıkış yeri, sayımda sayılan yer; yoksa ya da null ise Mağaza
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: 4 }), { tur: "mal_kabul", kaynakTur: "duzeltme", kaynakNo: null, tedarikciAdi: null, depo: 4, bolum: null, not: "Raf" });
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "cikis", neden: "hasar", depo: null }), { tur: "cikis", neden: "hasar", depo: null, bolum: null, not: null });
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "sayim", kapsam: "tam", depo: 2 }), { tur: "sayim", kapsam: "tam", depo: 2, not: null });
  for (const depo of [0, -1, 1.5, "3", 2_147_483_648]) assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "cikis", neden: "hasar", depo })), "Depo bulunamadı", String(depo));
  // Varsayılan bölüm: mal kabul, çıkış ve transferde; sayımda bölüm okuturken seçilir
  assert.equal(belgeAcmaSemasi.parse({ tur: "cikis", neden: "hasar", depo: 2, bolum: 7 }).tur === "cikis" && (belgeAcmaSemasi.parse({ tur: "cikis", neden: "hasar", depo: 2, bolum: 7 }) as { bolum: number | null }).bolum, 7);
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "sayim", kapsam: "tam", depo: 2, bolum: 7 })), "Tanınmayan alan: bolum");
  // Açılış sayımı yalnız Mağaza'da; hedef yalnız transferde
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "sayim", kapsam: "tam", acilis: true, depo: 2 })), "Açılış sayımı yalnız Mağaza'da yapılır");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "mal_kabul", kaynakTur: "duzeltme", not: "x", hedefDepo: 2 })), "Tanınmayan alan: hedefDepo");
  // Depo transferi: Nereden ve Nereye (biri Mağaza olabilir, ikisi aynı olamaz; ikisi de Mağaza da olamaz)
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "transfer", depo: 1 }), { tur: "transfer", depo: 1, hedefDepo: null, bolum: null, not: null });
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "transfer", hedefDepo: 1, not: " arka " }), { tur: "transfer", depo: null, hedefDepo: 1, bolum: null, not: "arka" });
  assert.deepEqual(belgeAcmaSemasi.parse({ tur: "transfer", depo: 1, hedefDepo: 2 }), { tur: "transfer", depo: 1, hedefDepo: 2, bolum: null, not: null });
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "transfer", depo: 1, hedefDepo: 1 })), "Nereden ve Nereye aynı olamaz");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "transfer" })), "Nereden ve Nereye aynı olamaz");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "transfer", depo: null, hedefDepo: null })), "Nereden ve Nereye aynı olamaz");
  assert.equal(hataOf(belgeAcmaSemasi.safeParse({ tur: "transfer", depo: 1, neden: "hasar" })), "Tanınmayan alan: neden");
  assert.equal(hataOf(nedenSemasi.safeParse("  a ")), "Nedenini yazın (en az 3 karakter)");
  assert.equal(nedenSemasi.parse("  Yanlış şube  "), "Yanlış şube");
});

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("okutma şeması: kimlik uuid, barkod ya da ürün zorunlu, adet sıfır değil, eksi yalnız geri almada, en çok 200, aynı kimlik iki kez yok", () => {
  const g = (olaylar: unknown[]) => okutmaGonderimiSemasi.safeParse({ cihaz: "telefon-abc123", gonderim: "2026-12-11T10:00:00Z", olaylar });
  const o = (x: Record<string, unknown> = {}) => ({ id: UUID(1), barkod: " 0123 4567 ", adet: 1, zaman: "2026-12-11T09:59:00+03:00", ...x });
  const ok = g([o()]);
  assert.ok(ok.success);
  if (ok.success) {
    assert.equal(ok.data.olaylar[0].barkod, "0123 4567");
    assert.equal(ok.data.olaylar[0].zaman.toISOString(), "2026-12-11T06:59:00.000Z");
    assert.equal(ok.data.cihazAdi, null);
  }
  assert.equal(okutmaBarkodu(" 0123 4567 "), "01234567");
  assert.equal(hataOf(g([o({ id: "x" })])), "Okutmanın kimliği geçersiz");
  assert.equal(hataOf(g([o({ barkod: null })])), "Okutmada barkod ya da ürün yok");
  assert.equal(hataOf(g([o({ adet: 0 })])), "Adet sıfır olamaz");
  assert.equal(hataOf(g([o({ adet: 1.5 })])), "Adet tam sayı olmalı");
  assert.equal(hataOf(g([o({ adet: -1 })])), "Eksi adet yalnız geri almada olur");
  assert.equal(hataOf(g([o({ geriAlinan: UUID(1), adet: -1 })])), "Okutma kendisini geri alamaz");
  assert.equal(hataOf(g([o({ beklenen: 3 })])), "Tanınmayan alan: beklenen");
  assert.equal(hataOf(g([o(), o()])), "Aynı okutma gönderimde iki kez var");
  assert.equal(hataOf(g([])), "Gönderilecek okutma yok");
  assert.equal(hataOf(g(Array.from({ length: OLAY_TOPLU_EN_COK + 1 }, (_, i) => o({ id: UUID(i + 1) })))), `Bir gönderimde en çok ${OLAY_TOPLU_EN_COK} okutma`);
  assert.equal(hataOf(okutmaGonderimiSemasi.safeParse({ cihaz: "kısa", gonderim: "2026-12-11T10:00:00Z", olaylar: [o()] })), "Cihazın kimliği geçersiz");
  assert.ok(okutmaGonderimiSemasi.safeParse({ cihaz: "kasa:KASA-0001-abcd", gonderim: "2026-12-11T10:00:00Z", olaylar: [o()] }).success);
});

test("kesirli birim belgeye girmez: metre ve kilo adetle sayılmaz", () => {
  for (const b of ["adet", "cift", "takim", "paket", null]) assert.equal(adetleSayilir(b), true, String(b));
  for (const b of ["metre", "kg"]) assert.equal(adetleSayilir(b), false, b);
});

// ---------------------------------------------------------------- Yetki

test("yetki: stok.say yönetici, müdür, personel; stok.onay yönetici ve müdür; muhasebeci hiçbiri; ROLLER.md'de yazılı", () => {
  for (const r of ["admin", "manager", "staff"] as const) assert.equal(can(r, "stok.say"), true, r);
  assert.equal(can("accountant", "stok.say"), false);
  for (const r of ["admin", "manager"] as const) assert.equal(can(r, "stok.onay"), true, r);
  for (const r of ["staff", "accountant"] as const) assert.equal(can(r, "stok.onay"), false, r);
  const roller = read("docs/ROLLER.md");
  assert.match(roller, /\| `stok\.say` \|/);
  assert.match(roller, /\| `stok\.onay` \|/);
  // Sunucu eylemleri yalnız bu iki yetenekle kapılanır; şubesiz personel ve kör sayım veri katmanında
  const eylem = read("src/server/actions/stok-belgesi.ts");
  const kapilar = [...eylem.matchAll(/requireCan\("([\w.]+)", "sube"\)/g)].map((m) => m[1]);
  assert.ok(kapilar.length >= 11);
  assert.deepEqual([...new Set(kapilar)].sort(), ["stok.onay", "stok.say"]);
  assert.doesNotMatch(eylem, /\.partial\(/);
  const veri = read("src/server/perakende/stok-belgesi.ts");
  assert.match(veri, /if \(!isAdmin\(kisi\.role\) && !kisi\.branchId\) throw new UserError\(STOK_SUBESIZ\);/);
  assert.match(veri, /if \(yetkili\) Object\.assign\(satir, \{ sayilmadi: x\.sayilmadi, beklenen: x\.beklenen, fark: x\.fark, hareketGordu: x\.hareketGordu \}\);/);
});

// ---------------------------------------------------------------- Sızıntı kapısı

function iceAktarmalar(kaynak: string): string[] {
  const out: string[] = [];
  const kalip = /\b(?:import|export)\s[^;'"`]*?\bfrom\s*["'`]([^"'`]+)["'`]|\bimport\s*["'`]([^"'`]+)["'`]|\b(?:import|require)\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g;
  for (const m of kaynak.matchAll(kalip)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** İçe aktarmanın depo içindeki yolu, uzantısız ve sondaki `/index`'siz (`stok-belgesi.js` de `stok-belgesi` sayılır) */
function yolCoz(dosya: string, yol: string): string | null {
  const ham = yol.startsWith("@/") ? posix.join("src", yol.slice(2)) : yol.startsWith("./") || yol.startsWith("../") ? posix.join(dirname(dosya).split("\\").join("/"), yol) : null;
  return ham === null ? null : ham.replace(/\.(?:[cm]?[jt]sx?)$/, "").replace(/\/index$/, "");
}

/**
 * Dosya stok belgesinin tablolarını adıyla anar ya da veri katmanını (ya da eylemlerini) içe aktarır. Tablo adı tek tek sayılmaz:
 * `magazaStok` ile başlayan her şema adı (belgeler, okutmalar, satırlar, cihazlar, özetler ve sonra eklenecek tablo) yakalanır
 */
function belgeyeDokunur(dosya: string, kaynak: string): boolean {
  if (/magazaStok[A-Z]\w*|magaza_stok_/.test(kaynak)) return true;
  return iceAktarmalar(kaynak).some((y) => {
    const c = yolCoz(dosya, y);
    // Veri katmanı, eylemleri ve kasa uçlarının veri katmanı ile denetimi (KP-46b)
    return c !== null && ["src/server/perakende/stok-belgesi", "src/server/actions/stok-belgesi", "src/server/perakende/stok-kasa", "src/server/asilpos/stok-belgesi", "src/server/perakende/bolum-sayimi", "src/server/actions/bolum-sayimi"].includes(c);
  });
}

test("sızıntı kapısının bulucusu: takma adlı, göreli ve dinamik içe aktarmayı yakalar; saf kurallar serbest", () => {
  const evet: [string, string][] = [
    ["src/app/panel/sayim/page.tsx", 'import { belgeGetir } from "@/server/perakende/stok-belgesi";'],
    ["src/server/stock/x.ts", 'import { belgeGetir } from "../perakende/stok-belgesi";'],
    ["src/server/stock/x.ts", 'const m = await import("../perakende/stok-belgesi");'],
    // Uzantılı ve dizin içe aktarması (tip denetimi `.js`'i kabul eder)
    ["src/server/data/count-progress.ts", 'import { stokBelgesiVar } from "../perakende/stok-belgesi.js";'],
    ["src/server/data/x.ts", 'import { stokBelgesiVar } from "@/server/perakende/stok-belgesi.ts";'],
    ["src/server/data/x.ts", 'export * from "../actions/stok-belgesi/index";'],
    ["src/app/panel/x/page.tsx", 'import { stokBelgesiniGetir } from "@/server/actions/stok-belgesi";'],
    ["src/server/data/x.ts", 'import { bolumOnayiOku } from "@/server/perakende/bolum-sayimi";'],
    ["src/server/data/x.ts", "db.select().from(s.magazaStokOkutmalari)"],
    // Bitir'in cihaz tablosu (KP-48b: kişi adı, cihaz adı, son temas, kuyruk) ve kasanın stok özeti
    ["src/app/panel/sayim/x.ts", "getDb().select().from(s.magazaStokCihazlari)"],
    ["src/server/data/x.ts", "db.select().from(schema.magazaStokOzetleri)"],
    ["scripts/x.ts", "select * from magaza_stok_cihazlari"],
    ["scripts/x.ts", "select * from magaza_stok_belgeleri"],
  ];
  for (const [f, k] of evet) assert.equal(belgeyeDokunur(f, k), true, `${f}: ${k}`);
  const hayir: [string, string][] = [
    ["src/app/panel/x/page.tsx", 'import { gecis } from "@/lib/perakende/stok-belgesi";'],
    ["src/server/stock/x.ts", "// veri katmanı src/server/perakende/stok-belgesi.ts'te"],
  ];
  for (const [f, k] of hayir) assert.equal(belgeyeDokunur(f, k), false, `${f}: ${k}`);
});

test("sızıntı kapısı: tabloları ve veri katmanını yalnız izinli dosyalar okur; kafenin okuyucuları, stok sayımı ve Zayi okumaz", () => {
  const IZINLI = new Set([
    // Şemanın tanımı
    "src/server/db/schema.ts",
    "src/server/db/schema/perakende.ts",
    // Veri katmanı (tek yazan ve okuyan) ve onun sunucu eylemleri
    "src/server/perakende/stok-belgesi.ts",
    "src/server/actions/stok-belgesi.ts",
    // Şube profili kilidi (yalnız "belge var mı")
    "src/server/actions/branches.ts",
    // Şube silme engeli (yalnız sayı)
    "src/server/branches.ts",
    // Şubenin kayıtlarını dışa aktarma (yalnız tablo adı; satırları asıl yönetici indirir, docs/SUBE.md › Dışa aktarma)
    "src/lib/sube-disa-aktarma.ts",
    // Kalıcı silme (yalnız Silinenler'deki şubenin satırları; kurallar tablo adıyla, docs/SUBE.md › Kalıcı silme)
    "src/server/sube-kalici-silme.ts",
    // İç depoların veri katmanı: arşiv kuralı için deponun açık belgesi ve gerçek özetin depo dağılımı (yalnız okur; belgeye
    // yazmaz), Depolar listesinin ürün ve adet sayısı (yalnız stok.onay; kafede ve "Tümü"de mağaza kapısı inmez)
    "src/server/perakende/ic-depo.ts",
    // Depo bölümleri: belge uygulanınca okutmaları bölümlere ayırır (belgenin durumuna ve sürümüne yazmaz), okutma ekranının
    // bölüm adları; eylemi açık belgede okutmanın bölümünü değiştirir
    "src/server/perakende/depo-bolumu.ts",
    "src/server/actions/magaza-depo-bolumu.ts",
    // Yanlış okutulan barkodu düzeltme: açık belgede bilinmeyen barkodun okutmalarını seçilen ürüne geçirir (belgenin kapısı ve kilit
    // sırası; belgenin durumuna ve sürümüne yazmaz: tests/barkod-duzeltme-db.test.ts)
    "src/server/perakende/barkod-duzeltme.ts",
    // Bölüm sayımı: deponun yalnız seçilen bölümlerinin sayımı (belgenin satırları, bölüm durumları, onayın hesabı; veri
    // katmanının kilidi ve kapısıyla), eylemleri, okutma ekranı ve onay kartı; hepsi yalnız mağaza sayım sayfalarında
    "src/server/perakende/bolum-sayimi.ts",
    "src/server/actions/bolum-sayimi.ts",
    // Mağaza'nın bölümleri ve yerin ortak hesabı: belgenin kapısı ve kilit sırası; belgeden yalnız bu şubenin sayımları, okutmaları
    // ve uygulanmış satırları (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri; tests/magaza-bolumu-db.test.ts, magaza-bolum-sayimi-db)
    "src/server/perakende/yer.ts",
    "src/server/perakende/yer-toplami.ts",
    "src/server/perakende/yer-bolumleri.ts",
    // Önceki sayımları toplama: seçilen sayımların satırlarını okur (eski belgelere hiç yazmaz), toplamı yeni bir sayım belgesi
    // olarak yazar; belgenin kapısı, kilit sırası ve geçişleriyle (tests/sayim-topla-db.test.ts)
    "src/server/perakende/sayim-topla.ts",
    // Toplama belgesinin kartı: yalnız stokSayiminiOnayla eylemini çağırır, yalnız stok.onay'a çizilir
    "src/components/magaza/toplama-belgesi.tsx",
    // Tam depo sayımında hareketi okutmalara karışan ürün: yalnız stok-belgesi.ts ve kacak.ts çağırır; belge, satır ve okutmanın
    // adedi, anı ve bölümü (tests/tam-sayim-db.test.ts)
    "src/server/perakende/tam-sayim.ts",
    "src/components/magaza/sayim-ekrani.tsx",
    "src/components/magaza/bolum-onay-paneli.tsx",
    // Bölüm sayımının tarayıcı denemesi (npm test'te değil): kendi deneme şubesi, kendi yerel veritabanı (yalnız localhost)
    "scripts/magaza-bolum-sayimi-e2e.ts",
    "scripts/magaza-bolumleri-e2e.ts",
    "scripts/magaza-sayim-topla-e2e.ts",
    // Azalan ürün haberi: yalnız kasanın gerçek özeti (stoğu açık mağaza, stok.onay; personelde ve kafede sorgu yok:
    // tests/az-kalan-haberi-db.test.ts); belgeye bakmaz
    "src/server/perakende/az-kalan-haberi.ts",
    // Mağaza'da eksiye düşen ürünün uyarısı (Bugün'ün mağaza kartı): yalnız kasanın gerçek özeti (stoğu açık mağaza, stok.onay; personelde
    // yok). Geçiş günü penceresinin stok uyarısı: özetin anı ve onay bekleyen sayımın kimliği (yalnız okur; kafede sorgu yok). İkisi ve Stok
    // özeti uyarı çıkacakken kasayı bekleyen belgeleri de okur: türü, numarası ve Mağaza'ya ekleyeceği adet. Hepsi tests/gecis-stok-db.test.ts
    "src/server/perakende/magaza-eksi.ts",
    "src/server/perakende/gecis-stok.ts",
    "src/server/perakende/bekleyen-belge.ts",
    // Silinen şubenin durum kayıtları: tabloyu okumaz; `kapsam` sütununun şube kimliği olmadığını adıyla yazar (kapsam kilidi)
    "src/server/sube-durumu.ts",
    // Kasa uçları (KP-46b): veri katmanının kasaya dönük okumaları ve özet, uçların imza ve gövde denetimi, altı imzalı uç
    "src/server/perakende/stok-kasa.ts",
    // Denemenin devri: kasanın uyguladığı belgelerin okunması ve `gecis` mesajı (yalnız mağaza belgesi; kafede kapı tabloya inmez)
    "src/server/perakende/stok-devir.ts",
    "src/app/api/panel/pos/stok/uygulananlar/route.ts",
    "src/app/api/panel/pos/stok/gecis/route.ts",
    // Belgenin kasaya giden biçimi (liste yazar; bitir, tamamla ve onay boyunu denetler): yalnız mağaza belgesi için çağrılır
    "src/server/perakende/stok-kasa-cikti.ts",
    "src/server/asilpos/stok-belgesi.ts",
    "src/app/api/panel/pos/stok/belgeler/route.ts",
    "src/app/api/panel/pos/stok/isaret/route.ts",
    "src/app/api/panel/pos/stok/belge/sonuc/route.ts",
    "src/app/api/panel/pos/stok/belge/durum/route.ts",
    "src/app/api/panel/pos/stok/belge/uygulandi/route.ts",
    "src/app/api/panel/pos/stok/belge/olaylar/route.ts",
    "src/app/api/panel/pos/stok/ozet/route.ts",
    // Bağlantı sorusu (KP-46b): `stok` alanı yalnız perakende ve stoğu açık şubede, şubenin satırından karar verilerek; kafe
    // dalında sorgu yok (aşağıdaki test kaynağı, tests/stok-kasa-sabit-db.test.ts sorgu günlüğünü denetler)
    "src/app/api/panel/pos/baglanti/route.ts",
    // "Kasayı serbest bırak": uygulanmamış belgelerin kasa sahipliği bırakılır (yalnız perakende şubede, şubenin satırından)
    "src/server/asilpos/acilis.ts",
    // Telefonun sayımı (KP-48a): oturumlu uçların kapısı (şubenin satırından perakende ve stok kararı), sayım açma eylemi ve
    // mağaza sayım sayfaları; kafe şubesinde kapı belgeye inmeden döner (tests/magaza-sayim-db.test.ts)
    "src/server/perakende/sayim-telefon.ts",
    "src/server/actions/magaza-sayim.ts",
    "src/app/panel/magaza/sayim/page.tsx",
    "src/app/panel/magaza/sayim/yeni/page.tsx",
    "src/app/panel/magaza/sayim/[id]/page.tsx",
    // Bitiş ve onay (KP-48b): Bitir, onay paneli ve yetkilinin eylemleri sunucu eylemlerini çağırır; fark listesi veri
    // katmanının türünü okur. Hepsi yalnız mağaza sayım sayfalarında (kapı kafe şubesinde belgeye inmez)
    "src/components/magaza/fark-listesi.tsx",
    // Kapanmış belgeye yazılmayan okutmalar (yetkilinin kartı; yalnız türler, veri sayfadan gelir)
    "src/components/magaza/yazilmayan-okutmalar.tsx",
    "src/components/magaza/sayim-bitir.tsx",
    "src/components/magaza/acilis-uyarisi.tsx",
    "src/components/magaza/sayim-eylemleri.tsx",
    "src/components/magaza/sayim-onay-paneli.tsx",
    // "Bu mal sayılan adetlerin içinde mi?" yanıtının eylemi: iki sayım onayı paneli ortak kullanır
    "src/components/magaza/belge-yaniti.tsx",
    // Sayılmayan ürünün satırı ve unutulan okutma: yetkiliye başka sayımlardaki okutmaları ve kasanın son özetindeki stoğu okur
    // (yalnız okur; kapı stok.onay ve belgenin kendisi: tests/sayilmayan-satir-db.test.ts)
    "src/server/perakende/sayilmayan-satir.ts",
    // Onaylamadan önce bakılacaklar: onay bekleyen sayımın ürünlerinin önceki belgelerini okur (yalnız okur, kendi kapısı yok:
    // yalnız fark listesi ve onay çağırır, ikisi de stok.onay ister: tests/sayim-onay-uyarilari-db.test.ts)
    "src/server/perakende/onay-noktalari.ts",
    // Sayımda okutulduktan sonra tamamlanan belgeler ve onaylayanın yanıtı: aynı yerin belgelerini okur, incelemedeki sayımın
    // beklenen ve farkını yazar (kapı stok.onay ve belgenin kendisi: tests/sayim-belgeleri-db.test.ts)
    "src/server/perakende/sayim-belgeleri.ts",
    // Dosyadan açılış sayımı (KP-48c): olayları mevcut çekirdekle yazar ve dosyanın olaylarını geri alır (yalnız stok.onay,
    // yalnız sayım sürerken; kafe şubesinde kapı belgeye inmez: tests/magaza-sayim-dosya-db.test.ts) ve eylemleri
    "src/server/perakende/sayim-dosya.ts",
    "src/server/actions/magaza-sayim-dosya.ts",
    // Mal kabule dosyadan ekleme: aynı veri katmanı ve gövde (yalnız açık mal kabul; kafe şubesinde kapı belgeye inmez:
    // tests/magaza-mal-kabul-db.test.ts), eylemlerin ortak yanıtı, eylemleri ve sayfası
    "src/server/perakende/dosya-eylemi.ts",
    "src/server/actions/magaza-mal-kabul-dosya.ts",
    "src/app/panel/magaza/mal-kabul/[id]/dosya/page.tsx",
    // Dosyadan sayım sayfası: belgenin başlığı (sayım sayfalarının kapısı; kafe şubesinde belgeye inmez) ve yüklenmiş dosyalar
    "src/app/panel/magaza/sayim/[id]/dosya/page.tsx",
    // Dosyadan sayımın tarayıcı denemesi (npm test'te değil): kendi şubesinin belgesini, okutmalarını ve dosyanın olaylarını
    // kendi yerel veritabanında okur ve siler (yalnız localhost)
    "scripts/magaza-sayim-dosya-e2e.ts",
    // Mağaza sayımının tarayıcı denemesi (npm test'te değil; elle koşulur): kendi şubesinin deneme ürünlerini, belgelerini ve
    // stok özetini kendi yerel veritabanında yazar, okur ve siler (yalnız localhost; canlıya hiç bağlanmaz)
    "scripts/magaza-sayim-e2e.ts",
    // Bitiş ve onayın tarayıcı denemesi (KP-48b; npm test'te değil): aynı kurallarla, kasanın imzalı uçlarını da çağırır
    "scripts/magaza-sayim-onay-e2e.ts",
    // Mal kabul ve stok çıkışı (KP-49): listesi ve belge ekranı (kapı sayımınki: kafe şubesinde ve "Tümü"de belgeye inmez),
    // açma formu, Tamamla penceresi ve yetkilinin eylemleri sunucu eylemlerini çağırır; tarayıcı denemesi (npm test'te değil)
    // kendi yerel veritabanında aynı kurallarla
    "src/app/panel/magaza/_fis/liste.tsx",
    "src/app/panel/magaza/_fis/belge.tsx",
    // Açma sayfası yalnız kasanın son bildirdiği seviyeyi okur: "Numune" seviye 2'den (S-14)
    "src/app/panel/magaza/_fis/yeni.tsx",
    "src/components/magaza/fis-ac-formu.tsx",
    "src/components/magaza/fis-tamamla.tsx",
    "src/components/magaza/fis-eylemleri.tsx",
    "scripts/magaza-mal-kabul-e2e.ts",
    // Mal kabule dosyadan eklemenin tarayıcı denemesi
    "scripts/magaza-mal-kabul-dosya-e2e.ts",
    // Depolar (İç depolar): yalnız kasanın son bildirdiği seviyeyi okur (3'ün altında kasanın cümlesi); kapı stok.onay ve İç
    // depolar, kafede ve "Tümü"de veriye inmez. Depo transferi sayfaları yukarıdaki _fis dosyalarını kullanır
    "src/app/panel/magaza/depolar/page.tsx",
    // Ürün bul ve Ürünler'in son bilinen stoğu (KP-23): kasanın gerçek stok özeti ve açık sayımın KAPSAMI (kör sayım: adet
    // yetkisiz kişinin yanıtına girmez); belgeye yazmaz
    "src/server/perakende/urun-bul.ts",
    // Toplu içe aktarma ve geri alması (KP-21): eklenen ürün stok belgesine ya da okutmaya girdiyse arşivlenmez; ürününü
    // bekleyen okutmalar bağlanır ya da geri almada yeniden bekler (Bekleyen barkod; veri katmanının işlevleriyle)
    "src/server/perakende/ice-aktarma.ts",
    // Ürün katalogu: yeni ürün ile barkod ya da birim değişikliği, ürününü bekleyen okutmaları aynı işlemde bağlar (Bekleyen
    // barkod; yalnız veri katmanının iki işlevi, tabloya dokunmaz)
    "src/server/perakende/katalog.ts",
    // Etiket (KP-52): mal kabulün ürünleri ve bekleyen okutmaların mağaza içi kodları (kod onlarla çakışmasın); kapısı katalog.yonet
    "src/server/perakende/etiket.ts",
    // Ürün ekranlarının ölçümü: stok özeti kendi geçici veritabanına kasanın yazımıyla
    "scripts/perakende-urun-olcum.ts",
    "scripts/magaza-urun-e2e.ts",
    // Mağazanın Bugün kartı (KP-56): süren sayım ve taslak belgelerin yalnız sayısı ve kimliği (veri katmanının magazaGunu'su);
    // kapı kafe şubesinde, "Tümü"de ve şubesiz kişide belgeye inmez (tests/magaza-yetkileri-db.test.ts). Bugün'ün kendisi
    // (sayfa ve kafe kartları) okumaz: aşağıda kafenin okuyucuları arasında
    "src/app/panel/bugun/today-magaza.tsx",
    // "Onay bekliyor" bildirimi: zilin mağaza satırları yalnız onay bekleyen sayımın ve taslak çıkışın sayısını, en büyük
    // kimliğini ve sürümünü okur (yalnız stok.onay'a; kapsamda mağaza yoksa sorgu yok: tests/magaza-bildirim-db.test.ts); telefon
    // bildirimi belgenin durumunu ve çıkışın ilk okutmasının kimliğini okur (yazmaz)
    "src/server/bell/magaza.ts",
    "src/server/notify/magaza-belge-push.ts",
    // Mağaza yetkilerinin tarayıcı denemesi (KP-56; npm test'te değil, elle koşulur): kendi deneme şubelerinin belgelerini
    // kendi yerel veritabanında veri katmanıyla açar ve siler (yalnız localhost)
    "scripts/magaza-yetkileri-e2e.ts",
    // Mağazanın KDV'sinin tarayıcı denemesi (14 Aralık 2026; npm test'te değil, elle koşulur): önceki koşunun kendi deneme
    // şubelerindeki belgelerini kendi yerel veritabanında siler (belge açmaz; yalnız localhost)
    "scripts/magaza-kdv-e2e.ts",
    // Türkiye ve Kenya ayrımının tarayıcı denemesi (15 Aralık 2026; npm test'te değil, elle koşulur): önceki koşunun kendi
    // deneme şubelerindeki belgelerini kendi yerel veritabanında siler (belge açmaz; yalnız localhost)
    "scripts/magaza-tr-ke-e2e.ts",
    // Kamerayla okutmanın tarayıcı denemesi (KP-47b; npm test'te değil, elle koşulur): kendi deneme şubesinin sayımını
    // kendi yerel veritabanında veri katmanıyla açar, okutmalarını okur ve siler (yalnız localhost)
    "scripts/barkod-kamera-e2e.ts",
    // Depo bölümlerinin tarayıcı denemesi: kendi mağazaları
    "scripts/magaza-depo-bolumu-e2e.ts",
    "scripts/magaza-barkod-duzeltme-e2e.ts",
    "scripts/magaza-okutma-kabugu-e2e.ts",
    "scripts/magaza-bolum-ayirma-e2e.ts",
    // Kişinin dili denemeleri: kendi deneme mağazalarının belgelerini yazar ve sayfalarını açar (yerel veritabanı)
    "scripts/dil-e2e-ortak.ts",
    "scripts/dil-magaza-e2e.ts",
    // Açılış adımlarının tarayıcı denemesi (geçiş günü, reddedilen gün sonu, stok koduyla sayım): aynı deneme mağazası
    "scripts/magaza-acilis-e2e.ts",
    "scripts/dil-aynilik-e2e.ts",
    // Stok özeti (KP-24a): kasanın gerçek ya da deneme özeti (stokOzeti), son onaylı ya da uygulanmış sayımın anı ve açılış
    // sayımı yapıldı mı (yalnız okur; belgeye yazmaz; yalnız stok.onay, kafede ve "Tümü"de mağaza kapısı inmez)
    "src/server/perakende/stok-ozeti.ts",
    // Deneme sürerken uyarı: kasanın bildirimlerinin deneme işareti ve anı (yalnız okur; belgeye yazmaz; kafede ve stoğu kapalı
    // mağazada sorgu yok: tests/deneme-uyarisi-db.test.ts)
    "src/server/perakende/deneme-uyarisi.ts",
    // Stok özetini indirme (Listeyi indir): eylem ve başlıktaki düğme yalnız eylemin adıyla (magazaStokOzetiDosyasi) bulucunun
    // tablo kalıbına uyar; tabloyu ve belgenin veri katmanını okumazlar, listeyi yukarıdaki veri katmanının stokOzetiDosyasi'sı
    // okur (yalnız okur; kapı stok.onay, kafede, "Tümü"de ve stok özelliği kapalı şubede inmez: tests/magaza-stok-ozeti-db.test.ts)
    "src/server/actions/magaza-stok-ozeti.ts",
    "src/components/magaza/stok-ozeti-indir.tsx",
    // Yöneticinin şube kapsamının kütüğü: yalnız aynı eylemin adı ve sınıfı (tabloyu ve veri katmanını okumaz)
    "src/lib/yonetici-kapsami.ts",
    // Yabancı şubenin aylık muhasebe dosyası (KP-50, PN11): ayın tamamlanmış, deneme dışı stok çıkışları veri katmanından
    // (ayinStokCikislari; yalnız okur, belgeye yazmaz, adet var tutar yok). Yalnız tek, para birimi Türk lirası olmayan
    // perakende şubede çağrılır: Türk lirası şubesi ve "Tümü" veriye inmeden reddedilir, kafe şubesinde sorgu yok.
    // Türkiye'nin muhasebe paketi (src/server/muhasebe/paket.ts) okumaz: aşağıda kafenin okuyucuları arasında
    "src/server/muhasebe/yabanci-aylik.ts",
    // Kaçak raporu mağazada (PN13): ayın onaylı ya da uygulanmış sayımlarının kasa sonucu (beklenen, fark) ve ayın mal kabul ile
    // stok çıkışı adetleri (yalnız okur; yalnız yönetici; çağıran sayfa yalnız seçili perakende şubede iner, kafede, "Tümü"de ve
    // online kanalda raporun kafe yolu bugünkü gibi: tests/kacak-magaza-db.test.ts)
    "src/server/perakende/kacak.ts",
    // Belgenin kasada olmayan ürünleri: belgenin satırlarındaki ürünler ve kasanın son stok bildirimindeki kimlikler (yalnız okur;
    // miktar dönmez). Yalnız stok belgesinin veri katmanı kapıdan sonra çağırır (tests/kasada-yok-db.test.ts)
    "src/server/perakende/kasada-yok.ts",
    // Ürünün son bilinen yeri: uygulanmış sayımların okutmalarındaki raf notu ve bölüm (yalnız okur; belgeye yazmaz, miktar
    // okumaz). Ürün bul'un kartı ve kasanın menü kalemi, stoğu açık mağaza dışında okutmalara inmez (tests/raf-yeri-db.test.ts)
    "src/server/perakende/raf-yeri.ts",
    // Yerin yazılması: yalnız kendi tablosuna ekler; belgenin yalnız şubesine ve uygulandığına, transferin ürünlerine bakar
    "src/server/perakende/raf-kaydi.ts",
    // Uygulanmış belgenin raf notlarıyla toplu iş (yetkili): belgeyi ve satırlarının ürünlerini okur, yazdığı yalnız yukarıdakiyle
    "src/server/perakende/raf-notlari.ts",
    // Biten sayımı silme ve geri alma: yalnız asıl yönetici, yalnız silinme işaretini yazar; miktar okumaz ve döndürmez. Ekranı
    // yalnız eylemin adıyla kalıba uyar (tests/sayim-silme-db.test.ts)
    "src/server/perakende/sayim-silme.ts",
    "src/components/magaza/sayim-sil.tsx",
  ]);
  const dokunur = (f: string) => belgeyeDokunur(f.split("\\").join("/"), read(f));
  const bulunan = [...kaynaklar("src"), ...kaynaklar("scripts")].map((f) => f.split("\\").join("/")).filter(dokunur);
  assert.deepEqual(bulunan.filter((f) => !IZINLI.has(f)).sort(), [], "izinli olmayan dosya stok belgesini okuyor");
  assert.deepEqual([...IZINLI].filter((f) => !bulunan.includes(f)), [], "izinli liste eskidi");
  // Kafenin okuyucuları açıkça: menü, bağlantı, Ürünler, Satışlar, stok sayımı ekranı, Zayi, dışa aktarım, muhasebe paketi
  const KAFE_OKUYUCULARI = [
    "src/app/panel/urunler/page.tsx",
    "src/app/panel/satislar/page.tsx",
    "src/app/panel/sayim/page.tsx",
    "src/app/panel/sayim/actions.ts",
    "src/app/api/panel/pos/menu/route.ts",
    "src/app/api/panel/pos/stok/giris/route.ts",
    "src/app/api/panel/pos/stok/malzemeler/route.ts",
    "src/server/asilpos/stok-girisi.ts",
    "src/app/api/export/route.ts",
    "src/server/asilpos/menu.ts",
    "src/server/muhasebe/paket.ts",
    "src/components/panel/nav.ts",
    "src/app/panel/bugun/page.tsx",
    "src/app/panel/bugun/logic.ts",
    "src/app/panel/bugun/today-cafe.tsx",
  ];
  for (const f of KAFE_OKUYUCULARI) assert.equal(dokunur(f), false, f);
  for (const dir of ["src/server/mcp", "src/lib/mcp", "src/server/assistant-reads", "src/server/assistant-ops", "src/lib/assistant", "src/server/data", "src/server/menu", "src/server/prices", "src/server/waste", "src/lib/stok-defteri", "src/app/panel/sayim"]) {
    for (const f of kaynaklar(dir)) assert.equal(dokunur(f), false, f);
  }
  // Panelin kafeye özgü stok sayımı ve hammadde stoğu (sayım, stok girişi, stok defteri) okumaz
  for (const f of ["src/server/actions/stock.ts", "src/server/actions/stok-girisi.ts", "src/server/actions/stok-defteri.ts", "src/server/actions/ingredients.ts", "src/server/stok-girisi.ts", "src/server/stok-defteri-muhur.ts", "src/server/stok-defteri-muhurlu.ts", "src/app/api/export/workbook.ts"]) {
    assert.equal(dokunur(f), false, f);
  }
  // Zayi ekranı ve eylemleri (kafenin stok sayımıyla birlikte) değişmez
  for (const f of kaynaklar("src").filter((x) => /zayi|waste/i.test(x))) assert.equal(dokunur(f), false, f);
  // Saf kurallar istemciye de gider: sunucuya, veritabanına ve tabloya bağlı değil
  assert.doesNotMatch(read("src/lib/perakende/stok-belgesi.ts"), /server-only|@\/server\/|drizzle-orm/);
});

test("yedek: üç tablo ve iç depolar tam yedeğe girer (kural yok); dışa aktarım ve muhasebe paketi tablo adı saymaz", () => {
  for (const t of ["magaza_stok_belgeleri", "magaza_stok_okutmalari", "magaza_stok_belge_satirlari", "magaza_stok_cihazlari", "magaza_depolari", "magaza_depo_bolumleri", "magaza_stok_bolum_hareketleri", "magaza_stok_raf_kayitlari"]) assert.equal(TABLE_RULES[t], undefined, t);
  for (const f of ["src/app/api/export/route.ts", "src/server/muhasebe/paket.ts"]) assert.doesNotMatch(read(f), /magaza_stok|magazaStok|magaza_depo|magazaDepo/, f);
});

// ---------------------------------------------------------------- Göç ve kilit

test("göç 0130 yalnız ekleme: üç yeni tablo, kısıtlar ve dizinler; kafe tablolarına dokunmaz; şubede tek açık sayım", () => {
  const dosya = readdirSync("drizzle").find((f) => /^0130_magaza_stok_belgesi\.sql$/.test(f));
  assert.ok(dosya, "göç yok");
  const sql = read(join("drizzle", dosya));
  const ifadeler = sql
    .split("--> statement-breakpoint")
    .map((x) => x.trim())
    .filter(Boolean);
  for (const x of ifadeler) {
    assert.match(x, /^(CREATE TABLE "magaza_stok_\w+"|ALTER TABLE "magaza_stok_\w+" ADD CONSTRAINT|CREATE (UNIQUE )?INDEX "magaza_stok_\w+" ON "magaza_stok_\w+")/, x.slice(0, 80));
    assert.doesNotMatch(x.replace(/ON (DELETE|UPDATE) (restrict|set null|no action|cascade)/g, ""), /\b(DROP|RENAME|UPDATE|DELETE|ALTER COLUMN)\b/, x.slice(0, 80));
  }
  const hedefler = [...new Set([...sql.matchAll(/REFERENCES "public"\."(\w+)"/g)].map((m) => m[1]))].sort();
  assert.deepEqual(hedefler, ["branches", "magaza_stok_belgeleri", "perakende_urunler", "users"]);
  // Şube ve ürün silinmez (restrict); kişi silinirse iz kalır (set null)
  assert.match(sql, /FOREIGN KEY \("branch_id"\) REFERENCES "public"\."branches"\("id"\) ON DELETE restrict/);
  assert.match(sql, /"magaza_stok_okutmalari_urun_id_perakende_urunler_id_fk" FOREIGN KEY \("urun_id"\) REFERENCES "public"\."perakende_urunler"\("id"\) ON DELETE restrict/);
  assert.match(sql, /"magaza_stok_belge_satirlari_urun_id_perakende_urunler_id_fk" FOREIGN KEY \("urun_id"\) REFERENCES "public"\."perakende_urunler"\("id"\) ON DELETE restrict/);
  assert.match(sql, /CREATE UNIQUE INDEX "magaza_stok_belgeleri_acik_sayim_uq" ON "magaza_stok_belgeleri" USING btree \("branch_id"\) WHERE tur = 'sayim' and durum in \('sayiliyor', 'kasada', 'incelemede', 'onaylandi'\);/);
  // Sonradan yerin dizini oldu: Mağaza ve her depo aynı anda ayrı sayılır
  assert.match(
    read(join("drizzle", "0172_yerin_acik_sayimi.sql")),
    /^DROP INDEX "magaza_stok_belgeleri_acik_sayim_uq";--> statement-breakpoint\nCREATE UNIQUE INDEX "magaza_stok_belgeleri_acik_sayim_uq" ON "magaza_stok_belgeleri" USING btree \("branch_id",coalesce\(depo_id, 0\)\) WHERE tur = 'sayim' and durum in \('sayiliyor', 'kasada', 'incelemede', 'onaylandi'\);$/,
  );
  // Olayın kimliği birincil anahtar (iki kez gelen olay bir kez yazılır)
  assert.match(sql, /"id" uuid PRIMARY KEY NOT NULL/);
});

test("şube profili kilidi stok belgesini kataloğun kilidinden sonra sorar; işlemin içinde yeniden; silme engeli sayar", () => {
  const src = read("src/server/actions/branches.ts");
  const katalog = src.indexOf("if (katalogKilidi && (await katalogSatiriVar(mevcut.id, db))) throw new UserError(KATALOG_KILIDI);");
  const stok = src.indexOf("if (katalogKilidi && (await stokBelgesiVar(mevcut.id, db))) throw new UserError(STOK_BELGESI_KILIDI);");
  assert.ok(katalog > 0 && stok > katalog, "stok belgesi kilidi kataloğun kilidinden sonra");
  assert.match(src, /if \(await stokBelgesiVar\(d\.id, tx\)\) throw new UserError\(STOK_BELGESI_KILIDI\);/);
  assert.match(turkceKaynak("src/server/actions/branches.ts"), /const STOK_BELGESI_KILIDI = "Şubede mağaza stok belgesi var: ülke, para birimi ve iş türü değişmez";/);
  const sayim = read("src/server/branches.ts");
  assert.ok(sayim.slice(sayim.indexOf("export async function branchUsageCount")).includes("s.magazaStokBelgeleri,"));
  // Mağazanın iç depoları: deposu olan şube silinmez
  assert.ok(sayim.slice(sayim.indexOf("export async function branchUsageCount")).includes("s.magazaDepolari,"));
  assert.ok(sayim.slice(sayim.indexOf("export async function branchUsageCount")).includes("s.magazaDepoBolumleri,"));
});

test("tasarım notu asistanın bilgi tabanında yok (geliştirici belgesi)", () => {
  assert.ok((EXCLUDED_DOCS as readonly string[]).includes("MAGAZA-STOK.md"));
  assert.deepEqual(KNOWLEDGE.filter((x) => x.doc === "MAGAZA-STOK.md").map((x) => x.title), []);
  assert.match(read("docs/MAGAZA-STOK.md"), /KP-46a/);
  // Ekransız iş bilgi tabanını değiştirmez: ROLLER.md'nin iki yetenek satırı yorumda (kafenin "barkod", "sayım" sorusunun
  // yanıtı aynı kalır; ekran gelince KP-48 ve KP-49 açar)
  assert.deepEqual(KNOWLEDGE.filter((x) => /stok\.say|stok\.onay|Mağaza stok belgesi|mağaza stok/i.test(x.text)).map((x) => `${x.doc} › ${x.title}`), []);
  const roller = read("docs/ROLLER.md");
  const yorum = roller.slice(roller.indexOf("<!-- Mağaza stok belgesinin yetenekleri"), roller.indexOf("-->", roller.indexOf("<!-- Mağaza stok belgesinin yetenekleri")));
  assert.match(yorum, /\| `stok\.say` \|/);
  assert.match(yorum, /\| `stok\.onay` \|/);
});
