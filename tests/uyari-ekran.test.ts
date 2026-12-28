// Uyarının ekrandaki hâli (docs/UYARILAR.md): atılan eylemin bildirimi, kodlu bildirimin eşlikçisi (kapatılana kadar durur,
// Kopyala, yinelenen uyarı), Kopyala düğmesi, tarayıcı hatasının ekrandaki ve kayıttaki numarası.
// Çalıştırma: npx tsx --test tests/uyari-ekran.test.ts

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement as h, isValidElement, type Context, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toast, useSonner, type ToastT } from "sonner";

import { AuthError } from "../src/app/giris/auth-ui";
import { ErrorView } from "../src/components/panel/error-view";
import { actionErrorText, adim, catchingFormAction, toastUnreachable, tryAction } from "../src/components/ui/action-error";
import { EN_AZ_OKUMA_MS, UyariEslikcisi } from "../src/components/ui/uyari-eslikcisi";
import { Field } from "../src/components/ui/form";
import { KodluMetin } from "../src/components/ui/kodlu-metin";
import { KopyaKutusu, KopyalaDugmesi, KOPYALANDI_MS } from "../src/components/ui/uyari-kopyala";
import { buUyarininMetni, uyariBaglami } from "../src/lib/uyari/baglam";
import { denemeHatasi, denemeOldu, dosyaCumlesi, sonucuKesin, yeniDeneme } from "../src/lib/uyari/cumle";
import { uyariMetin } from "../src/lib/uyari/uyari-metin";

import { zamanla } from "./helpers/canli-sahnesi";
import { htmlText } from "./helpers/html-metin";
import { sahne, sahteOrtam, type SahteOrtam } from "./helpers/kanca-sahnesi";

const P101 = "Kaydedilmedi: panel veritabanına ulaşamıyor (aylık kullanım hakkı doldu). Önceki kayıtlarınız duruyor. (P-101)";
const P900 = (no: string) => `İşlem tamamlanamadı: panelin içinde bir sorun oldu. Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın. (P-900, kayıt ${no})`;

// sonner bildirimi bir sonraki karede kapatır
Object.assign(globalThis, { requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout });

let ortam: SahteOrtam | null = null;
let acilanlar: { kaldir(): void }[] = [];
const eskiLog = console.error;
beforeEach(() => {
  console.error = () => {};
});
afterEach(async () => {
  toast.dismiss();
  await bekle();
  acilanlar.forEach((s) => s.kaldir());
  acilanlar = [];
  ortam?.kaldir();
  ortam = null;
  console.error = eskiLog;
});
/** Bildirimin ve eşlikçinin zincirleme çizimleri bitsin: süre değil adım sayılır (yoğun makinede adımlar uzar) */
const bekle = async (adim = 15) => {
  for (let i = 0; i < adim; i++) await new Promise((r) => setTimeout(r, 1));
};

function sayfa(lang: "tr" | "en", { cevrimici = true, yol = "/panel/kasa", pano }: { cevrimici?: boolean; yol?: string; pano?: (s: string) => Promise<void> } = {}) {
  const navigator = { onLine: cevrimici, userAgent: "", maxTouchPoints: 0, ...(pano ? { clipboard: { writeText: pano } } : {}) };
  ortam = sahteOrtam({ window: { location: { pathname: yol, reload: () => {} }, setTimeout, clearTimeout }, document: { documentElement: { lang }, body: null }, navigator });
  return navigator;
}

/** Kodlu cümlenin kendisi: eşlikçi onu kodu bölünmeyen satırla çizer (kodlu-metin.tsx) */
const yazisi = <T,>(x: T) => (isValidElement(x) && x.type === KodluMetin ? (x.props as { metin: string }).metin : x);

/** Açık bildirimler (yeni önce) ve eşlikçi: sonner'ın kendi deposuyla. `gez`: açık sayfanın adresi değişir */
function bildirimler() {
  const adres = new Map<Context<unknown>, unknown>([[PathnameContext as Context<unknown>, ortam?.window.location && (ortam.window.location as { pathname: string }).pathname]]);
  const kutu = {
    liste: [] as ToastT[],
    guncelleme: 0,
    gez(yol: string) {
      (ortam!.window.location as { pathname: string }).pathname = yol;
      adres.set(PathnameContext as Context<unknown>, yol);
      eslikci.ciz();
    },
  };
  const al = (liste: ToastT[]) => {
    kutu.liste = liste.map((t) => ({ ...t, title: yazisi(t.title), description: yazisi(t.description) }));
    kutu.guncelleme += 1;
  };
  const Izle = () => {
    al(useSonner().toasts);
    return null;
  };
  const eslikci = sahne(UyariEslikcisi, {}, { baglam: adres });
  acilanlar.push(sahne(Izle, {}), eslikci);
  return kutu;
}
const dugmesi = (x: ToastT["action"]) => (isValidElement(x) && x.type === KopyalaDugmesi ? (x.props as Parameters<typeof KopyalaDugmesi>[0]) : null);

// ---------------------------------------------------------------- Atılan eylem

