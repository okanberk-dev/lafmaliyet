// Kapalı ayda bekleyen Paraşüt değişikliğinin notundaki söz (docs/DONEM-KAPANISI.md §2, src/server/parasut/pending-note.ts):
// yeni söz öncekinin yerine yazılır; sahip öncekinin başını sildiyse panelin yazdığından kalan kesik parça da çıkar,
// sahibin yazdığı kalır. Veritabanlı akış: tests/parasut-esitleme-db.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { CHANGE_APPLIED, CHANGE_LEADS, CHANGE_TAIL, pendingLead, pendingPeriod, pendingSpan, putChange, settleNote } from "../src/server/parasut/pending-note";

const PERIOD = pendingPeriod(["Ekim 2026"]);
const OLD_CORE = `(tutar 1.100,00 ₺ → 1.320,00 ₺, KDV 100,00 ₺ → 120,00 ₺); ${PERIOD}`;
const OLD = `${CHANGE_LEADS.changed} ${OLD_CORE}${CHANGE_TAIL}`;
const NEW = `${CHANGE_LEADS.changed} (tutar 1.100,00 ₺ → 1.540,00 ₺, KDV 100,00 ₺ → 140,00 ₺); ${PERIOD}${CHANGE_TAIL}`;
const OWNER = "Muhasebeciye soruldu";

/** `old` ile başlayan bekleyen sözün başından `cut` karakter silinmiş hâli */
const cutHead = (cut: number, old = OLD) => old.slice(cut);

test("pendingPeriod: tek ay ve birden çok ay", () => {
  assert.equal(PERIOD, "Ekim 2026 dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor");
  assert.equal(pendingPeriod(["Ekim 2026", "Kasım 2026"]), "Ekim 2026 ve Kasım 2026 dönemleri kapalı olduğu için Paraşüt'teki değişiklik bekliyor");
});

test("tam (kesilmemiş) eski söz bugünkü gibi yenisiyle değişir", () => {
  assert.equal(putChange(OLD, NEW), NEW);
  assert.equal(putChange(`${OWNER} · ${OLD}`, NEW), `${OWNER} · ${NEW}`);
  assert.equal(putChange(`${OWNER} · ${OLD} · sonra yazılan`, NEW), `${OWNER} · sonra yazılan · ${NEW}`);
});

test("sözü olmayan not bayt bayt aynı kalır, yeni söz sona eklenir", () => {
  assert.equal(putChange(null, NEW), NEW);
  assert.equal(putChange(OWNER, NEW), `${OWNER} · ${NEW}`);
  // Sahibin yazdığı, panelin sözüne benzese de (sonunda "ne yapılacağı" yok) bekleyen söz sayılmaz
  const lookalike = `(tutar 1 → 2); ${PERIOD}`;
  assert.equal(putChange(lookalike, NEW), `${lookalike} · ${NEW}`);
  assert.equal(putChange(`${OWNER} · ${lookalike}`, NEW), `${OWNER} · ${lookalike} · ${NEW}`);
});

test("başı tam nereden geldiği sözünden silinmiş eski söz kalmaz", () => {
  const broken = cutHead(CHANGE_LEADS.changed.length + 1); // "(tutar …"
  assert.ok(broken.startsWith("(tutar"));
  assert.equal(pendingLead(broken), null, "başı silinmiş");
  assert.equal(putChange(broken, NEW), NEW);
  assert.equal(putChange(`${OWNER} · ${broken}`, NEW), `${OWNER} · ${NEW}`);
  // Boşluğu kalmış
  assert.equal(putChange(`${OWNER} · ${cutHead(CHANGE_LEADS.changed.length)}`, NEW), `${OWNER} · ${NEW}`);
  // Sonra yazılan sahibin
  assert.equal(putChange(`${OWNER} · ${broken} · sonra yazılan`, NEW), `${OWNER} · sonra yazılan · ${NEW}`);
});

test("her türlü değişenle (tarih, KDV hariç, iskonto, kalemler) başı silinmiş eski söz kalmaz", () => {
  for (const values of ["tarih 30.10.2026 → 02.11.2026", "KDV hariç 1.000,00 ₺ → 1.100,00 ₺", "iskonto 0,00 ₺ → 10,00 ₺", "kalemler: çıkan Süt (1 L) 10 Adet × 100,00 ₺ %10 KDV"]) {
    const broken = `(${values}); ${PERIOD}${CHANGE_TAIL}`;
    assert.equal(putChange(`${OWNER} · ${broken}`, NEW), `${OWNER} · ${NEW}`, values);
  }
});

test("başı nereden geldiği sözünün içinden (harf ortasından) silinmiş eski söz kalmaz", () => {
  for (const lead of Object.values(CHANGE_LEADS)) {
    const old = `${lead} ${OLD_CORE}${CHANGE_TAIL}`;
    for (let cut = 1; cut < lead.length; cut++) {
      assert.equal(putChange(`${OWNER} · ${old.slice(cut)}`, NEW), `${OWNER} · ${NEW}`, old.slice(cut, cut + 20));
    }
  }
});

test("başı değişenlerden sonrasına (kapalı dönem sözüne) dek silinmiş eski söz kalmaz", () => {
  const from = OLD.indexOf("); ");
  for (let cut = from; cut <= OLD.indexOf("Paraşüt'teki değişiklik bekliyor"); cut++) {
    assert.equal(putChange(`${OWNER} · ${OLD.slice(cut)}`, NEW), `${OWNER} · ${NEW}`, OLD.slice(cut, cut + 20));
  }
  // İki aylı dönem sözünün her harfinden
  const two = `${CHANGE_LEADS.changed} (tarih 30.10.2026 → 02.11.2026); ${pendingPeriod(["Ekim 2026", "Kasım 2026"])}${CHANGE_TAIL}`;
  for (let cut = two.indexOf("); "); cut <= two.indexOf("Paraşüt'teki değişiklik bekliyor"); cut++) {
    assert.equal(putChange(`${OWNER} · ${two.slice(cut)}`, NEW), `${OWNER} · ${NEW}`, two.slice(cut, cut + 20));
  }
});

