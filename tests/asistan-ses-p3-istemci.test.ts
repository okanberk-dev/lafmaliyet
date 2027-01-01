// Sesli asistanın iş istekleri tarayıcıdan (src/lib/asistan-ses/is-istemci.ts): iş ucunun gövdesi ve yanıtı, yazılı asistana köprünün
// akışı, ölçüm; kimliği gizli tutan alanlar.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { ISLEM_UCU, kartIste, kopruIste, KOPRU_UCU, olcumGonder } from "../src/lib/asistan-ses/is-istemci";
import { oturumIste, oturumOzeti } from "../src/lib/asistan-ses/istemci";
import { assistantRequest, encodeEvent, type AssistantEvent } from "../src/lib/assistant/protocol";
import { sesKarti } from "./helpers/sahte-ses";

const OTURUM = "a".repeat(24);
const kimlik = { oturum: OTURUM, sube: "dogu" };
const istek = { arac: "urun_tukendi_yap" as const, girdi: { urun: "Latte" }, soz: "latte bitti", onceki: ["ciro kaç"], temiz: true };

function sahteAg(yanit: () => Response | Promise<Response>) {
  const giden: { url: string; govde: Record<string, unknown>; init: RequestInit }[] = [];
  const ag = (async (url: string, init: RequestInit) => {
    giden.push({ url, govde: JSON.parse(String(init.body)), init });
    return yanit();
  }) as unknown as typeof fetch;
  return { ag, giden };
}

describe("iş ucu", () => {
  test("gövde: son söz, bağlam, görüşme ve ekranın şubesi; kart aynen döner", async () => {
    const kart = sesKarti("urun_tukendi_yap");
    const { ag, giden } = sahteAg(() => Response.json({ tur: "kart", kart }));
    assert.deepEqual(await kartIste(ag, istek, kimlik), { tur: "kart", kart });
    assert.equal(giden[0].url, ISLEM_UCU);
    assert.deepEqual(giden[0].govde, { is: "kart", oturum: OTURUM, sube: "dogu", ...istek });
    assert.equal(giden[0].init.credentials, "same-origin");
  });

  test("ret: sunucunun nedeni ekrana; ağ düşerse, bozuk yanıtta ve bozuk kartta hata", async () => {
    const r = await kartIste(sahteAg(() => Response.json({ hata: "Ekranın şubesi değişti." }, { status: 409 })).ag, istek, kimlik);
    assert.deepEqual(r, { tur: "ret", metin: "Ekranın şubesi değişti." });
    await assert.rejects(kartIste(sahteAg(() => Promise.reject(new TypeError("ağ"))).ag, istek, kimlik));
    await assert.rejects(kartIste(sahteAg(() => new Response("<html>", { status: 200 })).ag, istek, kimlik));
    await assert.rejects(kartIste(sahteAg(() => Response.json({ tur: "kart", kart: { id: 1 } })).ag, istek, kimlik));
    await assert.rejects(kartIste(sahteAg(() => new Response("", { status: 500 })).ag, istek, kimlik));
  });

  test("ölçüm: yalnız süre ve hata; düşerse ses çıkarmaz", async () => {
    const { ag, giden } = sahteAg(() => Promise.reject(new TypeError("ağ")));
    await olcumGonder(ag, { ms: 1234.6, hata: false }, OTURUM);
    assert.deepEqual(giden[0].govde, { is: "olcum", oturum: OTURUM, ms: 1235, hata: false });
  });
});