test("atılan eylem: 'Kaydedilmedi' yalnız istek gitmeden önce de çevrimdışıysa ya da sekme eskiyse", async () => {
  const nav = sayfa("tr", { cevrimici: false });
  const k = bildirimler();
  const son = async () => (await bekle(), k.liste[0]?.title);

  await tryAction(() => Promise.reject(new TypeError("Failed to fetch")));
  assert.equal(await son(), "Kaydedilmedi: bu cihazda internet yok. Bağlanınca yeniden deneyin. (P-201)");
  // Yeni kayıt açan eylemde de: istek hiç gitmedi, "kaydedilmiş olabilir" denmez
  await tryAction(() => Promise.reject(new TypeError("Failed to fetch")), { maybeSaved: true, id: "a" });
  assert.match(String(await son()), /^Kaydedilmedi: .*\(P-201\)$/);
  toast.dismiss();
  await bekle();

  // İnternet istek sürerken gitti: istek ulaşmış olabilir
  nav.onLine = true;
  await tryAction(async () => {
    nav.onLine = false;
    throw new TypeError("Load failed");
  });
  assert.equal(await son(), "Panelden yanıt gelmedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, sonra yeniden deneyin. (P-202)");
  // Çağıran öncesini bilmiyorsa da kesin konuşulmaz
  toastUnreachable(new TypeError("Failed to fetch"));
  assert.match(String(await son()), /\(P-202\)$/);

  nav.onLine = true;
  await tryAction(() => Promise.reject(Object.assign(new Error("x"), { name: "UnrecognizedActionError" })));
  assert.match(String(await son()), /^Kaydedilmedi: panel güncellendi.*\(P-204\)$/);
  assert.equal((k.liste[0].action as { label?: string }).label, "Yenile");
  assert.equal(dugmesi(k.liste[0].cancel)?.kod, "P-204", "Yenile yerinde, Kopyala yanında");

  // Yeni kayıt açan eylem: sonucu belirsizdir, metni aynı; kodu, Kopyala'sı ve "Yenile"si var, süresi dolunca kaybolmaz
  await tryAction(() => Promise.reject(new TypeError("Failed to fetch")), { maybeSaved: true });
  assert.equal(await son(), "Bağlantı koptu; kayıt yapılmış olabilir. Sayfayı yenileyip kontrol edin, sonra yeniden deneyin. (P-202)");
  assert.deepEqual([k.liste[0].type, k.liste[0].duration, (k.liste[0].action as { label?: string }).label, dugmesi(k.liste[0].cancel)?.kod], ["warning", Infinity, "Yenile", "P-202"]);

  // Sunucuda oluşan hata: numarası bildirimde
  await tryAction(() => Promise.reject(Object.assign(new Error("gizli ileti"), { digest: "2801426190" })));
  assert.equal(await son(), P900("2801426190"));
  await tryAction(() => Promise.reject(Object.assign(new Error("gizli ileti"), { digest: "kota-77" })));
  assert.match(String(await son()), /aylık kullanım hakkı doldu\).*\(P-101\)$/);
  assert.doesNotMatch(JSON.stringify(k.liste.map((t) => t.title)), /gizli/);
});

test("formun kendi satırı: kod metnin içinde, altında Kopyala; sıradan iletide yalnız metin", async () => {
  sayfa("en");
  assert.equal(actionErrorText(new TypeError("Failed to fetch")), "No answer from the panel. Check your internet and try again. (P-202)");
  const form = catchingFormAction(async (d: { error?: string }, _p: FormData): Promise<{ error?: string }> => Promise.reject(d && _p && new TypeError("Failed to fetch")));
  const { error } = await form({}, new FormData());
  const html = renderToStaticMarkup(h(AuthError, null, error));
  assert.ok(html.includes("(P-202)") && html.includes("data-kopyala"), html);
  assert.doesNotMatch(renderToStaticMarkup(h(AuthError, null, "Parola yanlış.")), /data-kopyala/);
});

// ---------------------------------------------------------------- Kodlu bildirimin eşlikçisi

test("kodlu bildirim kapatılana kadar durur ve Kopyala alır; kodsuz bildirim olduğu gibi", async () => {
  sayfa("tr");
  const k = bildirimler();
  toast.error("Tutar girin");
  toast.error(P101, { duration: 8000 });
  await bekle();
  const [kodlu, kodsuz] = k.liste;
  assert.equal(kodlu.title, P101);
  assert.equal(kodlu.type, "error");
  assert.equal(kodlu.duration, Infinity);
  assert.deepEqual([dugmesi(kodlu.action)?.kod, dugmesi(kodlu.action)?.kayit, dugmesi(kodlu.action)?.gorunum], ["P-101", null, "bildirim"]);
  assert.deepEqual([kodsuz.title, kodsuz.duration, kodsuz.action], ["Tutar girin", undefined, undefined]);
  // Eşlikçi kendi güncellemesine yeniden takılmaz
  const once = k.guncelleme;
  await bekle(40);
  assert.equal(k.guncelleme, once);
});

test("eylemi olan bildirimde ikisi de durur; kod açıklamadaysa orası; türü değişmez", async () => {
  sayfa("tr");
  const k = bildirimler();
  const yenile = { label: "Yenile", onClick: () => {} };
  toast.warning(P900("483920"), { action: yenile });
  toast.error("Fiş kaydedilemedi", { description: P900("114207") });
  await bekle();
  const [acikla, uyari] = k.liste;
  assert.equal(uyari.type, "warning");
  assert.equal(uyari.action, yenile);
  assert.equal(dugmesi(uyari.cancel)?.kayit, "483920");
  assert.deepEqual([acikla.title, acikla.description, acikla.duration, dugmesi(acikla.action)?.kayit], ["Fiş kaydedilemedi", P900("114207"), Infinity, "114207"]);
});

test("aynı uyarı yinelenirse yalnız sonuncusu kalır (numarası yeni); başka uyarı durur", async () => {
  sayfa("tr");
  const k = bildirimler();
  toast.error(P900("111111"));
  await bekle();
  toast.error(P101);
  await bekle();
  toast.error(P900("222222"));
  await bekle();
  assert.deepEqual(k.liste.map((t) => t.title), [P900("222222"), P101]);
});

