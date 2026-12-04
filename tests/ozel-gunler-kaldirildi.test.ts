// Özel günler bölümü kaldırıldı (L5, 4 Aralık 2026; docs/OZEL-GUNLER.md). Menüde (kenar çubuğu, komut paleti, alt menü,
// başlıklar) ve yetki tablosunda yok; ⌘K'da "kafe kapalı" Kasa raporu'nu bulur. Eski adres (/panel/ozel-gunler, alt
// adresleri) 404 yerine Kasa raporu'nun kapalı günler bölümüne (#kapali-gunler) yönlenir: proxy oturumdan önce her rolde,
// sayfa da (yedek). Hiçbir veri silinmez: special_days tablosu ve okuyucular (asistan, zil) kalır, göç yok.
// Çalıştırma: npx tsx --test tests/ozel-gunler-kaldirildi.test.ts

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { NextRequest } from "next/server";

import { BOTTOM_NAV, mobileTitleFor, NAV_FOOTER, NAV_GROUPS, NAV_TREE } from "../src/components/panel/nav";
import { ROLE_ORDER, type Role } from "../src/lib/constants";
import { canOpen, retiredRedirect, ROLE_PERMISSIONS, STAFF_PATHS } from "../src/lib/roles";
import { proxy } from "../src/proxy";
import { SESSION_COOKIE, signSession } from "../src/server/auth/session";
import * as schema from "../src/server/db/schema";

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), "utf8");
const TARGET = "/panel/kasa#kapali-gunler";
const HOST = "http://localhost:3000";

test("eski adres: /panel/ozel-gunler ve alt adresleri Kasa raporu'nun kapalı günlerine; yol parçası sınırında", () => {
  for (const p of ["/panel/ozel-gunler", "/panel/ozel-gunler/", "/panel/ozel-gunler/x"]) assert.equal(retiredRedirect(p), TARGET, p);
  for (const p of ["/panel/ozel-gunlerim", "/panel/kasa", "/ozel-gunler"]) assert.equal(retiredRedirect(p), null, p);
  // Hedefi her rol açar (muhasebeci kartı görmez, sayfa açılır)
  for (const r of ROLE_ORDER) assert.equal(canOpen(r, "/panel/kasa"), true, r);
  // Sayfa da aynı yere yönlenir (proxy'den geçmeyen istek için yedek)
  assert.match(read("src/app/panel/ozel-gunler/page.tsx"), /import \{ redirect \} from "next\/navigation";[\s\S]*redirect\("\/panel\/kasa#kapali-gunler"\);/);
  assert.deepEqual(readdirSync(join(root, "src/app/panel/ozel-gunler")), ["page.tsx"]);
});

test("proxy: oturumdan önce, her rolde ve oturumsuz", async () => {
  const req = async (role: Role | null, path: string) => {
    const cookie = role ? `${SESSION_COOKIE}=${await signSession({ sub: "11", name: "Deneme", role, sv: 1 })}` : "";
    return proxy(new NextRequest(`${HOST}${path}`, { headers: cookie ? { cookie } : {} }));
  };
  for (const p of ["/panel/ozel-gunler", "/panel/ozel-gunler?x=1"]) {
    for (const r of [...ROLE_ORDER, null]) assert.equal((await req(r, p)).headers.get("location"), `${HOST}${TARGET}`, `${r ?? "oturumsuz"} ${p}`);
  }
});

test("menü ve yetki tablosu: Özel günler yok; arama 'kafe kapalı' ile Kasa raporu'nu bulur", () => {
  const items = [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER];
  const hrefs = [
    ...NAV_TREE.flatMap((n) => [n.href, ...(n.children ?? []).map((c) => c.href)]),
    ...items.map((i) => i.href),
    ...ROLE_ORDER.flatMap((r) => BOTTOM_NAV[r].map((i) => i.href)),
  ].filter((h): h is string => Boolean(h));
  for (const h of hrefs) assert.doesNotMatch(h, /^\/panel\/ozel-gunler/, h);
  for (const n of NAV_TREE) assert.ok(n.label !== "Özel günler" && !(n.children ?? []).some((c) => c.label === "Özel günler"), n.id);
  assert.ok(!items.some((i) => i.label === "Özel günler"));
  const kasa = items.find((i) => i.href === "/panel/kasa")!;
  assert.match(kasa.keywords ?? "", /kafe kapalı/);
  assert.equal(items.filter((i) => /kafe kapalı/.test(i.keywords ?? "")).length, 1, "yalnız Kasa raporu");
  assert.equal(mobileTitleFor("/panel/ozel-gunler"), "L'Affogato");
  assert.ok(!(STAFF_PATHS as readonly string[]).includes("/panel/ozel-gunler"));
  assert.ok(!ROLE_PERMISSIONS.some((p) => /^Özel günler/.test(p.label) || (p.paths ?? []).includes("/panel/ozel-gunler")));
  assert.match(ROLE_PERMISSIONS.find((p) => p.paths?.includes("/panel/kasa"))!.label, /dünü “kafe kapalıydı” diye bildirme/);
  assert.match(ROLE_PERMISSIONS.find((p) => /^Kasa raporunu onaysız düzeltme/.test(p.label))!.label, /ileri tarihli kapalı günler/);
});

test("veri silinmedi: tablo şemada, okuyucular ve bağlantıları yeni yerde", () => {
  assert.ok(schema.specialDays, "special_days şemada");
  assert.match(read("src/server/asistan-ses/ek-araclar.ts"), /panelAdresi: "\/panel\/kasa#kapali-gunler"/);
  assert.match(read("src/server/bell/kasa.ts"), /href: verb \? "\/panel\/kasa#kapali-gunler" : "\/panel\/kasa",/);
  // Okuyucular ve yöneticinin eski eylemleri yerinde (DB testleri onları kullanır)
  for (const f of ["src/server/special-days.ts", "src/server/staff-special.ts", "src/server/actions/special-days.ts", "src/lib/ozel-gun.ts"]) assert.ok(existsSync(join(root, f)), f);
  // Yardım: personelin Özel günler maddesi kalktı, kapalı gün maddesi listenin yerini söyler; yöneticinin maddesi var
  const staffHelp = read("src/app/panel/yardim/personel/content.tsx");
  assert.doesNotMatch(staffHelp, /\/panel\/ozel-gunler|id: "ozel-gun"/);
  assert.match(staffHelp, /Kapalı gün bildirimlerim/);
  assert.match(read("src/app/panel/yardim/page.tsx"), /id: "kafe-kapali",[\s\S]{0,600}İleri tarih/);
  // Belge: başında kaldırılma notu
  assert.match(read("docs/OZEL-GUNLER.md").slice(0, 600), /Bölüm kaldırıldı \(4 Aralık 2026, L5\)/);
  assert.match(read("docs/KASA-RAPORU.md"), /^## İleri tarihli kapalı günler$/m);
});
