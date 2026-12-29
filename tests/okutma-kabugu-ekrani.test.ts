// Bağlantı yokken açılan okutma sayfasının ekranı, kanca sahnesinde (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok,
// sunucunun yanıtları benzetim. docs/MAGAZA-STOK.md › Bağlantı yokken açılış. Gerçek tarayıcı: scripts/magaza-okutma-kabugu-e2e.ts.
// Çalıştırma: npx tsx --test tests/okutma-kabugu-ekrani.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createContext, type ComponentProps, type Context } from "react";

import { kabukKaydiOf, kayittanEkran, type KabukKaydi } from "../src/lib/perakende/okutma-kabugu";

import { sahne, sahteOrtam, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Props = ComponentProps<(typeof import("../src/components/magaza/sayim-ekrani"))["SayimEkrani"]>;
let SayimEkrani: (typeof import("../src/components/magaza/sayim-ekrani"))["SayimEkrani"];
let kabukBildirimi: (typeof import("../src/components/magaza/kabuk-ekrani"))["kabukBildirimi"];

const depo = new Map<string, unknown>();
let okuyucu: { onOkut: (x: { kod: string }) => unknown };
let kayit: KabukKaydi | null = null;
/** Sunucu: gönderim yanıt veriyor mu, belge okunuyor mu */
let gonderimAcik = false;
let belgeAcik = false;
let dosyadan = false;
let belgeIstegi = 0;

const BELGE = { id: 12, durum: "taslak" as const, kapsam: "tam" as const, kategoriler: [], acilis: false, okutmayaAcik: true };
const yanit = (g: unknown) => ({ ok: true, status: 200, headers: new Headers(), json: async () => g });

before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  for (const f of ["bolum-sayimi", "magaza-depo-bolumu", "stok-belgesi"]) sahte(src(`server/actions/${f}.ts`), {});
  sahte(src("components/barkod/okutma-kutusu.tsx"), { OkutmaKutusu: () => null, OkunamayanKod: createContext(null) });
  sahte(src("components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: (o: typeof okuyucu) => void (okuyucu = o) });
  sahte(src("components/magaza/use-okutma-kabugu.ts"), { useOkutmaKabugu: (k: KabukKaydi) => void (kayit = k) });
  sahte(src("components/magaza/sayim-depo.ts"), {
    cihazKimligi: () => "tel-0123456789abcdef0001",
    depoAc: async () => ({ oku: async (k: string) => depo.get(k), yaz: async (k: string, v: unknown) => void depo.set(k, v), degistir: async (k: string, fn: (v: unknown) => unknown) => (depo.set(k, fn(depo.get(k))), depo.get(k)) }),
  });
  const kapali = { ok: false, status: 503, headers: new Headers(), json: async () => ({}) };
  sahte(src("components/magaza/sayim-gonder.ts"), {
    sayimIstegi: async (_adres: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        if (!gonderimAcik) throw new TypeError("Failed to fetch");
        const { olaylar } = JSON.parse(init.body!) as { olaylar: { id: string }[] };
        return yanit({ belge: { durum: "taslak", okutmayaAcik: true }, ozet: { urun: 40, adet: 340 }, urunler: [{ urunId: 1, sayilan: 90 }], bilinmeyenler: [], sonuclar: olaylar.map((o) => ({ id: o.id, durum: "yazildi", urunId: 1 })) });
      }
      if (!_adres.includes("belge=")) return kapali;
      belgeIstegi++;
      if (!belgeAcik) throw new TypeError("Failed to fetch");
      return yanit({ belge: { ...BELGE, surum: 1 }, ozet: { urun: 40, adet: 340 }, urunler: [{ urunId: 1, sayilan: 90 }], bilinmeyenler: [], kapsamUrun: null, son: [], dosyadan });
    },
  });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
  ({ SayimEkrani } = await import("../src/components/magaza/sayim-ekrani"));
  ({ kabukBildirimi } = await import("../src/components/magaza/kabuk-ekrani"));
});
beforeEach(() => {
  [gonderimAcik, belgeAcik, dosyadan, belgeIstegi, kayit] = [false, false, false, 0, null];
  depo.clear();
  depo.set("sozluk:nairobi", { etag: "x", urunler: [{ id: 1, ad: "Tray", barkod: "4006381333931" }], kodlar: [], kapaliKodlar: [] });
});

/** Düşen testin ekranı da kapanır (açık zamanlayıcı koşuyu bitirmez) */
let acik: (() => void)[] = [];
afterEach(() => {
  for (const k of acik) k();
  acik = [];
});