test("aynı kimlik sonradan 'Kaydedildi' derse bildirim sıradan süresine döner, Kopyala ona kalmaz", async () => {
  sayfa("tr");
  const k = bildirimler();
  toast.error(P101, { id: "fiş" });
  await bekle();
  assert.equal(k.liste[0].duration, Infinity);
  toast.success("Kaydedildi", { id: "fiş" });
  await bekle();
  assert.equal(k.liste.length, 1);
  assert.deepEqual([k.liste[0].title, k.liste[0].type, k.liste[0].duration, k.liste[0].action], ["Kaydedildi", "success", undefined, undefined]);
  // Yeniden düşerse yeniden kodlu
  toast.error(P101, { id: "fiş" });
  await bekle();
  assert.equal(k.liste[0].duration, Infinity);
  assert.equal(dugmesi(k.liste[0].action)?.kod, "P-101");
});

test("İngilizce sayfada Türkçe gelen kodlu cümle çevrilir, numarası değişmez", async () => {
  sayfa("en");
  const k = bildirimler();
  toast.error(P900("483920"));
  await bekle();
  assert.equal(k.liste.length, 1);
  assert.equal(k.liste[0].title, "Couldn’t finish: something failed inside the panel. Reload and check whether it was saved. (P-900, record 483920)");
});

// ---------------------------------------------------------------- Kartın ömrü: durum biter, iş sonradan olur, sayfa ya da kişi değişir

const P202 = "Panelden yanıt gelmedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, sonra yeniden deneyin. (P-202)";
const P201 = "Kaydedilmedi: bu cihazda internet yok. Bağlanınca yeniden deneyin. (P-201)";
/** Kişi ekrana dokundu ya da yazdı; `bildirimde`: dokunduğu yer bildirimin kendisi */
const dokun = (tur = "pointerdown", bildirimde = false) => {
  const e = new Event(tur);
  Object.defineProperty(e, "target", { value: { closest: (s: string) => (bildirimde && s === "[data-toast-host]" ? {} : null) } });
  (tur === "popstate" ? ortam!.window : ortam!.document).dispatchEvent(e);
};

test("internet gelince 'internet yok' uyarısı kapanır, yanıtı kayıp işin uyarısı durur; yeni çıkan önce okunur", async () => {
  const nav = sayfa("tr", { cevrimici: false });
  const kurulan: { ms: number; fn: () => void }[] = [];
  Object.assign(ortam!.window, { setTimeout: (fn: () => void, ms: number) => kurulan.push({ fn, ms }), clearTimeout: () => {} });
  const k = bildirimler();
  toast.error(P202);
  toast.error(P201);
  await bekle();
  assert.deepEqual([k.liste.length, kurulan.length], [2, 0]);

  nav.onLine = true;
  ortam!.window.dispatchEvent(new Event("online"));
  await bekle();
  assert.equal(k.liste.length, 2, "az önce çıktı: okunacak kadar durur");
  const kapat = kurulan.at(-1)!;
  assert.ok(kapat.ms > 0 && kapat.ms <= EN_AZ_OKUMA_MS, String(kapat.ms));
  // Beklerken bağlantı yeniden giderse durum sürüyordur
  nav.onLine = false;
  kapat.fn();
  await bekle();
  assert.equal(k.liste.length, 2);
  nav.onLine = true;
  ortam!.window.dispatchEvent(new Event("online"));
  kurulan.at(-1)!.fn();
  await bekle();
  assert.deepEqual(k.liste.map((t) => t.title), [P202]);
});

/** Pencerenin uzun saatleri elle işletilir: `okundu()` en az okuma süresi dolmuş gibi kurulanları çalıştırır */
function okumaSaati() {
  const kurulan: { ms: number; fn: () => void }[] = [];
  Object.assign(ortam!.window, { setTimeout: (fn: () => void, ms: number) => kurulan.push({ fn, ms }), clearTimeout: () => {} });
  return {
    kurulan,
    async okundu() {
      kurulan.splice(0).forEach((z) => z.fn());
      await bekle();
    },
  };
}
const KOPTU = "Bağlantı koptu; kayıt yapılmış olabilir. Sayfayı yenileyip kontrol edin, sonra yeniden deneyin. (P-202)";
const kopan = () => Promise.reject(new TypeError("Failed to fetch"));
const basliklar = (k: ReturnType<typeof bildirimler>) => k.liste.map((t) => t.title);

test("'Kaydedilmedi' uyarısı kişi yeniden deneyip 'Kaydedildi' çıkınca kapanır; önce en az okuma süresi kadar durur", async () => {
  sayfa("tr");
  const saat = okumaSaati();
  const k = bildirimler();
  toast.error(P101);
  await bekle();
  dokun();
  toast.success("Kaydedildi");
  await bekle();
  assert.deepEqual(basliklar(k), ["Kaydedildi", P101], "az önce çıktı: okunacak kadar durur");
  assert.ok(saat.kurulan.length === 1 && saat.kurulan[0].ms > 0 && saat.kurulan[0].ms <= EN_AZ_OKUMA_MS, JSON.stringify(saat.kurulan));
  await saat.okundu();
  assert.deepEqual(basliklar(k), ["Kaydedildi"]);
  // Aynı kimlikli 'Kaydedildi' yeniden çıkarsa o da yeni başarıdır; süren iş ("Kaydediliyor…") başarıya dönünce de
  toast.success("Kaydedildi", { id: "kayit" });
  toast.error(P101);
  await bekle();
  dokun("keydown");
  toast.success("Kaydedildi", { id: "kayit" });
  await bekle();
  await saat.okundu();
  assert.ok(!basliklar(k).includes(P101));
  // Süre dolmadan aynı kart başka bir uyarıya döndüyse o yeni uyarı kendi süresini bekler
  toast.error(P101, { id: "fiş" });
  await bekle();
  dokun();
  toast.success("Kaydedildi");
  await bekle();
  toast.error(P900("483920"), { id: "fiş" });
  await bekle();
  await saat.okundu();
  assert.ok(basliklar(k).includes(P900("483920")));
});

