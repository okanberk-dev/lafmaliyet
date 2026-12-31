// 23 Ekim arayüz taramasının düzeltmeleri: eylem atınca (ağ kesildi, panel güncellendi) form hata ekranına düşmez,
// karaoke alarmı bağlantısızken takılı kalmaz, gece Bugün'ün başlığı ve sıradaki işi iş gününe bakar, ödemelerin
// toplamı ikiye ayrılır, kasa ayı kartı rapor yokken "Tutuyor" demez, Yardım'ın menü metni role göre, personel sayım
// listesinde yalnız değiştirebildiği ayları görür, komut paleti kısa sözcüğü sözcük başında arar.
// Çalıştırma: npx tsx --test tests/arayuz-duzeltmeleri.test.ts

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { before, test } from "node:test";

import { Children, createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { splitTasks, type DayTask } from "../src/app/panel/bugun/logic";
import { navTreeFor } from "../src/components/panel/nav";
import { money, numPossessive } from "../src/lib/format";
import { sessionName } from "../src/lib/karaoke/timer-requests";
import { okcChecks, type OkcFigures } from "../src/lib/okc-z";
import { wordHit } from "../src/lib/word-hit";
import { ANA_PARA_BICIMI } from "../src/lib/para";

import type { MyPosMark, StaffPosItem } from "../src/lib/prices/pos";
import type { UpcomingItem } from "../src/lib/reminders";
import type { PosChecklistItem } from "../src/server/data/prices";

import { scanActionErrors, scanBusyAfterAwait } from "./helpers/action-guard";
import { cagrilar, canli, canliKur, canliSifirla, canliVeri, karaokeOturumu, motorOrtami, zamanla } from "./helpers/canli-sahnesi";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
const require = createRequire(import.meta.url);

// Uyarı motoru, kasaya işle listesi ve ödemeler kartı kanca sahnesinde (tests/helpers/canli-sahnesi.ts); sunucu eylemleri
// sahte, çağrıları canli.kayit'ta. Bugün'ün başlığı, Yardım'ın menü metni ve Sayım'ın ay kuralı:
// tests/arayuz-duzeltmeleri-db.test.ts
let alertCenter: typeof import("../src/components/panel/live/alert-center");
let PosChecklist: typeof import("../src/components/panel/pos-checklist").PosChecklist;
let DashboardPayments: typeof import("../src/app/panel/dashboard-payments").DashboardPayments;
before(async () => {
  canliKur();
  const eylemler = (dosya: string) => {
    const yol = join(__dirname, "..", "src", "server", "actions", dosya);
    const kayitli = new Proxy({}, { get: (_, ad) => (typeof ad === "string" ? (...a: unknown[]) => (canli.kayit.push({ tur: ad, arg: a }), canli.eylem[ad] ? canli.eylem[ad](...a) : Promise.resolve({ ok: true, data: {} })) : undefined) });
    require.cache[yol] = { id: yol, filename: yol, loaded: true, exports: kayitli } as unknown as NodeJS.Module;
  };
  for (const f of ["pos-marks.ts", "cari.ts", "invoices.ts", "reminders.ts"]) eylemler(f);
  alertCenter = await import("../src/components/panel/live/alert-center");
  ({ PosChecklist } = await import("../src/components/panel/pos-checklist"));
  ({ DashboardPayments } = await import("../src/app/panel/dashboard-payments"));
});
/** Eylemin söz zinciri (await, catch, finally) işlesin */
const bosalt = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};
/** Yanıtı gelmeyen eylem: istek ulaşmış olabilir, "kaydedilemedi" denmez */
const OFFLINE = "Panelden yanıt gelmedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, sonra yeniden deneyin. (P-202)";
const agKesik = async () => {
  throw new TypeError("Failed to fetch");
};
function walk(dir: string): string[] {
  return readdirSync(join(process.cwd(), dir)).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(join(process.cwd(), p)).isDirectory() ? walk(p) : [p];
  });
}

