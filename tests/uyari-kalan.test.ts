// Kodsuz uyarı yeniden çoğalmasın (docs/UYARILAR.md): kaynak taraması (tests/helpers/uyari-tarama.ts) kalan listesiyle
// (tests/uyari-kalan.ts) karşılaştırılır; liste yalnız kısalır. attempt()'in kodlu cümlesi kasaya giden yanıtlara karışmaz.
// Çalıştırma: npx tsx --test tests/uyari-kalan.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { uyariOku } from "../src/lib/uyari/cumle";

import { tsDosyalari } from "./helpers/dil-katalog";
import { dosyayiTara, KURALLAR, uyariTaramasi } from "./helpers/uyari-tarama";
import { KALAN } from "./uyari-kalan";

test("tarama: her kural kendi örneğini yakalar, kodunu taşıyanı ve muaf olanı saymaz", () => {
  const say = (kaynak: string) => dosyayiTara("x.tsx", kaynak);
  const tek = (kaynak: string) => say(kaynak).bulgu;
  // Sabit metinli bildirim
  for (const x of ['toast.error("Kaydedilemedi")', "toast.error(`Kaydedilemedi: ${ad}`)", "toast.error(m.form.olmadi)", "toast.error(olur ? m.a : m.b(3), { id: 1 })"]) assert.deepEqual(tek(x), { bildirim: 1 }, x);
  for (const x of ["toast.error(r.error)", "toast.error(r.error ?? m.genel)", "toast.error(actionErrorText(e))", "toast.success(m.oldu)", "toast(m.x)"]) assert.deepEqual(tek(x), {}, x);
  assert.deepEqual(say('// uyari-kodsuz: form\ntoast.error("Tutar girin");\ntoast.error("Ad girin"); // uyari-kodsuz: form'), { bulgu: {}, muaf: 2 });
  // Yutulan hata
  for (const x of ["try { a() } catch {}", "try { a() } catch (e) { /* olur */ }", "p.catch(() => {})", "p.catch(() => undefined)", "p.catch(() => null)", "p.catch(() => void 0)", "p.catch(() => ({}))", "p.catch(function () {})"]) assert.deepEqual(tek(x), { sessiz: 1 }, x);
  for (const x of ["try { a() } catch (e) { console.error(e) }", "p.catch((e) => bildir(e))", "p.catch(bildir)", "p.catch(() => [])"]) assert.deepEqual(tek(x), {}, x);
  // Kodsuz yanıt
  assert.deepEqual(tek('Response.json({ error: "server_error" }, { status: 500 })'), { yanit: 1 });
  assert.deepEqual(tek('Response.json({ error: "server_error", kod }, { status: 500 })'), {});
  assert.deepEqual(tek('Response.json({ error: "not_found" })'), {});
  // Hatasız hata ekranı
  assert.deepEqual(tek("<ErrorView retry={r} />"), { ekran: 1 });
  assert.deepEqual(tek("<ErrorView error={e} retry={r} />"), {});
  // Söz: metinde sayılır, yorumda sayılmaz
  assert.deepEqual(tek('const a = "Bir şeyler ters gitti"; const b = <p>Something went wrong</p>; const c = `${x} beklenmeyen bir hata`; // ters gitti'), { soz: 3 });
});

test("kodsuz uyarı listesi güncel: artmaz; azalınca liste de küçülür", () => {
  const simdi = uyariTaramasi();
  const sorun: string[] = [];
  for (const kural of [...KURALLAR, "muaf"] as const) {
    const eski = KALAN[kural];
    for (const f of new Set([...Object.keys(eski), ...Object.keys(simdi[kural])])) {
      const [once, sonra] = [eski[f] ?? 0, simdi[kural][f] ?? 0];
      if (sonra > once) sorun.push(kural === "muaf" ? `${f}: ${once} → ${sonra} form muafiyeti; kişi gerçekten hemen düzeltebiliyorsa tests/uyari-kalan.ts › muaf'a yazın` : `${f}: ${kural} ${once} → ${sonra}; yeni uyarıya kod verin (docs/UYARILAR.md, src/lib/uyari/uyari-metin.ts)`);
      if (sonra < once) sorun.push(`${f}: ${kural} ${once} → ${sonra}; listeyi küçültün (tests/uyari-kalan.ts)`);
    }
  }
  assert.deepEqual(sorun, []);
});

test("kasaya giden yanıtlar: attempt()'in kodlu cümlesi oraya karışmaz (kasa cümleyi kalıpla İngilizceye çevirir)", () => {
  // Uçlar ve sunucu modülleri attempt'i çağırmaz; sonucunun `error`ı yalnız panelin ekranına gider
  const disarida = tsDosyalari("src").filter((f) => (f.startsWith("src/app/api/") || f.startsWith("src/server/")) && !f.startsWith("src/server/actions/"));
  assert.ok(disarida.length > 200);
  for (const f of disarida) {
    const kaynak = readFileSync(f, "utf8");
    assert.doesNotMatch(kaynak, /import (?!type)\{[^}]*\battempt\b[^}]*\} from "[^"]*actions\/util"/, f);
    // Eylemleri panelin içinden çağıran yalnız asistandır (sonucu panelin kartında yazar)
    if (/^src\/server\/assistant-(?:ops|reads)\//.test(f)) continue;
    for (const m of kaynak.matchAll(/^import (?!type)[^;]*? from "@\/server\/actions\/([\w-]+)";/gm)) assert.doesNotMatch(readFileSync(`src/server/actions/${m[1]}.ts`, "utf8"), /^"use server";/, `${f}: ${m[1]}`);
  }
  // Kasanın çevirdiği cümlelerin sonunda kod yok
  for (const f of ["src/server/prices/batch.ts", "src/server/prices/branch-write.ts", "src/server/prices/pin.ts", "src/server/asilpos/uzaktan-fiyat.ts", "src/app/api/asilpos/uzaktan/menu/route.ts"]) {
    const kaynak = readFileSync(f, "utf8");
    assert.doesNotMatch(kaynak, /lib\/uyari\/|\(P-\d{3}/, f);
    for (const m of kaynak.matchAll(/"([^"\n]{8,})"/g)) assert.equal(uyariOku(m[1]), null, `${f}: ${m[1]}`);
  }
});