test("sonucu belirsiz uyarı ilgisiz işin başarısıyla da sayfa değişince de kapanmaz; kişi kapatır ya da aynı iş olur", async () => {
  // Kişi sonraki kaydı yazıyor (tek tuş), arada başka iş başarılı oluyor
  sayfa("tr", { yol: "/panel/zayi" });
  const saat = okumaSaati();
  const k = bildirimler();
  dokun();
  await tryAction(kopan, { maybeSaved: true });
  await bekle();
  dokun("keydown");
  toast.success("Başka kayıt eklendi");
  await bekle();
  await saat.okundu();
  assert.deepEqual(basliklar(k), ["Başka kayıt eklendi", KOPTU]);

  // Satır satır iş: 1. satır düştü, kişi 3. satıra dokundu, 2. satırın başarısı geldi
  await tryAction(kopan);
  await bekle();
  dokun();
  toast.success("2. satır onaylandı");
  await bekle();
  // Kişi ekrana dokunup başka sayfaya geçti, sonra geri geldi
  dokun();
  k.gez("/panel/bugun");
  await bekle();
  dokun("popstate");
  k.gez("/panel/zayi");
  await bekle();
  await saat.okundu();
  assert.deepEqual(basliklar(k), ["2. satır onaylandı", P202, "Başka kayıt eklendi", KOPTU]);
  // Kapat ✕ kartı bildirimin kimliğiyle kapatır
  toast.dismiss(k.liste.find((t) => t.title === P202)!.id);
  await bekle();
  assert.ok(!basliklar(k).includes(P202) && basliklar(k).includes(KOPTU));
});

test("sonucu belirsiz uyarı aynı işin (aynı kimlik) başarısıyla kapanır, başka kaydınkiyle kapanmaz", async () => {
  sayfa("tr");
  const k = bildirimler();
  const P107 = "Veritabanı yanıt vermedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, yoksa yeniden deneyin. (P-107)";
  await tryAction(kopan, { id: "fiyat-1", maybeSaved: true });
  toast.error(P107, { id: "fiyat-2" });
  await bekle();
  dokun();
  toast.success("Fiyat kaydedildi", { id: "fiyat-2" });
  await bekle();
  assert.deepEqual([...basliklar(k)].sort(), [KOPTU, "Fiyat kaydedildi"].sort());
});

test("iki kaydın belirsiz uyarısı tek karta inmez: birinin başarısı ötekininkini kaldırmaz; kimliksiz yineleme tek kart", async () => {
  sayfa("tr");
  const k = bildirimler();
  const idler = () => k.liste.map((t) => t.id);
  for (const id of ["madde-1", "madde-2"]) {
    await tryAction(kopan, { id });
    await bekle();
  }
  assert.deepEqual(idler(), ["madde-2", "madde-1"]);
  // Kimliksiz aynı uyarı iki kez çıktı: yalnız sonuncusu; kimlikli kartlar onun yinelenmesi sayılmaz
  await tryAction(kopan);
  await bekle();
  await tryAction(kopan);
  await bekle();
  assert.equal(k.liste.length, 3);
  assert.deepEqual(idler().slice(1), ["madde-2", "madde-1"]);
  dokun();
  toast.success("Kaydedildi", { id: "madde-2" });
  await bekle();
  assert.deepEqual(k.liste.find((t) => t.id === "madde-1")?.title, P202);
  // Kesin uyarı kayda bağlı değildir ("internet yok"): on satırda on kart olmaz
  toast.dismiss();
  await bekle();
  for (const id of ["madde-1", "madde-2"]) {
    toast.error(P201, { id });
    await bekle();
  }
  assert.deepEqual(idler(), ["madde-2"]);
});

test("aynı kaydın sonucu belirsizken hiç gitmeyen ya da kesin düşen deneme uyarıyı değiştirmez ve kapatmaz; tersi değiştirir", async () => {
  const nav = sayfa("tr");
  const saat = okumaSaati();
  const k = bildirimler();
  const kart = () => k.liste.map((t) => [t.title, t.type, t.duration, dugmesi(t.action)?.kod, dugmesi(t.cancel)?.kod, (t.action as { label?: string } | undefined)?.label]);
  await tryAction(kopan, { id: "madde-1" });
  await bekle();
  const ilk = kart();
  assert.deepEqual(ilk, [[P202, "error", Infinity, "P-202", undefined, undefined]]);
  // Hiç gitmedi, sekme eski, sunucu kesin düştüğünü söyledi: ilk isteğin sonucu hâlâ belirsiz
  nav.onLine = false;
  await tryAction(kopan, { id: "madde-1" });
  await bekle();
  assert.deepEqual(kart(), ilk);
  nav.onLine = true;
  await tryAction(() => Promise.reject(Object.assign(new Error("x"), { name: "UnrecognizedActionError" })), { id: "madde-1" });
  await bekle();
  assert.deepEqual(kart(), ilk);
  toast.error(P101, { id: "madde-1" });
  await bekle();
  assert.deepEqual(kart(), ilk);
  ortam!.window.dispatchEvent(new Event("online"));
  dokun();
  toast.success("Başka kayıt eklendi", { id: "baska" });
  await bekle();
  k.gez("/panel/bugun");
  await bekle();
  await saat.okundu();
  assert.ok(basliklar(k).includes(P202));
  // Yeni kayıt açan işin uyarısı "Yenile"siyle ve türüyle kalır
  await tryAction(kopan, { id: "fis", maybeSaved: true });
  await bekle();
  nav.onLine = false;
  await tryAction(kopan, { id: "fis", maybeSaved: true });
  await bekle();
  const fis = k.liste.find((t) => t.id === "fis")!;
  assert.deepEqual([fis.title, fis.type, fis.duration, (fis.action as { label?: string }).label, dugmesi(fis.cancel)?.kod], [KOPTU, "warning", Infinity, "Yenile", "P-202"]);
  // Aynı kaydın başarısı kaldırır; sunucunun kodsuz yanıtı o kaydın bugünkü durumudur, yazar
  toast.success("Kaydedildi", { id: "madde-1" });
  toast.error("Bu fiş zaten kapatılmış", { id: "fis" });
  await bekle();
  assert.ok(!basliklar(k).some((x) => /\(P-202\)$/.test(String(x))));
  // Tersi: önceki kesin uyarı sonraki belirsiz sonucun yerine geçmez
  toast.dismiss();
  await bekle();
  await tryAction(kopan, { id: "madde-2" });
  await bekle();
  assert.deepEqual(basliklar(k), [P201]);
  nav.onLine = true;
  await tryAction(kopan, { id: "madde-2" });
  await bekle();
  assert.deepEqual(basliklar(k), [P202]);
  ortam!.window.dispatchEvent(new Event("online"));
  await saat.okundu();
  assert.deepEqual(basliklar(k), [P202]);
});