const otur = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 1));
};
const ac = async (props: Partial<Props>) => {
  const ortam = sahteOrtam({ navigator: { onLine: true, userAgent: "Deneme" } });
  const s = sahne<Props>(
    SayimEkrani,
    { sube: "nairobi", kisiId: 1, belge: BELGE, dil: "en", okuyucu: true, tur: "mal_kabul", ...props },
    { baglam: new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { refresh: () => {} }]]) },
  );
  let kapandi = false;
  const kapat = () => {
    if (kapandi) return;
    kapandi = true;
    s.kaldir();
    ortam.kaldir();
  };
  acik.push(kapat);
  await otur();
  return { s, kapat };
};
const kabukProps = (ek: { dosyaVar?: boolean } = {}) => kayittanEkran(kabukKaydiOf({ kisi: 1, sube: "nairobi", dil: "en", tur: "mal_kabul", okuyucu: true, belge: BELGE, ...ek }));
const uyari = (s: Sahne<Props>) => s.bul((e) => "data-mal-kabul-dosya-uyarisi" in e.props).length;
const kameraDurumu = (s: Sahne<Props>) => (s.tek((e) => "kameraGorunumu" in e.props).props.kameraGorunumu as { durumSatiri: string }).durumSatiri;

test("dosyadan satır eklenmiş mal kabul bağlantı yokken de 'yeniden okutmayın' der: yoksa çeki listesinin adedi iki kez yazılır", async () => {
  dosyadan = true;
  belgeAcik = true;
  const tam = await ac({});
  assert.equal(uyari(tam.s), 1);
  assert.equal(kayit!.dosyaVar, true, "telefondaki bilgiye geçti");
  tam.kapat();

  belgeAcik = false;
  const kabuk = await ac(kabukProps({ dosyaVar: true }));
  assert.equal(uyari(kabuk.s), 1);
  assert.equal(kayit!.dosyaVar, true, "kabuk bilgiyi silmez");
  kabuk.kapat();
  const dosyasiz = await ac(kabukProps());
  assert.equal(uyari(dosyasiz.s), 0);
  dosyasiz.kapat();
});

test("tam sayfa uyarıyı belge okunmadan bilir: sayfa açılır açılmaz bağlantı kesilirse telefondaki bilgi eksik kalmasın", async () => {
  const { s, kapat } = await ac({ dosyaVar: true });
  assert.equal(uyari(s), 1);
  assert.equal(kayit!.dosyaVar, true);
  kapat();
});

test("bağlantı yokken 'Bu telefonda n' yalnız bu telefonundur: gönderim geçince belge hemen okunur, okunamazsa belgenin toplamı o adla yazılmaz", async () => {
  const { s, kapat } = await ac(kabukProps());
  okuyucu.onOkut({ kod: "4006381333931" });
  await otur();
  assert.equal(kameraDurumu(s), "1 on this phone");
  gonderimAcik = true;
  belgeIstegi = 0;
  okuyucu.onOkut({ kod: "4006381333931" });
  window.dispatchEvent(new Event("online"));
  await otur();
  await otur();
  assert.ok(belgeIstegi > 0, "15 saniyelik deneme beklenmez");
  assert.doesNotMatch(kameraDurumu(s), /on this phone/);
  assert.match(kameraDurumu(s), /340/);
  assert.ok(!s.bul((e) => typeof e.props.children === "string" || Array.isArray(e.props.children)).some((e) => /90 on this phone/.test(yazi(e))), "ürünün belgedeki toplamı da");
  belgeAcik = true;
  window.dispatchEvent(new Event("online"));
  await otur();
  assert.ok(s.bul((e) => "data-ilerleme-adet" in e.props).length === 1, "belge okununca toplamlar gelir");
  kapat();
});

test("açık kabuğa bildirim de düşer: öndeyse kendisi gösterir (işçi sistem bildirimini çıkarmaz), dokunulan bildirim ilgili ekrana götürür", () => {
  const gidilen: string[] = [];
  const gosterilen: { baslik: string; metin?: string; url?: string }[] = [];
  const isle = (veri: unknown, gorunur = true) => kabukBildirimi(veri, { gorunur, git: (u) => gidilen.push(u), goster: (b) => gosterilen.push(b) });
  isle({ type: "laf:push", kind: "onay", title: "1 onay bekliyor", body: "Nairobi", url: "/panel/onaylar" });
  assert.deepEqual(gosterilen, [{ baslik: "1 onay bekliyor", metin: "Nairobi", url: "/panel/onaylar" }]);
  isle({ type: "laf:push", kind: "onay", title: "x", url: "/panel" }, false);
  assert.equal(gosterilen.length, 1, "arkadayken sistem bildirimi çıkar");
  isle({ type: "laf:git", url: "/panel/onaylar?sube=x" });
  assert.deepEqual(gidilen, ["/panel/onaylar?sube=x"]);
  for (const veri of [null, "x", {}, { type: "laf:git" }, { type: "laf:git", url: "https://baska.test/panel" }, { type: "laf:git", url: "//baska.test" }, { type: "laf:push", title: 5 }]) isle(veri);
  assert.equal(gidilen.length + gosterilen.length, 2);
});
