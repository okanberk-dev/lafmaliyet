// Kontrol listeleri ve personelin şube kilidi (21 Kasım 2026 denetimi #10 = #35; docs/KONTROL-LISTELERI.md › Şubeler):
// şubesine kilitli personel yalnız kendi şubesinin ve bütün şubelerin (şubesiz) listelerini açar, doldurur ve
// fotoğraflarını görür. Listeleme yolları zaten süzüyordu; adresle açılan liste (/panel/kontrol/<id>), yanıt yazımı,
// fotoğraf yüklemesi (POST /api/kontrol/foto) ve fotoğrafın kendisi (/api/foto/<id>) artık kilide bakar. KP-56 kural b:
// kilitsiz personel (şubesiz ya da kafe şubesi pasif) mağaza ve yurt dışı şubesini "Tümü"de de görmez, yazamaz (`gizli`;
// kilit ve gizli şubeler aynı okumadan gelir: src/server/branch-scope.ts › gorunurSubeler).
// Veritabanı tarafı tests/kontrol-listeleri-db.test.ts'te (writeAnswer, checkPhotoTarget, photoRun).
// Çalıştırma: npx tsx --test tests/kontrol-sube-kilidi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { branchLockAllows, OTHER_BRANCH_TEXT, photoAccess } from "../src/lib/checklists";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const tr = (local: string) => new Date(`${local}:00+03:00`);

test("kural: kilitsiz herkes her listeyi; kilitli personel kendi şubesinin ve şubesiz listeleri", () => {
  // Kilit yok (yönetici, şubesiz personel, şubesi pasife alınmış personel)
  assert.equal(branchLockAllows("tuzla", null), true);
  assert.equal(branchLockAllows("marina", undefined), true);
  assert.equal(branchLockAllows(null, null), true);
  // Marina'ya kilitli: Marina'nın ve bütün şubelerin listesi evet, Tuzla'nın Tuvalet çizelgesi hayır
  assert.equal(branchLockAllows("marina", "marina"), true);
  assert.equal(branchLockAllows(null, "marina"), true);
  assert.equal(branchLockAllows("tuzla", "marina"), false);
  assert.match(OTHER_BRANCH_TEXT, /başka şubenin/);
  // Kilitsiz kişinin göremediği şube (KP-56 kural b): kilit yokken de o şubenin listesi kapalı; şubesiz liste açık
  assert.equal(branchLockAllows("nairobi", null, ["nairobi", "izmir"]), false);
  assert.equal(branchLockAllows("tuzla", null, ["nairobi"]), true);
  assert.equal(branchLockAllows(null, null, ["nairobi"]), true);
  assert.equal(branchLockAllows("nairobi", "nairobi", []), true, "kilitli personelde gizli şube yok");
});

test("fotoğraf: kilitli personel başka şubenin listesinin fotoğrafını görmez; şubesiz liste ve yönetici etkilenmez", () => {
  const now = tr("2026-10-22T14:00");
  const run = (branchId: string | null) => ({ date: "2026-10-22", staffAllowed: true, staffSince: null, branchId });
  const staff = { role: "staff" as const, userId: 2, createdBy: 9, now };
  assert.equal(photoAccess({ ...staff, run: run("tuzla"), lock: "marina" }), false);
  assert.equal(photoAccess({ ...staff, run: run("marina"), lock: "marina" }), true);
  assert.equal(photoAccess({ ...staff, run: run(null), lock: "marina" }), true);
  // Kilitsiz personel (şubesi boş) her şubenin fotoğrafını görür; eski çağrı biçimi (şube ve kilit yok) değişmedi
  assert.equal(photoAccess({ ...staff, run: run("tuzla"), lock: null }), true);
  assert.equal(photoAccess({ ...staff, run: { date: "2026-10-22", staffAllowed: true } }), true);
  // Kilitsiz personel mağaza ve yurt dışı şubesinin fotoğrafını görmez (KP-56 kural b)
  assert.equal(photoAccess({ ...staff, run: run("nairobi"), lock: null, gizli: ["nairobi"] }), false);
  assert.equal(photoAccess({ ...staff, run: run("tuzla"), lock: null, gizli: ["nairobi"] }), true);
  // Yönetici hepsini
  assert.equal(photoAccess({ ...staff, role: "admin", run: run("tuzla"), lock: "marina" }), true);
  // Kilit 7 günlük pencereyi ve "Personel doldurabilir"i gevşetmez
  assert.equal(photoAccess({ ...staff, run: { ...run("marina"), date: "2026-10-15" }, lock: "marina" }), false);
  assert.equal(photoAccess({ ...staff, run: { ...run("marina"), staffAllowed: false }, lock: "marina" }), false);
  // Bağlanmamış fotoğrafı yalnız yükleyen görür (kilit buna dokunmaz)
  assert.equal(photoAccess({ ...staff, createdBy: 2, run: null, lock: "marina" }), true);
});