test("formun kendi satırında aynı kural: belirsiz satır hiç gitmeyen denemede kalır, kesin satır yeni sonuca yer açar", () => {
  const P202EN = "No answer from the panel; it may have been saved. Reload and check before trying again. (P-202)";
  for (const belirsiz of [P202, P202EN, KOPTU]) {
    assert.equal(yeniDeneme(belirsiz), belirsiz);
    for (const kesin of [P201, P101]) assert.equal(denemeHatasi(kesin)(belirsiz), belirsiz);
    // Yeni belirsiz sonuç ve sunucunun kodsuz yanıtı yazar
    assert.equal(denemeHatasi(P900("7"))(belirsiz), P900("7"));
    assert.equal(denemeHatasi("Sayım zaten bitmiş")(belirsiz), "Sayım zaten bitmiş");
    assert.equal(denemeHatasi(belirsiz)(P201), belirsiz);
    // Ekranın istek göndermeden yazdığı kodsuz cümle de ilk isteğin sonucu değildir
    assert.equal(denemeHatasi("Bekleyen okutma var", true)(belirsiz), belirsiz);
    assert.equal(denemeHatasi("Bekleyen okutma var", true)(P201), "Bekleyen okutma var");
  }
  for (const oncesi of [null, P201, P101, "Tutar girin"]) {
    assert.equal(yeniDeneme(oncesi), null);
    assert.equal(denemeHatasi(P201)(oncesi), P201);
  }
  // Satır nesneyse (yazılan ilk adım, hatanın kodu) hepsi birlikte kalır; başka işin satırı bu işin uyarısı değildir
  const bitir = { metin: P202, once: "Bölüm yanıtları kaydedildi", is: "bitir" };
  assert.equal(yeniDeneme(bitir), bitir, "ilk çizimde null değil, aynı nesne");
  assert.equal(denemeHatasi({ metin: P101, is: "bitir" })(bitir), bitir);
  assert.deepEqual(denemeHatasi({ metin: P101, is: "yok" })(bitir), { metin: P101, is: "yok" });
  // Başarı kendi işinin satırını kaldırır, başka işin belirsiz satırını kaldırmaz
  assert.equal(denemeOldu("bitir")(bitir), null);
  assert.equal(denemeOldu("yok")(bitir), bitir);
  assert.equal(denemeOldu("yok")({ metin: P101, is: "bitir" }), null);
});

test("hangi uyarı kendiliğinden kapanabilir: yalnız hiçbir şeyin yazılmadığını söyleyen ve yalnız okuyan iş", async () => {
  const belirsiz = (dil: "tr" | "en") => {
    const m = uyariMetin(dil).cumle;
    return [...Object.values(m.kapaliBelki), ...Object.values(m.kapaliGonder), m.yerYok, m.uzunSurdu, m.eskiVeritabani, m.tasiniyorBelki, m.ayniKayitBelki, m.kullaniliyorBelki, m.secilenSilinmisBelki, m.cakistiBelki, m.taninmayan, m.kayit["P-202"], m.kayit["P-203"], m.kayit["P-901"], m.gonder["P-202"], m.gonder["P-203"], m.gonder["P-900"], m.gonder["P-901"]];
  };
  const kesin = (dil: "tr" | "en") => {
    const m = uyariMetin(dil).cumle;
    return [...Object.values(m.kapaliKesin), ...Object.values(m.kapaliOku), ...Object.values(m.oku), m.tasiniyor, m.ayniKayit, m.kullaniliyor, m.secilenSilinmis, m.cakisti, m.kayit["P-201"], m.kayit["P-204"], m.gonder["P-201"], m.gonder["P-204"]];
  };
  for (const dil of ["tr", "en"] as const) {
    for (const c of belirsiz(dil)) assert.equal(sonucuKesin(`${c} (P-107)`), false, c);
    for (const c of kesin(dil)) assert.equal(sonucuKesin(`${c} (P-101)`), true, c);
    // Kataloğun bütün cümleleri iki öbekten birinde: yeni cümle eklenince burada düşer
    const hepsi: string[] = [];
    const gez = (x: object) => Object.values(x).forEach((v) => (typeof v === "string" ? hepsi.push(v) : gez(v as object)));
    gez(uyariMetin(dil).cumle);
    assert.deepEqual(hepsi.filter((c) => !belirsiz(dil).includes(c) && !kesin(dil).includes(c)), []);
  }
  // Ekranın kendi cümlesiyle birleşen kod ("3 ürün önerildi; Kaydedilmedi…") ve kodsuz metin: yapılan bir şey olabilir
  assert.equal(sonucuKesin(`3 ürün önerildi; ${P101}`), false);
  assert.equal(sonucuKesin("Tutar girin"), false);
  // İndirme bir şey yazmaz
  assert.equal(sonucuKesin(dosyaCumlesi("rapor", { kod: "P-110", kapali: null }, "12", "tr")), true);
});