describe("yazılı asistana köprü", () => {
  const akis = (...olaylar: AssistantEvent[]) => () => new Response(olaylar.map(encodeEvent).join(""), { status: 200 });

  test("gövde yazılı asistanın şemasına uyar: kanal ses, son söz ileti, öncekiler geçmiş", async () => {
    const { ag, giden } = sahteAg(akis({ type: "text", text: "Kart hazır." }, { type: "done", reason: "end", left: 3, temiz: true }));
    const y = await kopruIste(ag, { soz: "latte bitti", onceki: ["ciro kaç"], temiz: true }, { oturum: OTURUM, page: { path: "/panel", branch: "dogu" } });
    assert.deepEqual(y, { kart: null, soru: null, metin: "Kart hazır.", hata: null, temiz: true });
    assert.equal(giden[0].url, KOPRU_UCU);
    const p = assistantRequest.parse(giden[0].govde);
    assert.equal(p.kanal, "ses");
    assert.equal(p.oturum, OTURUM);
    assert.equal(p.message, "latte bitti");
    assert.deepEqual(p.history.map((t) => t.role), ["user", "assistant"]);
    assert.equal(p.gecmisTemiz, true);
    assert.equal("takip" in giden[0].govde, false);
  });

  test("dış metin okunduysa işaret gitmez ve yanıt temiz sayılmaz; takip önerileri yanıta karışmaz", async () => {
    const kart = sesKarti("urun_tukendi_yap");
    const { ag, giden } = sahteAg(akis({ type: "text", text: "Hazırladım." }, { type: "card", card: kart }, { type: "done", reason: "end", left: 3 }));
    const y = await kopruIste(ag, { soz: "latte bitti", onceki: [], temiz: false }, { oturum: OTURUM });
    assert.equal("gecmisTemiz" in giden[0].govde, false);
    assert.equal(y.temiz, false);
    assert.equal(y.kart?.id, kart.id);
  });

  test("hata: uç reddederse, akış hata verirse ve yarıda kesilirse nedeni döner; gelen kart yine gösterilir", async () => {
    const r = await kopruIste(sahteAg(() => Response.json({ error: "Bugünkü sesli istek sınırı doldu." }, { status: 429 })).ag, { soz: "x y", onceki: [], temiz: true }, { oturum: OTURUM });
    assert.equal(r.hata, "Bugünkü sesli istek sınırı doldu.");
    const s = await kopruIste(sahteAg(akis({ type: "error", code: "x", message: "Yanıt alınamadı." })).ag, { soz: "x y", onceki: [], temiz: true }, { oturum: OTURUM });
    assert.equal(s.hata, "Yanıt alınamadı.");
    const kart = sesKarti("urun_tukendi_yap");
    const t = await kopruIste(sahteAg(akis({ type: "card", card: kart })).ag, { soz: "x y", onceki: [], temiz: true }, { oturum: OTURUM });
    assert.equal(t.kart?.id, kart.id);
    assert.equal(t.temiz, false);
  });
});

describe("oturum", () => {
  const govde = { signedUrl: "wss://x", kanal: "yazili", kullaniciAdi: "A", enCokSureSn: 600, dinamikDegiskenler: { secret__oturum: "gizli" }, oturumKimligi: OTURUM, belirtec: "gizli" };
  test("ekranın şubesi istekle gider; özet görüşmenin kimliğini, şubesini ve sınırı taşır, belirteci taşımaz", async () => {
    const { ag, giden } = sahteAg(() => Response.json({ ...govde, sube: { id: "dogu", ad: "Doğu" }, tavan: true }));
    const r = await oturumIste(ag, "sesli", "tr", "dogu");
    assert.ok(r.ok);
    assert.deepEqual(giden[0].govde, { kanal: "sesli", sube: "dogu" });
    const o = oturumOzeti(r.yanit);
    assert.deepEqual(o, { kanal: "yazili", enCokSureSn: 600, oturumKimligi: OTURUM, sube: { id: "dogu", ad: "Doğu" }, tavan: true });
    assert.doesNotMatch(JSON.stringify(o), /gizli/);
  });
  test("eski sunucu (şube ve kimlik alanı yok): görüşme açılır, iş araçları kurulmaz", async () => {
    const eski = Object.fromEntries(Object.entries(govde).filter(([k]) => k !== "oturumKimligi"));
    const r = await oturumIste(sahteAg(() => Response.json(eski)).ag, "yazili");
    assert.ok(r.ok);
    assert.deepEqual(oturumOzeti(r.yanit), { kanal: "yazili", enCokSureSn: 600, oturumKimligi: null, sube: null, tavan: false });
  });
});