test("kaynak: doldurma ekranı kilitli personeli başka şubenin, kilitsiz personeli mağazanın listesinden geri gönderir", () => {
  const page = read("src/app/panel/kontrol/[id]/page.tsx");
  assert.match(page, /import \{ gorunurSubeler, selectedBranchRow \} from "@\/server\/branch-scope";/);
  // Bütün şubelerin listesinde kaydın şubesi önce seçilir (şube ayrımı), kilit ve kişinin görebildiği şubeler aynı anda okunur
  assert.match(page, /Promise\.all\(\[checklistRunBranch\(typeof sube === "string" \? sube : null\), gorunurSubeler\(\)\]\)/);
  assert.match(page, /const lock = admin \? null : gorunur\.kilit;/);
  assert.match(page, /const first = await loadRunView\(tid, today, now, runBranch\);/);
  // Şube sorusunun düğmeleri kişinin görebildiği şubelerle (KP-56 kural b; kütüğün tamamıyla değil)
  assert.match(page, /const physical = ortakListeSubeleri\(gorunur\.subeler\);/);
  // Ortak liste kafelerindir: görebildiği kafe olmayan kişi (mağazanın hesabı) geri gönderilir
  assert.match(page, /if \(shared && !physical\.length\) redirect\("\/panel\/kontrol"\);/);
  assert.doesNotMatch(page, /listBranches\(/);
  const guard = page.indexOf('if (!admin && !branchLockAllows(view.template.branchId, lock, gorunur.gizli)) redirect("/panel/kontrol");');
  assert.ok(guard > 0, "şube kilidi denetimi");
  // Hiçbir şey çizilmeden ve dünün kaydına bakılmadan önce
  assert.ok(guard < page.indexOf("nowBusinessMinute(now) < ANSWER_GRACE_MIN"));
  assert.ok(guard < page.indexOf("<RunForm"));
});

test("kaynak: yazım ve fotoğraf hedefi kilidi her çağrıda alır; veritabanı katmanı reddeder; fotoğraf kuralı kilide bakar", () => {
  const data = read("src/server/data/checklists.ts");
  const write = data.slice(data.indexOf("export async function writeChecklistAnswer("), data.indexOf("export async function checkPhotoTarget("));
  assert.match(write, /const g = await gorunurSubeler\(\);[\s\S]*return store\.writeAnswer\(getDb\(\), \{ \.\.\.adminActor\(me\), lock: g\.kilit, gizli: g\.gizli, kapsam: me, runBranch: await runBranchPick\(branch, g\) \}/);
  const target = data.slice(data.indexOf("export async function checkPhotoTarget("), data.indexOf("export async function logAnswerActivity("));
  assert.match(target, /const g = await gorunurSubeler\(\);[\s\S]*return store\.checkPhotoTarget\(getDb\(\), \{ \.\.\.adminActor\(me\), lock: g\.kilit, gizli: g\.gizli, kapsam: me, runBranch: await runBranchPick\(branch, g\) \}/);
  // Bütün şubelerin listesinde kaydın şubesi: göremediği şubeye yazım reddedilir, sonra formun kuralı görebildiği şubelerle
  const pick = data.slice(data.indexOf("async function runBranchPick("), data.indexOf("export async function checklistRunBranch("));
  assert.ok(pick.indexOf('gorunmeyenSubeRet(g, raw, "yazim")') > 0 && pick.indexOf('gorunmeyenSubeRet(g, raw, "yazim")') < pick.indexOf("pickFormBranch("), "gizli şube önce");
  assert.match(pick, /known: g\.subeler, lock: g\.kilit/);
  // Listeleme: "Tümü"nün satırları görebildiği şubelerle, gizli şubelerin listeleri süzülür
  assert.match(data, /physical: ortakListeSubeleri\(g\.subeler\)\.map\(\(b\) => \(\{ id: b\.id, name: b\.name \}\)\), gizli: g\.gizli/);
  assert.doesNotMatch(data, /staffBranchLock|listBranches\(/, "kilit ve kütük gorunurSubeler'den");
  assert.match(data, /const \[run, g\] = await Promise\.all\(\[store\.photoRun\(getDb\(\), photo\.id\), gorunurSubeler\(\)\]\);/);
  assert.match(data, /photoAccess\(\{ role: adminLevel\(me\.role\), userId: me\.id, createdBy: photo\.createdBy, run, lock: g\.kilit, gizli: g\.gizli, kapsam: me, now: new Date\(\) \}\)/);

  const store = read("src/server/checklists/store.ts");
  const guard = 'if (me.role !== "admin" && !branchLockAllows(tpl.branchId, me.lock, me.gizli)) throw new ChecklistError(OTHER_BRANCH_TEXT, 403);';
  const answer = store.slice(store.indexOf("export async function writeAnswer("), store.indexOf("export async function checkPhotoTarget("));
  // Kayıt açılmadan (anlık görüntü yazılmadan) önce
  assert.ok(answer.includes(guard) && answer.indexOf(guard) < answer.indexOf("insert(s.checklistRuns)"));
  const photo = store.slice(store.indexOf("export async function checkPhotoTarget("), store.indexOf("export async function photoRun("));
  assert.ok(photo.includes('if (me.role !== "admin" && !branchLockAllows(t.branchId, me.lock, me.gizli)) throw new ChecklistError(OTHER_BRANCH_TEXT, 403);'), "fotoğraf hedefi kilide ve gizli şubeye bakar");
  // Günün ve geçmişin listeleri gizli şubenin şubeli listesini süzer
  assert.equal((store.match(/&& gorunurSablon\(t, ctx\)\)/g) ?? []).length, 2, "loadChecklistDays ve loadHistory");
  // Fotoğrafın şubesi kaydın şubesi (bütün şubelerin listesinde fotoğrafın çekildiği şube; şube ayrımı)
  assert.match(store, /staffSince: s\.checklistTemplates\.staffSince,\s*branchId: s\.checklistRuns\.branchId,/);

  // Her iki giriş yolu da bu sarmalayıcılardan geçer (eylem ve fotoğraf yolu)
  assert.match(read("src/server/actions/checklists.ts"), /r = await writeChecklistAnswer\(me, op, now, zYanitKarti\.parse\(kart\)\);/);
  const route = read("src/app/api/kontrol/foto/route.ts");
  assert.match(route, /await checkPhotoTarget\(me, target, now\);/);
  assert.match(route, /r = await writeChecklistAnswer\(me, \{ op: "photo", photoId, \.\.\.target \}, now\);/);
});