test("yarıda kalan işin uyarısı (kod açıklamada, başlıkta yapılan) kendiliğinden kapanmaz: internet gelse de", async () => {
  const nav = sayfa("tr", { cevrimici: false });
  const saat = okumaSaati();
  const k = bildirimler();
  toast.error("Ödeme silindi, borç silinirken sorun çıktı", { description: P201 });
  await bekle();
  nav.onLine = true;
  ortam!.window.dispatchEvent(new Event("online"));
  dokun();
  toast.success("Kaydedildi");
  await bekle();
  k.gez("/panel/bugun");
  await bekle();
  await saat.okundu();
  assert.deepEqual(basliklar(k), ["Kaydedildi", "Ödeme silindi, borç silinirken sorun çıktı"]);
});

test("aynı dokunuşun başarısı ve hatası birbirini silmez; bildirime dokunmak uyarıyı eskitmez", async () => {
  sayfa("tr");
  const saat = okumaSaati();
  const k = bildirimler();
  dokun();
  toast.error(P101);
  await bekle();
  toast.success("Sayım kaydedildi"); // Aynı işin ilk adımı ya da arka plandaki iş
  await bekle();
  dokun("pointerdown", true);
  dokun("keydown", true);
  toast.success("Bağlantı kopyalandı");
  await bekle();
  await saat.okundu();
  assert.ok(basliklar(k).includes(P101));
  // Hatadan sonra panelin kendisi sayfa değiştirirse uyarı yeni sayfada okunur
  k.gez("/panel/bugun");
  await bekle();
  await saat.okundu();
  assert.ok(basliklar(k).includes(P101));
  // Kişi başka sayfaya geçince (bağlantı ya da tarayıcının geri düğmesi) okunacak kadar durup kapanır; kodsuz bildirim kendi süresinde
  dokun("popstate");
  k.gez("/panel/kasa");
  await bekle();
  assert.ok(basliklar(k).includes(P101));
  await saat.okundu();
  assert.deepEqual(basliklar(k), ["Bağlantı kopyalandı", "Sayım kaydedildi"]);
});

test("çıkışta önceki kişinin uyarıları kalmaz: panelin dışına geçen sayfada hepsi kapanır", async () => {
  for (const [ic, dis] of [["/panel/kasa", "/giris"], ["/yonetim/lisans", "/yonetim/giris"], ["/panel", "/menu"]]) {
    sayfa("tr", { yol: ic });
    const k = bildirimler();
    toast.error(P101);
    toast.error(P900("483920")); // Sonucu belirsiz olan da: ortak cihazda sıradaki kişinin işi değil
    toast.error("Fiş silinemedi: Örnek Gıda");
    await bekle();
    assert.equal(k.liste.length, 3);
    k.gez(dis);
    await bekle();
    assert.deepEqual(k.liste, [], dis);
    // Giriş ekranının kendi uyarısı durur
    toast.error(P201);
    await bekle();
    assert.equal(k.liste.length, 1);
    toast.dismiss();
    await bekle();
    acilanlar.forEach((s) => s.kaldir());
    acilanlar = [];
    ortam?.kaldir();
  }
});

test("Kopyala uyarının çıktığı ekranı, rolü ve şubeyi yazar; sonradan gezilen yer değişmez", async () => {
  sayfa("tr", { yol: "/panel/hatirlaticilarim" });
  const k = bildirimler();
  const cik = uyariBaglami("staff", "Merkez");
  try {
    toast.error(P101, { id: "a" });
    await bekle();
    const metin = () => {
      const { kod, kayit, dogum } = dugmesi(k.liste[0].action)!;
      return buUyarininMetni({ kod, kayit, ...dogum });
    };
    const once = metin();
    assert.match(once, /\nEkran: \/panel\/hatirlaticilarim\n/);
    cik();
    const cik2 = uyariBaglami("admin", "Kadıköy");
    k.gez("/panel/kasa");
    await bekle();
    assert.equal(metin(), once);
    // Aynı kimlikle yeniden düşen iş yeni uyarıdır: yeni yeri ve anı
    toast.error(P101, { id: "a", duration: 8000 });
    await bekle();
    assert.match(metin(), /\nEkran: \/panel\/kasa\n[^]*\nŞube: Kadıköy\n[^]*Kişi: yönetici$/);
    assert.equal(k.liste[0].duration, Infinity);
    cik2();
  } finally {
    cik();
  }
});

// ---------------------------------------------------------------- Kopyala

test("Kopyala: metni panoya alır, istek göndermez, 'Kopyalandı' 2 sn; alınamazsa seçili kutu", async () => {
  const yazilan: string[] = [];
  let izin = true;
  const nav = sayfa("tr", { yol: "/panel/tedarikciler/ornek-gida", pano: async (s) => (izin ? void yazilan.push(s) : Promise.reject(new Error("izin yok"))) });
  const eskiFetch = globalThis.fetch;
  let istek = 0;
  globalThis.fetch = (async () => {
    istek += 1;
    return new Response();
  }) as typeof fetch;
  try {
    assert.equal(KOPYALANDI_MS, 2000);
    const s = sahne(KopyalaDugmesi, { kod: "P-900" as const, kayit: "483920", dogum: { an: new Date("2026-12-28T11:32:00Z"), ekran: "/panel/tedarikciler/ornek-gida" } });
    acilanlar.push(s);
    const dugme = () => s.tek((e) => e.type === "button", "düğme");
    const yazisi = () => htmlText(renderToStaticMarkup(dugme()));
    assert.equal(yazisi(), "Kopyala");
    (dugme().props.onClick as () => void)();
    await bekle();
    assert.equal(yazisi(), "Kopyalandı");
    assert.match(yazilan[0], /^Asil yönetim paneli uyarısı\nP-900 · Panelin içinde tanınmayan bir sorun oldu\nKayıt no: 483920\nEkran: \/panel\/tedarikciler\/…\nSaat: 28\.12\.2026 14:32/);
    assert.doesNotMatch(yazilan[0], /ornek-gida/);

    izin = false;
    nav.onLine = true;
    (dugme().props.onClick as () => void)();
    await bekle();
    const kutu = s.tek((e) => e.type === KopyaKutusu, "kutu");
    assert.match(String(kutu.props.metin), /Kayıt no: 483920/);
    assert.match(renderToStaticMarkup(kutu), /<textarea readOnly="" rows="\d+"/);
    assert.equal(istek, 0, "istek gitmez");
  } finally {
    globalThis.fetch = eskiFetch;
  }
});