test("eylem çağıran istemci dosyaları geçişi useActionTransition ile açar: atılan eylem sayfayı hata ekranına düşürmez", () => {
  const clients = walk("src").filter((f) => f.endsWith(".tsx") && read(f).startsWith('"use client"') && read(f).includes('from "@/server/actions'));
  assert.ok(clients.length > 40, String(clients.length));
  for (const f of clients) assert.doesNotMatch(read(f), /\buseTransition\(\)/, `${f}: useActionTransition kullanın (src/components/ui/action-error.ts)`);
  const helper = read("src/components/ui/action-error.ts");
  assert.match(helper, /unstable_rethrow\(e\)/);
  assert.match(helper, /unstable_isUnrecognizedActionError\(e\)/);
  assert.match(helper, /const oncesinde = cevrimdisi\(\);\s+try \{\s+await fn\(\);\s+\} catch \(e\) \{\s+toastUnreachable\(e, options, oncesinde && cevrimdisi\(\)\);/);
});

test("eylem hatası bekçisi (E-51): istemcideki her sunucu eylemi çağrısının reddi bir yerde yakalanır", () => {
  // Ağ kesildi ya da panel yeniden yayınlandı: yakalanmayan ret düğmeyi kilitli bırakır, iyimser değişikliği sessizce
  // geri alır ya da (React'in çıplak startTransition'ında, useActionState'te) sayfayı hata ekranına düşürür.
  // Kural ve tanınan yollar tests/helpers/action-guard.ts'in başında.
  const { files, unhandled } = scanActionErrors(process.cwd());
  assert.ok(files.length > 90, String(files.length));
  assert.deepEqual(
    unhandled.map((u) => `${u.file}:${u.line} ${u.action} ← ${u.why}`),
    [],
    "Eylemi try/catch içinde bekleyin ya da tryAction / useActionTransition / catchingFormAction kullanın (src/components/ui/action-error.ts)",
  );
});

test("eylem hatası bekçisi: useActionTransition içinde eylemden sonra meşgul durumu try/finally dışında bırakılmaz", () => {
  // Başlatıcı hatayı yakalar ama ardındaki setBusy(false) hiç çalışmaz: düğme kilitli kalır (fiyat zammı kartı, onay
  // bekleyen fiyatlar, siteden satış çekme, silinen Paraşüt faturası, Claude bağlantı onayı)
  assert.deepEqual(scanBusyAfterAwait(process.cwd()), []);
});

test("eylem hatası bekçisinin kaçış yorumları sayılı ve nedenli", () => {
  const marks = walk("src")
    .filter((f) => /\.tsx?$/.test(f))
    .flatMap((f) => (read(f).match(/eylem-hatası: .*/g) ?? []).map((m) => `${f}: ${m.trim()}`));
  assert.deepEqual(marks, [
    "src/app/panel/kullanicilar/users-client.tsx: eylem-hatası: ConfirmPasswordDialog'un onConfirm'ü yakalar (pencere ve parola kalır, nedeni alanın altında)",
  ]);
  // O pencere atılan eylemi yakalar: pencere ve yazılan parola kalır, nedeni alanın altında ayrı durum satırında; parola
  // alanı yalnız eylemin döndürdüğü hatada (yanlış parola) geçersiz işaretlenir
  const dialog = read("src/components/panel/confirm-password-dialog.tsx");
  assert.match(dialog, /try \{\s+const problem = await onConfirm\(password\);\s+if \(problem\) setError\(problem\);\s+\} catch \(e\) \{\s+setNotice\(denemeHatasi\(actionErrorText\(e, "kayit"\)\)\);\s+\}/);
  assert.match(dialog, /setError\(null\);\s+setNotice\(yeniDeneme\);/);
  assert.match(dialog, /<Field label="Parolanız" htmlFor="confirm-pw" error=\{error\}>/);
  assert.match(dialog, /aria-invalid=\{error \? true : undefined\}/);
  // ux-sade Ek A 272: not ortak uyarı bileşeninde (role="status" → live="polite")
  assert.match(dialog, /\{notice \? \(\s+<Notice[^>]*live="polite"[^>]*title=\{notice\}/);
  assert.doesNotMatch(dialog, /setError\(actionErrorText/);
});

test("eylem hatası bekçisi kendi örneklerinde yakalanmayanı bulur, yakalananı geçer", () => {
  const root = mkdtempSync(join(tmpdir(), "eylem-bekcisi-"));
  const put = (p: string, text: string) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  };
  try {
    put(
      "src/components/ui/action-error.ts",
      `"use client";
export function useActionTransition(): [boolean, (fn: () => unknown) => void] { return [false, () => {}]; }
export async function tryAction<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}
`,
    );
    put(
      "src/components/confirm.tsx",
      `"use client";
export function Confirm({ onConfirm }: { onConfirm: () => Promise<void> }) {
  async function go() {
    try {
      await onConfirm();
    } catch {}
  }
  return <button onClick={() => void go()} />;
}
export function Plain({ onConfirm }: { onConfirm: () => Promise<void> }) {
  return <button onClick={() => void onConfirm()} />;
}
`,
    );
    put("src/app/actions.ts", `"use server";\nexport async function go() {}\n`);
    // "kötü" işaretli satırlar yakalanmayan eylemler
    const demo = `"use client";
import { startTransition, useActionState } from "react";
import { Confirm, Plain } from "@/components/confirm";
import { tryAction, useActionTransition } from "@/components/ui/action-error";
import { load, remove, save, submit } from "@/server/actions/demo";
import { go } from "./actions";

export function Demo() {
  const [, start] = useActionTransition();
  const [, act] = useActionState(submit, {}); // kötü
  async function good() {
    try {
      await save();
    } catch {}
  }
  async function bad() {
    await save(); // kötü
  }
  const run = (fn: () => Promise<unknown>) => start(async () => { await fn(); });
  return (
    <form action={act}>
      <button onClick={() => void good()} />
      <button onClick={() => void bad()} />
      <button onClick={() => start(async () => { await remove(); })} />
      <button onClick={() => startTransition(async () => { await remove(); })} /> {/* kötü */}
      <button onClick={() => run(() => remove())} />
      <button onClick={() => void tryAction(() => load())} />
      <button onClick={() => void load().then(() => {})} /> {/* kötü */}
      <button onClick={() => void load().catch(() => {})} />
      <button onClick={() => void go()} /> {/* kötü */}
      <Confirm onConfirm={async () => { await save(); }} />
      <Plain onConfirm={async () => { await save(); }} /> {/* kötü */}
    </form>
  );
}
`;
    put("src/app/demo.tsx", demo);
    const bad = demo.split("\n").flatMap((l, i) => (l.includes("kötü") ? [i + 1] : []));
    const { files, unhandled } = scanActionErrors(root);
    assert.deepEqual(files, ["src/app/demo.tsx"]);
    assert.deepEqual(
      unhandled.map((u) => u.line).sort((x, y) => x - y),
      bad,
      JSON.stringify(unhandled, null, 1),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("geçişsiz eylem çağrıları da yakalanır: reçete önerileri, fatura, tedarikçi, ödeme düğmeleri", () => {
  for (const f of [
    "src/app/panel/receteler/change-editor.tsx",
    "src/app/panel/receteler/new-product-sheet.tsx",
    "src/app/panel/faturalar/invoice-dialog.tsx",
    "src/app/panel/tedarikciler/card-dialog.tsx",
    "src/app/panel/tedarikciler/[cari]/supplier-client.tsx",
    "src/app/panel/hatirlaticilar/payment-ui.tsx",
  ]) {
    assert.match(read(f), /\} catch \(e\) \{\s+(?:\/\/[^\n]*\n\s+)*toastUnreachable\(e[^)]*\);/, f);
  }
  // Fatura penceresi yanıt gelmeden aşağıdaki res.ok satırına inmez
  assert.match(read("src/app/panel/faturalar/invoice-dialog.tsx"), /toastUnreachable\(e\);\s+return;\s+\} finally \{/);
});

test("karaoke alarmı: bağlantısızken Haber verdim ve +15 dk düğmeleri kilitli kalmaz, bitiş geri alınır", async () => {
  // 22:05: 22:00'de süresi dolan oturumun şeridi
  const now = Date.parse("2026-10-24T19:05:00.000Z");
  const oturum = karaokeOturumu({ customerName: "Doğum günü" });
  const ortam = sahteOrtam(motorOrtami(zamanla()));
  canliSifirla({ now, liveNow: now, data: canliVeri({ karaoke: { configured: true, sessions: [oturum], okAt: null, error: null } }) });
  const m = sahne(alertCenter.AlertCenter, { role: "staff", userId: 1 });
  try {
    const dugme = (ad: string) => m.tek((e) => e.type === "button" && yazi(e).includes(ad), ad);
    // Telefonda metin sütunu daralıp satır satır kırılmaz: tabanı var, düğmeler alta iner
    const metin = m.tek(
      (e) => e.type === "div" && Children.toArray(e.props.children as ReactNode).some((c) => isValidElement(c) && c.type === "p" && yazi(c).startsWith("Karaoke süresi doldu: Doğum günü")),
      "şeridin metin sütunu",
    );
    for (const c of ["min-w-0", "flex-1", "basis-56"]) assert.ok(String(metin.props.className).split(" ").includes(c), c);

    // Haber verdim: bitiş hemen görünür (şerit kalkar); eylem atarsa bitiş geri alınır, düğmeler açık kalır
    canli.eylem.endKaraokeSession = agKesik;
    canli.kayit = [];
    (dugme("Haber verdim").props.onClick as () => void)();
    assert.ok(canli.data!.karaoke.sessions[0].endedAt, "iyimser bitiş");
    await bosalt();
    m.ciz({});
    assert.equal(canli.data!.karaoke.sessions[0].endedAt, null, "bitirilemedi: geri alındı");
    assert.deepEqual(cagrilar("toast.error"), [[OFFLINE, { id: "karaoke-bitir-1" }]]);
    assert.equal(dugme("Haber verdim").props.disabled, false, "düğme kilitli kalmaz");
    assert.equal(dugme("15 dk").props.disabled, false);

    // +15 dk: eylem atarsa uzatılmış görünmez, düğmeler açık kalır
    canli.eylem.extendKaraokeSession = agKesik;
    canli.kayit = [];
    (dugme("15 dk").props.onClick as () => void)();
    assert.equal(dugme("15 dk").props.disabled, true, "eylem sürerken kilitli");
    await bosalt();
    m.ciz({});
    // Her uzatma ayrı eklemedir: ortak kimlik sonrakinin kesin reddini ilkinin belirsiz kartının ardında gizlerdi
    assert.deepEqual(cagrilar("toast.error"), [[OFFLINE, { id: undefined }]]);
    assert.deepEqual([...cagrilar("patchLive"), ...cagrilar("toast.success")], [], "uzatılmış sayılmaz");
    assert.equal(dugme("15 dk").props.disabled, false);
    assert.equal(dugme("Haber verdim").props.disabled, false);
  } finally {
    m.kaldir();
    ortam.kaldir();
  }
});

test("karaoke alarmı: bu cihazın başlattığı sayaçta 'Karaoke başladı' ikinci kez çıkmaz", () => {
  const now = Date.parse("2026-10-24T16:59:00.000Z");
  const z = zamanla();
  const ortam = sahteOrtam(motorOrtami(z));
  const burada = karaokeOturumu({ id: 41, source: "panel", customerName: "Sayaç", externalId: "panel-41" });
  const baska = karaokeOturumu({ id: 42, customerName: "Ayşe", externalId: "krk-0042" });
  canliSifirla({ now, liveNow: now, data: canliVeri({ karaoke: { configured: true, sessions: [burada, baska], okAt: null, error: null } }) });
  alertCenter.startedOnThisDevice(41);
  const m = sahne(alertCenter.AlertCenter, { role: "staff", userId: 1 });
  try {
    const baslangic = z.acik(60_000).filter((t) => !t.tekrar);
    assert.equal(baslangic.length, 2, "iki oturumun başlangıç alarmı");
    for (const t of baslangic) z.isle(t);
    assert.deepEqual(
      cagrilar("toast").map((a) => a[0]),
      ["Karaoke başladı: Ayşe"],
    );
  } finally {
    m.kaldir();
    ortam.kaldir();
  }
});

const fiyat = (productId: number, name: string): StaffPosItem => ({ productId, name, size: "M", category: "Kahveler", categoryOrder: 1, sortOrder: productId, posNames: [name], stalePrice: 100, price: 120, since: "2026-11-21T08:00:00.000Z" });

test("kasaya işle: eylem atarsa gizlenen satır listeye, geri alınan işaret 'Son işaretledikleriniz'e döner (denetim 21 Kasım #34)", async () => {
  canliSifirla();
  const satirlar = (s: { bul: (f: (e: { type: unknown }) => boolean) => unknown[] }) => (s.bul((e) => e.type === "input") as { props: { "aria-label": string } }[]).map((e) => e.props["aria-label"]);
  const isaret: MyPosMark = { markId: 9, productId: 3, name: "Mocha", size: "M", price: 130, markedAt: "2026-11-21T08:30:00.000Z" };
  const liste = sahne(PosChecklist, { staff: true as const, items: [fiyat(1, "Latte"), fiyat(2, "Flat White")], mine: [isaret], branchId: "tuzla" });
  try {
    assert.equal(satirlar(liste).length, 2);
    const kutu = (ad: string) => liste.tek((e) => e.type === "input" && String(e.props["aria-label"]).startsWith(ad), ad);
    // İşaretle: satır önce gizlenir; eylem atarsa geri gelir ve hata bildirilir (useActionTransition)
    canli.eylem.markPosDone = agKesik;
    (kutu("Latte").props.onChange as () => void)();
    assert.equal(satirlar(liste).length, 1, "işaretlenen hemen gizlenir");
    await liste.bekle();
    assert.equal(satirlar(liste).length, 2, "eylem attı: satır listeye döner");
    assert.deepEqual(cagrilar("toast.error").at(-1)?.[0], OFFLINE);
    assert.deepEqual(cagrilar("markPosDone"), [[[{ productId: 1, price: 120 }], "tuzla"]]);
    // Reddedildi: satır döner, nedeni bildirilir
    canli.eylem.markPosDone = async () => ({ ok: false, error: "Fiyat bu arada değişti" });
    (kutu("Flat White").props.onChange as () => void)();
    await liste.bekle();
    assert.equal(satirlar(liste).length, 2);
    assert.deepEqual(cagrilar("toast.error").at(-1), ["Fiyat bu arada değişti"]);

    // Geri al: işaret önce "Son işaretledikleriniz"den düşer; eylem atarsa ya da reddedilirse geri gelir
    const geriAl = () => liste.bul((e) => turAdi(e) === "Button" && yazi(e) === "Geri al");
    assert.equal(geriAl().length, 1);
    canli.eylem.undoPosMarks = agKesik;
    (geriAl()[0].props.onClick as () => void)();
    assert.equal(geriAl().length, 0, "geri alınan hemen düşer");
    await liste.bekle();
    assert.equal(geriAl().length, 1, "eylem attı: işaret yerinde");
    assert.deepEqual(cagrilar("toast.error").at(-1)?.[0], OFFLINE);
    canli.eylem.undoPosMarks = async () => ({ ok: false, error: "30 dakika geçti" });
    (geriAl()[0].props.onClick as () => void)();
    await liste.bekle();
    assert.equal(geriAl().length, 1, "reddedildi: işaret yerinde");
    assert.deepEqual(cagrilar("toast.error").at(-1), ["30 dakika geçti"]);
    assert.deepEqual(cagrilar("undoPosMarks"), [[[9]], [[9]]]);
  } finally {
    liste.kaldir();
  }
  // Yöneticinin "Hepsini işaretle"si de aynı yoldan: eylem atarsa bütün satırlar döner
  canliSifirla();
  const yonetici = sahne(PosChecklist, { items: [fiyat(1, "Latte"), fiyat(2, "Flat White")].map((i) => ({ ...i, source: null, changedBy: null, changedAt: null })) as PosChecklistItem[] });
  try {
    canli.eylem.markPosDone = agKesik;
    (yonetici.tek((e) => turAdi(e) === "ConfirmDialog", "onay").props.onConfirm as () => void)();
    assert.equal(satirlar(yonetici).length, 0);
    await yonetici.bekle();
    assert.equal(satirlar(yonetici).length, 2, "eylem attı: hepsi listeye döner");
    assert.deepEqual(cagrilar("markPosDone"), [[[{ productId: 1, price: 120 }, { productId: 2, price: 120 }], undefined]]);
  } finally {
    yonetici.kaldir();
  }
});

const task = (key: DayTask["key"], status: DayTask["status"], badge?: string): DayTask => ({ key, title: key, status, badge, detail: "", href: "/panel", action: "" });

test("sıradaki iş: açık kontrol listesi varken sabahtan geciken liste öne geçmez; başka sorun önce gelir", () => {
  assert.equal(splitTasks([task("liste-1", "warn", "Gecikti"), task("liste-2", "todo", "3 / 15")]).next?.key, "liste-2");
  assert.equal(splitTasks([task("liste-1", "warn", "Gecikti"), task("kasa-dun", "warn"), task("liste-2", "todo")]).next?.key, "kasa-dun");
  // Açık liste yoksa geciken liste sıradaki
  assert.equal(splitTasks([task("liste-1", "warn", "Gecikti"), task("zayi", "todo")]).next?.key, "liste-1");
  // Sorunlu (gecikmemiş) liste öne geçer
  assert.equal(splitTasks([task("liste-1", "warn", "2 sorun"), task("liste-2", "todo")]).next?.key, "liste-1");
  assert.equal(splitTasks([]).next, null);
});

// Bugün başlığı gece 05:00'e kadar iş gününün adıyla ("… gecesi"): tests/arayuz-duzeltmeleri-db.test.ts

test("ödemeler kartı: gecikenlerin toplamı ayrı, 7 gün içindekiler ayrı", () => {
  const odeme = (id: number, status: UpcomingItem["status"], amount: number, daysLeft: number) =>
    ({ ref: `invoice:${id}`, source: "invoice", sourceId: id, kind: "diger", title: `Ödeme ${id}`, detail: null, amount, dueDate: "2026-11-25", daysLeft, status, remindDaysBefore: 3, repeat: "none" }) as UpcomingItem;
  const aciklama = (items: UpcomingItem[]) => {
    const html = renderToStaticMarkup(createElement(DashboardPayments, { items }));
    return html.match(/Yaklaşan ödemeler<\/[^>]+>\s*<p[^>]*>([^<]*)</)?.[1] ?? html;
  };
  assert.equal(aciklama([odeme(1, "overdue", 1500, -2), odeme(2, "overdue", 500, -1), odeme(3, "soon", 3000, 3)]), `2 ödeme gecikti · ${money(2000)} · 7 gün içinde ${money(3000)}`);
  assert.equal(aciklama([odeme(1, "overdue", 1500, -2)]), `1 ödeme gecikti · ${money(1500)}`, "7 gün içinde ödeme yoksa ikinci tutar yok");
  assert.equal(aciklama([odeme(3, "soon", 3000, 3), odeme(4, "later", 9000, 20)]), `Önümüzdeki 7 gün · ${money(3000)}`);
});

test("kasa: rapor yokken 'Rapor yok', eksik/fazla alt satırda, fişsiz çıkış kartta söylenir, hatalı alana gidilir", () => {
  const history = read("src/app/panel/kasa/cash-history.tsx");
  assert.match(history, /!totals\.reported \? "Rapor yok"/);
  assert.match(history, /sm:grid-cols-4 lg:grid-cols-2 2xl:grid-cols-4/);
  assert.match(read("src/app/panel/kasa/cash-outs.tsx"), /Fişi eklenmiş çıkış yok; raporda \$\{money\(reported\.amount\)\}/);
  assert.match(read("src/app/panel/kasa/page.tsx"), /reported=\{report \? \{ amount: report\.cashOut, note: report\.cashOutNote, noteAuto: report\.cashOutNoteAuto \} : null\}/);
  const form = read("src/app/panel/kasa/cash-form.tsx");
  assert.match(form, /document\.getElementById\(fid\(first\)\)/);
  // Kimlikler form başına (useId): Onaylar'da iki "Düzeltip onayla" formu birbirinin alanına gitmez
  assert.match(form, /const uid = useId\(\);\s*const fid = \(name: string\) => `\$\{uid\}k-\$\{name\}`;/);
  assert.doesNotMatch(form, /(?:id|htmlFor)="k-|getElementById\("k-|focus\("k-|`k-\$\{/);
  assert.match(form, /`\$\{report \? "Rapor güncellendi" : "Rapor gönderildi"\} · /);
  assert.match(read("src/app/panel/kasa/cash-out-dialog.tsx"), /document\.getElementById\("co-amount"\)\?\.focus\(\)/);
});

test("Yardım'ın menü metni kenar çubuğunun ağacından: yönetici menüsünde Kasa raporu bir kez, personel listesi tekrarsız", () => {
  // Yardım sayfasının çizimi ağaçtan yazar: tests/arayuz-duzeltmeleri-db.test.ts
  // Kasa raporu 26 Eki 2026'dan beri yöneticide de üst düzeyde (tek tıkla): ağaçta bir kez, grubun içinde ikinci kopyası yok
  const admin = navTreeFor("admin")
    .flatMap((n): { label: string }[] => n.children ?? [n])
    .map((n) => n.label);
  assert.equal(admin.filter((l) => /Kasa rapor/.test(l)).length, 1, admin.join(", "));
  const staff = navTreeFor("staff")
    .flatMap((n): { label: string }[] => n.children ?? [n])
    .map((n) => n.label);
  assert.equal(new Set(staff).size, staff.length, staff.join(", "));
  assert.equal(staff.filter((l) => /Kasa rapor/.test(l)).length, 1, staff.join(", "));
});

// Personel sayımda yalnız açabildiği ayı açar; ay adrese yazılır: tests/arayuz-duzeltmeleri-db.test.ts

test("komut paleti: 3 harfe kadar sözcük yalnız sözcük başında, uzun sözcük her yerde", () => {
  assert.equal(wordHit("parasut entegrasyonu", "sut"), false);
  assert.equal(wordHit("sut %2,5", "sut"), true);
  assert.equal(wordHit("laktozsuz sut", "sut"), true);
  assert.equal(wordHit("latte", "lat"), true);
  assert.equal(wordHit("kahve cekirdegi", "ahv"), false);
  assert.equal(wordHit("parasut entegrasyonu", "rasut"), true);
  assert.equal(wordHit("(c+) sos", "c+"), true);
});

test("reçete önerisi: öteki satırlardaki malzeme seçicide 'reçetede var' diye işaretli", () => {
  assert.match(read("src/app/panel/receteler/recipe-lines.tsx"), /taken=\{new Set\(rows\.flatMap\(\(x\) => \(x\.key !== r\.key && x\.ingredientId \? \[x\.ingredientId\] : \[\]\)\)\)\}/);
  assert.match(read("src/app/panel/receteler/ingredient-picker.tsx"), /taken\?\.has\(i\.id\) && !selected \? <span className="ml-1\.5 text-xs font-medium text-warn">reçetede var<\/span>/);
});

test("küçük gri metin kart zemininde AA'yı geçer; personel ortam değişkeni adı görmez", () => {
  assert.match(read("src/app/globals.css"), /--color-ink-mute: #5b6560;/);
  const board = read("src/app/panel/siparisler/orders-board.tsx");
  assert.doesNotMatch(board, /bağlantısı kurulmadı \(KARAOKE_SYNC_SECRET\)/);
  assert.doesNotMatch(board, /toast\.error\("laffogato\.net bağlantısı kurulmamış \(KARAOKE_SYNC_SECRET\)"\)/);
  // Son çekmenin hatası (anahtar adı, imza, sitenin sürümü) yalnız yöneticinin satırında ve Yenile bildiriminde
  assert.match(board, /<StatusLines data=\{data\} now=\{now\} role=\{role\} \/>/);
  assert.match(
    board,
    /lines\.push\(\s*(?:\/\/[^\n]*\n\s*)?role === "admin"\s*\? `Son kontrol başarısız: \$\{siteHatasi\(data\.error\)\}\$\{since\}\. Siparişleri sitenin panelinde de kontrol edin\.`\s*: `Siparişler şu an siteden alınamıyor\$\{since\}\. Yeni sipariş burada görünmeyebilir; sorun sürerse yöneticiye haber verin\.`,?\s*\);/,
  );
  assert.match(board, /description: role === "admin" \? r\.error && siteHatasi\(r\.error\) : "Sorun sürerse yöneticiye haber verin\."/);
  // Panel yanıt vermezse (ağ yok, 500) Yenile sessiz kalmaz (denetim SB-05); arka plandaki çekmeler bildirim göstermez
  const manual = board.slice(board.indexOf("function useManualPull"), board.indexOf("export function OrdersRefreshButton"));
  assert.match(manual, /await tryAction\(\(\) => siparisleriCek\(0\), \{ id: YENILE_UYARISI, offline: UNREACHABLE_TEXT \}\);/);
  assert.doesNotMatch(board.slice(board.indexOf("async function pullOrders"), board.indexOf("function useManualPull")), /toast\./);
  const actions = read("src/server/actions/karaoke.ts");
  const sync = actions.slice(actions.indexOf("export async function syncKaraokeNow"));
  assert.match(sync, /const me = (?:adminActor\()?await requireCan\("kayit\.yaz"(?:, "\w+")?\)\)?;/);
  assert.match(sync, /throw new UserError\(me\.role === "admin" \? \(karaokeErrorDilli\(r\.error\) \?\? r\.error\) : "laffogato\.net'e ulaşılamadı; sorun sürerse yöneticiye haber verin\."\)/);
  assert.doesNotMatch(sync.slice(0, sync.indexOf("\n}\n")), /throw new UserError\("laffogato\.net bağlantısı kurulmamış \(KARAOKE_SYNC_SECRET\)"\)/);
});

test("karaoke şeridi (SB-03): kabuk şerit kadar iner; zil, çekmece, arama paleti ve İçeriğe geç şeridin altında kalmaz", () => {
  // Şerit sabit ve z-70; yüksekliği ölçülüp kökte --alarm-h olur, şerit kalkınca silinir
  const alerts = read("src/components/panel/live/alert-center.tsx");
  const banner = alerts.match(/<div role="alert" ref=\{reserveAlarmSpace\} className="([^"]+)"/)?.[1] ?? "";
  assert.match(banner, /\bfixed\b/);
  const bannerZ = Number(banner.match(/\bz-\[(\d+)\]/)?.[1]);
  assert.equal(bannerZ, 70);
  assert.match(alerts, /root\.style\.setProperty\("--alarm-h", `\$\{el\.offsetHeight\}px`\)/);
  assert.match(alerts, /root\.style\.removeProperty\("--alarm-h"\)/);

  const css = read("src/app/globals.css");
  const shell = css.slice(css.indexOf('[data-component="app-shell"] {'), css.indexOf("@media (width >= 64rem)"));
  assert.match(shell, /--mobile-top-h: calc\(3\.5rem \+ var\(--alarm-h\)\);/);
  assert.match(shell, /padding-top: var\(--alarm-h\);/);
  // Baskıda şerit çıkmaz (no-print); boşluğu da ilk sayfada boş bant bırakmaz
  const print = css.slice(css.indexOf("@media print"));
  assert.match(print.slice(0, print.indexOf("\n}\n")), /\[data-component="app-shell"\] \{\s*padding-top: 0;\s*\}/);

  // Telefonun üst çubuğu şeridin altında yapışır. backdrop-blur onu içindeki fixed öğelerin kapsayıcısı yapar ve çubuk
  // zaten --alarm-h'de durur: içindeki hiçbir öğe --mobile-top-h'yi (şeridi de sayar) kullanmaz, şerit iki kez sayılırdı
  // (zilin listesi 390 px'te ekranın altından taşıyordu)
  const sidebar = read("src/components/panel/sidebar.tsx");
  const header = sidebar.slice(sidebar.indexOf('<header className="no-print sticky'), sidebar.indexOf("</header>", sidebar.indexOf('<header className="no-print sticky')));
  assert.match(header, /^<header className="no-print sticky top-\(--alarm-h\) [^"]*backdrop-blur/);
  // Zil açıkken üst çubuk sayfanın yüzen düğmelerinin (Fab, z-30) üstüne çıkar, çekmecenin perdesinin (z-40) altında kalır
  const fabZ = Number(read("src/components/ui/fab.tsx").match(/"no-print fixed [^"]*\bz-(\d+)\b/)?.[1]);
  const barZ = Number(header.match(/has-\[\[data-component=notification-dropdown\]\[data-open\]\]:z-\[(\d+)\]/)?.[1]);
  assert.ok(barZ > fabZ && barZ < 40, `${barZ} / ${fabZ}`);
  assert.match(header, /<NotificationMenu [^>]*variant="bar"/);
  assert.doesNotMatch(header, /--mobile-top-h|\bfixed\b/);
  const menu = read("src/components/panel/notifications.tsx");
  assert.doesNotMatch(menu, /--mobile-top-h/);
  // Zilin kökü üst çubukta konumlanmaz: açılan pencere (absolute) üst çubuğa göre yerleşir, çubuğun hemen altında açılır
  assert.match(menu, /className=\{cn\("relative inline-flex shrink-0 font-sans", variant === "bar" && "max-lg:static"\)\}/);
  assert.match(menu, /"absolute top-\[calc\(100%\+0\.5rem\)\] z-\[100\] flex max-h-\[/);
  const bar = menu.slice(menu.indexOf('variant === "bar" &&\n'), menu.indexOf("\n", menu.indexOf('variant === "bar" &&\n') + 22));
  assert.doesNotMatch(bar, /\bfixed\b/);
  // Yüksekliği şerit, üst çubuk ve alt menü arasına sığar
  assert.match(bar, /max-lg:max-h-\[calc\(100dvh-5rem-var\(--mobile-nav-h,0px\)-var\(--alarm-h,0px\)\)\]/);
  // Menü çekmecesi şeridin altından başlar
  assert.match(sidebar, /className="fixed top-\(--alarm-h\) bottom-0 left-0 z-50 /);

  // Masaüstünde zilin penceresi kenar çubuğundan şeridin bulunduğu yere taşar: zil açıkken kenar çubuğu şeridin üstüne çıkar
  assert.match(menu, /data-component="notification-dropdown"\s+data-open=\{open \|\| undefined\}/);
  // Kenar çubuğu (AsilPOS kiti) yüzen kart: şeridin altından 12px boşlukla başlar
  const raised = Number(sidebar.match(/<div className="no-print fixed top-\[calc\(var\(--alarm-h\)\+0\.75rem\)\] bottom-3 left-3 z-30 [^"]*has-\[\[data-component=notification-dropdown\]\[data-open\]\]:z-\[(\d+)\]/)?.[1]);
  assert.ok(raised > bannerZ, String(raised));

  // Arama paleti (z-61) ve İçeriğe geç şeridin altından başlar
  const palette = read("src/components/panel/command-palette.tsx");
  const frame = palette.match(/<div className="(pointer-events-none fixed inset-0 z-\[61\][^"]*)"/)?.[1] ?? "";
  assert.match(frame, /(?:^| )pt-\[calc\(0\.75rem\+var\(--alarm-h\)\)\]/);
  assert.match(frame, /sm:pt-\[calc\(12dvh\+var\(--alarm-h\)\)\]/);
  assert.match(palette, /sm:max-h-\[min\(38rem,calc\(76dvh-var\(--alarm-h\)\)\)\]/);
  assert.match(read("src/app/panel/layout.tsx"), /focus:fixed focus:top-\[calc\(var\(--alarm-h\)\+0\.75rem\)\]/);
});

// ---------------------------------------------------------------- 13 Kasım denetimi, P10 (arayüz)

test("sayı eki (UI-06, UI-X1): okunuşun son sözcüğüne göre; yüzde, ondalık, binlik ve yuvarlanmış sayı", () => {
  const cases: [string, string][] = [
    [numPossessive(13), "13'ü"],
    [numPossessive(10), "10'u"],
    [numPossessive(6), "6'sı"],
    [numPossessive(3), "3'ü"],
    [numPossessive(12), "12'si"],
    [`%${numPossessive(30)}`, "%30'u"],
    [`%${numPossessive(40)}`, "%40'ı"],
    [`%${numPossessive(20)}`, "%20'si"],
    [`%${numPossessive(9)}`, "%9'u"],
    // Ondalıkta virgülden sonrası okunur: "yirmi virgül yetmiş beşi"
    [numPossessive(2.5, 1), "2,5'i"],
    [`%${numPossessive(20.75, 2)}`, "%20,75'i"],
    [`%${numPossessive(15.6, 2)}`, "%15,6'sı"],
    [`%${numPossessive(20.5, 0)}`, "%21'i"],
    // Ek yazılan (yuvarlanmış) sayıya göre
    [numPossessive(12.96), "13'ü"],
    [numPossessive(1_000), "1.000'i"],
    [numPossessive(2_000_000), "2.000.000'u"],
    [numPossessive(-3), "-3'ü"],
  ];
  for (const [got, want] of cases) assert.equal(got, want);
});

test("ÖKC Z'sinin K5 uyarısı (UI-X1): 'günlük toplamın %30'u', '%20'si'", () => {
  const fig = (vatTotal: number): OkcFigures => ({ zNo: "0123", receipts: 50, total: 10_000, vatTotal, groups: [], cash: 4_000, card: 6_000, mealCard: null, other: null });
  const k5 = (vat: number) => okcChecks(fig(vat), { prev: { z: null, cum: null } }, ANA_PARA_BICIMI).checks.find((c) => c.key === "k5")?.text ?? "";
  assert.match(k5(3_000), /^Toplam KDV günlük toplamın %30'u; %1–%17 olmalı\./);
  assert.match(k5(2_000), /günlük toplamın %20'si;/);
});

test("sabit sayı eki kalmadı (UI-06): sayı, yüzde ya da gün sayısından sonra ek okunuşa göre (numPossessive)", () => {
  // `${num(…)}'i`, `${t.listPeriod.days}'i`, `${pct(…)}'i` gibi kalıplar 13'i, %30'i, %20'i yazıyordu
  const fixed = /\$\{[^}]*(?:num\(|pct\(|pctOf\(|\.days|\.length)[^}]*\}'(?:i|ı|u|ü|si|sı|su|sü)\b/;
  const files = walk("src").filter((f) => /\.tsx?$/.test(f));
  assert.ok(files.length > 300, String(files.length));
  for (const f of files) assert.doesNotMatch(read(f), fixed, f);
  assert.match(read("src/app/panel/page.tsx"), /gününün \$\{dil === "tr" \? numPossessive\(t\.listPeriod\.days\) : num\(t\.listPeriod\.days\)\}\)/);
  const breakdowns = read("src/app/panel/dashboard-breakdowns.ts");
  assert.match(breakdowns, /satışının %\$\{dil === "tr" \? numPossessive\(o\.share \* 100\) : num\(o\.share \* 100\)\}/);
  assert.match(breakdowns, /gününün \$\{dil === "tr" \? numPossessive\(t\.listPeriod\.days\) : num\(t\.listPeriod\.days\)\}\)/);
  // Ek yardımcısı tek yerde: fiyat ekranları da oradan alır
  assert.doesNotMatch(read("src/lib/prices/bulk.ts"), /numPossessive/);
});

test("bildirim metinleri (UI-07): 'ödenmemişe döndü', adsız sayaç 'Rezervasyonsuz oturum'", () => {
  for (const f of walk("src").filter((x) => /\.tsx?$/.test(x))) assert.doesNotMatch(read(f), /yeniden ödenmedi/, f);
  assert.match(read("src/app/panel/hatirlaticilar/payment-ui.tsx"), /"Fatura ödenmemişe döndü"/);
  assert.match(read("src/app/panel/hatirlaticilar/recent-paid.tsx"), /title: `\$\{e\.title\} faturası ödenmemişe döndü`/);
  assert.equal(sessionName({ customerName: null, source: "panel" }), "Rezervasyonsuz oturum");
  assert.equal(sessionName({ customerName: null, source: "site" }), "İsimsiz rezervasyon");
  assert.equal(sessionName({ customerName: "Doğum günü", source: "panel" }), "Doğum günü");
  // Karaoke ekranı aynı adı kullanır: "Rezervasyonsuz oturum bitirildi", "… şimdi bitirilsin mi?"
  const board = read("src/app/panel/karaoke/karaoke-board.tsx");
  assert.match(board, /const nameOf = sessionName;/);
  assert.match(board, /`\$\{nameOf\(s\)\} bitirildi`/);
});

test("çift kayıt (UI-01, UI-03): kısayollar kaydın kilidine uyar, yeni kayıt istemci anahtarıyla gider", () => {
  // Zayi: miktar alanındaki Enter düğmenin kilidini atlıyordu. Bayrak aynı karedeki ikinci olayı da tutar
  const waste = read("src/app/panel/zayi/waste-board.tsx");
  const submit = waste.slice(waste.indexOf("  function submit() {"), waste.indexOf("  function askDelete() {"));
  assert.match(submit, /^ {2}function submit\(\) \{\n(?: {4}\/\/.*\n)* {4}if \(sending\.current \|\| pending\) return;/);
  assert.match(submit, /sending\.current = true;\n {4}start\(async \(\) => \{\n {6}try \{/);
  assert.match(submit, /\} finally \{\n {8}sending\.current = false;/);
  assert.match(submit, /addWasteEntry\(\{ \.\.\.input, clientKey \}\)/);
  assert.match(waste, /onKeyDown=\{\(e\) => \{\n\s+if \(e\.key === "Enter"\) submit\(\);/);
  // Fatura: not alanındaki Ctrl+Enter ve formun Enter'ı save()'i çağırır; save kilitliyken dönmez
  const dialog = read("src/app/panel/faturalar/invoice-dialog.tsx");
  const save = dialog.slice(dialog.indexOf("  async function save("), dialog.indexOf("  function onSubmit("));
  assert.match(save, /^ {2}async function save\(again: boolean, keep = false, sameNoOk = false\) \{\n {4}if \(saving\.current\) return;/);
  assert.match(save, /saving\.current = true;\n {4}setBusy\(true\);/);
  assert.match(save, /\} finally \{\n {6}saving\.current = false;/);
  assert.match(save, /clientKey: invoice \? null : clientKey,\n {8}sameNoOk,/);
  assert.match(save, /if \(res\.data\.duplicate\) return setTwin\(\{ found: res\.data\.duplicate, again \}\);\n {4}if \(!invoice\) setClientKey\(crypto\.randomUUID\(\)\);/);
  assert.match(dialog, /confirmLabel="Yine de ekle"/);
  // Bulgu: Ayrıntı alanındaki Ctrl+Enter
  const finding = read("src/app/panel/tutarlilik/consistency-client.tsx");
  const add = finding.slice(finding.indexOf("function FindingDialog("));
  assert.match(add, /async function submit\(e\?: FormEvent\) \{\n {4}e\?\.preventDefault\(\);\n {4}if \(saving\.current\) return;/);
  assert.match(add, /saveFinding\(\{ id: item\?\.id \?\? null, section, title, detail, clientKey: item \? null : clientKey \}\)/);
});

test("çekmece (UI-04): adres değişince açıldığı yol unutulur; o sayfaya dönünce kendiliğinden açılmaz", () => {
  const sidebar = read("src/components/panel/sidebar.tsx");
  assert.match(
    sidebar,
    /const \[openFor, setOpenFor\] = useState<string \| null>\(null\);\n {2}if \(openFor !== null && openFor !== pathname\) setOpenFor\(null\);\n {2}const mobileOpen = openFor === pathname;/,
  );
});

test("kasa formu (UI-05): e-posta kapalıyken ya da gönderim kurulmamışken 'e-posta gider' demez", () => {
  const form = read("src/app/panel/kasa/cash-form.tsx");
  assert.match(form, /const sendHint = recipients \? "Gönderince yöneticiye e-posta gider" : "E-posta kapalı; gönderdikten sonra WhatsApp ile paylaşın";/);
  // Sonuç kartının açıklaması yalnız bu (tarih gün düğmesinde; telefonda iki satır yer kazanılır)
  assert.match(form, /\n\s+: sendHint\n/);
  assert.doesNotMatch(form, /`\$\{longDateTR\(date\)\} · gönderince yöneticiye e-posta gider`/);
  const page = read("src/app/panel/kasa/page.tsx");
  assert.match(page, /if \(!settings\.emailEnabled \|\| !isEmailConfigured\(\)\) return 0;/);
  assert.match(page, /const mailTo = showForm \? await cashMailTo\(settings, view\.till\) : 0;/);
  // P12: cihazsız şubede (Türkiye cihazları yok) metin fotoğraf ve Pavo istemez; e-posta bilgisi yine mailTo'dan
  assert.match(page, /<InfoTip text=\{more\(mailTo > 0, cihazsiz\)\}/);
  assert.match(page, /const cihazsiz = tek !== undefined && !turkiyeCihaziOf\(tek\.country\);/);
});

test("Yardım çapaları (UI-08): bölüm boşken de kısa 'şu an yok' satırına iner", () => {
  const holds = read("src/app/panel/hammaddeler/page.tsx");
  assert.match(holds, /<PriceHolds pending=\{holdViews\} recent=\{recentHolds\} \/>\n\s+\) : \(\n\s+<AnchorNote id=\{HOLDS_ANCHOR\}/);
  assert.match(read("src/app/panel/urunler/page.tsx"), /\/> : \(\n(?:\s+\/\/.*\n)?\s+<AnchorNote id="zamlar"/);
  const paid = read("src/app/panel/hatirlaticilar/recent-paid.tsx");
  assert.match(paid, /if \(!shown\.length\)\n\s+return \(\n\s+<>\n\s+<AnchorNote id="son-odenenler"/);
  assert.match(read("src/app/panel/hatirlaticilar/reminders-client.tsx"), /\n\s+<RecentPaidList items=\{recentPaid\} \/>\n/);
  // Yardım'ın üç bağlantısı bu kimliklere gider
  const help = read("src/app/panel/yardim/page.tsx");
  for (const href of ["/panel/hammaddeler#fiyat-onayi", "/panel/hatirlaticilar#son-odenenler", "/panel/urunler#zamlar"]) assert.ok(help.includes(`href: "${href}"`), href);
  const note = read("src/components/panel/anchor-note.tsx");
  assert.match(note, /if \(window\.location\.hash !== `#\$\{id\}`\) return;/);
});