test("değişenlerin (parantezin) içinden kesilmiş söz bugünkü gibi kalır: değerler sahibin yazdığından ayrılamaz", () => {
  const broken = cutHead(OLD.indexOf("1.100"));
  const kept = broken.slice(0, broken.length - CHANGE_TAIL.length);
  assert.equal(putChange(`${OWNER} · ${broken}`, NEW), `${OWNER} · ${kept} · ${NEW}`);
});

test("sahibin yazdığı, sözün kuyruğuna benzese de kalır", () => {
  // Başı sahibin kendi sözüyle değiştirilmiş (aynı parçada): yalnız "ne yapılacağı" çıkar
  const replaced = OLD.replace(CHANGE_LEADS.changed, "Muhasebeci bakacak");
  assert.equal(putChange(replaced, NEW), `${replaced.slice(0, -CHANGE_TAIL.length)} · ${NEW}`);
  // Parantezin önünde kalan nereden geldiği sözünün sonuna benzese de önünde sahibin sözü var
  const prefixed = `Not: değişti ${OLD_CORE}${CHANGE_TAIL}`;
  assert.equal(putChange(prefixed, NEW), `${prefixed.slice(0, -CHANGE_TAIL.length)} · ${NEW}`);
  // Sahip kapalı dönem sözünün önüne kendi sözünü yazmış
  const own = `Kontrol: ${PERIOD}${CHANGE_TAIL}`;
  assert.equal(putChange(own, NEW), `Kontrol: ${PERIOD} · ${NEW}`);
  // Sahip ay adını değiştirmiş (panelin yazdığı ay adı değil)
  const month = `Ekimde ${PERIOD.slice("Ekim 2026 ".length)}${CHANGE_TAIL}`;
  assert.equal(putChange(month, NEW), `${month.slice(0, -CHANGE_TAIL.length)} · ${NEW}`);
  // Sahip başı silip parantezli kendi sözünü yazmış: panelin değişenleriyle açılmıyor
  const paren = `(önemli) ${cutHead(CHANGE_LEADS.changed.length + 1)}`;
  assert.equal(putChange(`${OWNER} · ${paren}`, NEW), `${OWNER} · ${paren.slice(0, -CHANGE_TAIL.length)} · ${NEW}`);
  // Sahip ay adının önüne sayılı kendi sözünü yazmış
  const digits = `Not 2026 ${PERIOD}${CHANGE_TAIL}`;
  assert.equal(putChange(digits, NEW), `Not 2026 ${PERIOD} · ${NEW}`);
  // Satır sonuyla yazılmış
  const lined = `Muhasebeci\n${cutHead(CHANGE_LEADS.changed.length + 1)}`;
  assert.equal(putChange(lined, NEW), `${lined.slice(0, -CHANGE_TAIL.length)} · ${NEW}`);
  // Sahibin ayrı parçada yazdığı, panelin sözüne benzeyen metin kalır; kesik parça çıkar
  const twin = `(tutar 1 → 2); ${PERIOD}`;
  assert.equal(putChange(`${twin} · ${cutHead(CHANGE_LEADS.changed.length + 1)}`, NEW), `${twin} · ${NEW}`);
});

test("kesik parça son sonuçlanmış sözden önceye taşmaz", () => {
  const settled = settleNote(OLD, CHANGE_APPLIED);
  assert.equal(settled, `${CHANGE_LEADS.changed}; ${PERIOD} · ${CHANGE_APPLIED}`);
  const note = `${settled} · ${OWNER} · ${cutHead(CHANGE_LEADS.changed.length + 1)}`;
  assert.equal(putChange(note, NEW), `${settled} · ${OWNER} · ${NEW}`);
  // Önceki (sonuçlanmamış, sonu elle silinmemiş) bekleyen sözden önceye de taşmaz: o bugünkü gibi kalır
  const older = `${CHANGE_LEADS.linked} (tarih 01.10.2026 → 02.10.2026); ${PERIOD}`;
  assert.equal(putChange(`${older} · ${cutHead(CHANGE_LEADS.changed.length + 1)}`, NEW), `${older} · ${NEW}`);
  const olderGlued = `${older}${cutHead(CHANGE_LEADS.changed.length + 1)}`;
  assert.equal(pendingSpan(olderGlued)?.cut, null);
  // Kesik parça sonuçlanmış söze yapışıksa (ayraç yok) dokunulmaz: yalnız "ne yapılacağı" çıkar
  const glued = `${settled}${cutHead(CHANGE_LEADS.changed.length + 1)}`;
  assert.equal(pendingSpan(glued)?.cut, null);
  assert.equal(putChange(glued, NEW), `${glued.slice(0, -CHANGE_TAIL.length)} · ${NEW}`);
});

test("sonuçlanma bugünkü gibi: başı silinmiş sözde yalnız \"ne yapılacağı\" çıkar", () => {
  const broken = `${OWNER} · ${cutHead(CHANGE_LEADS.changed.length + 1)}`;
  assert.equal(settleNote(broken, CHANGE_APPLIED), `${broken.slice(0, -CHANGE_TAIL.length)} · ${CHANGE_APPLIED}`);
  assert.equal(settleNote(`${OWNER} · ${OLD}`, CHANGE_APPLIED), `${OWNER} · ${CHANGE_LEADS.changed}; ${PERIOD} · ${CHANGE_APPLIED}`);
});