test("bildirimde panoya alınamayan metin kartın içinde kutuda çıkar", async () => {
  sayfa("tr");
  const k = bildirimler();
  toast.error(P101);
  await bekle();
  dugmesi(k.liste[0].action)!.kutu!("satır 1\nsatır 2");
  await bekle();
  const kutu = k.liste[0].description as ReactElement<{ metin: string }>;
  assert.ok(isValidElement(kutu) && kutu.type === KopyaKutusu);
  assert.equal(kutu.props.metin, "satır 1\nsatır 2");
  assert.deepEqual([k.liste[0].title, k.liste[0].duration], [P101, Infinity]);
  toast.dismiss();
  await bekle();

  // Kod açıklamadaysa ya da başlığın kendi açıklaması varsa o cümle kutunun üstünde kalır; uyarı süresiz, Kopyala yerinde
  for (const [baslik, aciklama] of [["Fiyat yazılmadı", P101], [P101, "Latte, 3 şube"]]) {
    toast.error(baslik, { description: aciklama });
    await bekle();
    dugmesi(k.liste[0].action)!.kutu!("satır 1");
    await bekle();
    const t = k.liste[0];
    assert.equal(t.title, baslik);
    assert.ok(isValidElement(t.description) && t.description.type === KopyaKutusu, baslik);
    const gorunen = htmlText(renderToStaticMarkup(t.description));
    assert.ok(gorunen.startsWith(aciklama) && gorunen.slice(aciklama.length).includes("satır 1"), gorunen);
    assert.deepEqual([t.duration, dugmesi(t.action)?.kod], [Infinity, "P-101"]);
    toast.dismiss();
    await bekle();
  }
});

test("kod satır sonunda bölünmez, metin değişmez; kutuda uzun satır kesilmez", () => {
  sayfa("tr");
  const ciz = (metin: string) => renderToStaticMarkup(h(KodluMetin, { metin }));
  assert.equal(ciz(P900("114207")), P900("114207").replace(/ (\(P-900, kayıt 114207\))$/, ' <span class="whitespace-nowrap">$1</span>'));
  assert.equal(htmlText(ciz(P900("114207"))), P900("114207"));
  // Hata kaydının satırı ve arama ipucu: kod cümlenin başında ya da ortasında
  assert.equal(ciz("P-900 · kayıt 1, 2"), '<span class="whitespace-nowrap">P-900</span> · kayıt 1, 2');
  assert.equal(ciz("Sonunda yazar: (P-900, kayıt 483920). Yapıştırın."), 'Sonunda yazar: <span class="whitespace-nowrap">(P-900, kayıt 483920)</span>. Yapıştırın.');
  assert.equal(ciz("Tutar girin (en az 1)"), "Tutar girin (en az 1)");
  // Formun alan hatası da (kitin Field'i); kodsuz hata ve düğüm olduğu gibi
  const alan = (error: ReactNode) => renderToStaticMarkup(h(Field, { label: "Ad", error, children: null }));
  assert.match(alan("Hiçbir şey yazılmadı. (P-304, kayıt 191620)"), /yazılmadı\. <span class="whitespace-nowrap">\(P-304, kayıt 191620\)<\/span><\/p>/);
  assert.match(alan("Zorunlu alan"), /<p class="text-xs text-bad">Zorunlu alan<\/p>/);
  assert.match(alan(h("b", null, "Dolu")), /<p class="text-xs text-bad"><b>Dolu<\/b><\/p>/);
  const kutu = renderToStaticMarkup(h(KopyaKutusu, { metin: "P-101 · Uzun başlık\nEkran: /panel" }));
  assert.match(kutu, /class="[^"]*whitespace-pre-wrap/);
  assert.match(kutu, /class="[^"]*field-sizing-content/);
});

// ---------------------------------------------------------------- Tarayıcı hatasının numarası

test("çizim hatası: ekrandaki numara kayda gidenle aynı; gönderilmeyen hatada numara yazmaz", async () => {
  const govdeler: { digest?: string }[] = [];
  const eskiFetch = globalThis.fetch;
  globalThis.fetch = (async (_u: string, init?: RequestInit) => {
    govdeler.push(JSON.parse(String(init?.body)));
    return new Response();
  }) as typeof fetch;
  const ciz = async (error: Error, yol: string) => {
    const z = zamanla();
    ortam = sahteOrtam({ window: { ...z.alanlar, location: { pathname: yol, reload: () => {} } }, document: { documentElement: { lang: "tr" } } });
    const s = sahne(ErrorView, { error, retry: () => {} });
    for (const t of z.acik(0)) z.isle(t);
    const html = renderToStaticMarkup(s.agac as ReactElement);
    s.kaldir();
    ortam.kaldir();
    ortam = null;
    return html;
  };
  try {
    const hata = new TypeError("x is not a function");
    const html = await ciz(hata, "/panel/kasa");
    assert.equal(govdeler.length, 1);
    const no = /^P-901\.(\d{6})$/.exec(govdeler[0].digest ?? "")?.[1];
    assert.ok(no, JSON.stringify(govdeler[0]));
    assert.ok(html.includes(`Kod P-901 · kayıt ${no}<`), html);
    // Aynı hata yeniden düşerse yeniden gönderilmez, numarası aynı kalır
    assert.ok((await ciz(hata, "/panel/kasa")).includes(`kayıt ${no}<`));
    assert.equal(govdeler.length, 1);
    // Panelin dışında (oturumsuz sayfa) kayda gitmez: olmayan numara yazılmaz
    assert.match(await ciz(new TypeError("y is not a function"), "/giris"), /Kod P-901</);
    // Sunucuda oluşan hatanın numarası kendisininkidir
    assert.ok((await ciz(Object.assign(new Error("x"), { digest: "2801426190" }), "/panel/kasa")).includes("Kod P-900 · kayıt 2801426190<"));
    assert.equal(govdeler.length, 1);
  } finally {
    globalThis.fetch = eskiFetch;
  }
});

test("bildirime düşen ekran hatası da hata kaydına gider: aynı hata bir kez, numarası bildirimde", async () => {
  const govdeler: { digest?: string }[] = [];
  const eskiFetch = globalThis.fetch;
  globalThis.fetch = (async (_u: string, init?: RequestInit) => {
    govdeler.push(JSON.parse(String(init?.body)));
    return new Response();
  }) as typeof fetch;
  try {
    sayfa("tr");
    const metinler = [1, 2].map(() => actionErrorText(new Error("bildirime düşen ekran hatası"), "kayit"));
    assert.equal(govdeler.length, 1);
    const no = govdeler[0].digest?.split(".")[1];
    for (const m of metinler) assert.match(m, new RegExp(`\\(P-901, kayıt ${no}\\)$`));
    // Kopan bağlantı ekranın hatası değildir, gönderilmez
    actionErrorText(new TypeError("Failed to fetch"));
    actionErrorText(new Error("An unexpected response was received from the server."));
    assert.equal(govdeler.length, 1);
  } finally {
    globalThis.fetch = eskiFetch;
  }
});

test("birkaç adımlı iş: sonraki adım düşerse başlık önce yapılanı, açıklama nedenini ve kodu yazar", async () => {
  sayfa("tr");
  const k = bildirimler();
  const once = "Ödeme silindi, borç silinirken sorun çıktı";
  assert.deepEqual(await adim(async () => ({ ok: true, data: 7 }), once), { data: 7 });
  await bekle();
  assert.equal(k.liste.length, 0);
  for (const [is, neden] of [
    [async () => ({ ok: false as const, error: P101 }), /^Kaydedilmedi: .+\(P-101\)$/],
    [() => Promise.reject(new TypeError("Failed to fetch")), /yapılmış olabilir.+\(P-202\)$/],
  ] as const) {
    assert.equal(await adim<null>(is, once), undefined);
    await bekle();
    assert.equal(yazisi(k.liste[0].title), once);
    assert.match(String(yazisi(k.liste[0].description)), neden);
    toast.dismiss();
    await bekle();
    // İlk adım düştüyse yalnız nedeni
    assert.equal(await adim<null>(is), undefined);
    await bekle();
    assert.match(String(yazisi(k.liste[0].title)), neden);
    toast.dismiss();
    await bekle();
  }
});

test("hata ekranı: eski sekmede 'Yenile', kopan bağlantıda bağlantı yazar", () => {
  sayfa("tr");
  const ciz = (e: Error) => {
    const s = sahne(ErrorView, { error: e, retry: () => {} });
    const html = renderToStaticMarkup(s.agac as ReactElement);
    s.kaldir();
    return html;
  };
  const eski = ciz(Object.assign(new Error("x"), { name: "UnrecognizedActionError" }));
  assert.ok(eski.includes("Panel güncellendi</h1>") && eski.includes("Kod P-204<") && eski.includes("Yenile</button>"), eski);
  assert.ok(ciz(new TypeError("Failed to fetch")).includes("Kod P-202<"));
});

test("hata ekranının son cümlesi role göre: yönetici Kopyala'yla geliştiriciye gönderir, öteki roller ve bilinmeyen rol yöneticiye gösterir", () => {
  const yaz = (lang: "tr" | "en") => {
    sayfa(lang);
    const s = sahne(ErrorView, { error: Object.assign(new Error("x"), { digest: "2801426190" }), retry: () => {} });
    const metin = () => htmlText(renderToStaticMarkup(s.agac as ReactElement));
    acilanlar.push(s);
    return metin;
  };
  const tr = yaz("tr");
  const PERSONEL = /Yeniden deneyin\. Yine olursa bu ekranı yöneticinize gösterin\./;
  const YONETICI = /Yeniden deneyin\. Yine olursa Kopyala'ya dokunup geliştiriciye gönderin\./;
  const oku = (m: string) => m.replaceAll("&#x27;", "'").replaceAll("&#39;", "'");
  assert.match(oku(tr()), PERSONEL, "rol bilinmiyor");
  // Kenar çubuğu rolü ekrandan sonra yazar (ilk açılış): cümle o an düzelir, çıkınca geri döner
  for (const [rol, kalip] of [
    ["admin", YONETICI],
    ["manager", PERSONEL],
    ["staff", PERSONEL],
    ["accountant", PERSONEL],
  ] as const) {
    const cik = uyariBaglami(rol, null);
    assert.match(oku(tr()), kalip, rol);
    cik();
    assert.match(oku(tr()), PERSONEL, `${rol} çıktı`);
  }
  const cik = uyariBaglami("admin", null);
  assert.match(yaz("en")(), /If it happens again, tap Copy and send it to the developer\./);
  cik();
  assert.match(yaz("en")(), /If it happens again, show this screen to your admin\./);
});
