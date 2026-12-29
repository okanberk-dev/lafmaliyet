/**
 * Tarayıcı denemelerinin barkod okuyucusu. Gerçek okuyucu sayfayı beklemez: tuşun damgası sayfa takılsa da kendi hızındadır.
 * Playwright'ın `keyboard.type`'ı ise her tuşta sayfanın yanıtını bekler; yüklü makinede iki tuşun arası 100 ms'yi geçer ve panel
 * kodu ikiye böler (docs/BARKOD.md › Tarayıcı denemesi).
 */

interface Cdp {
  send(yontem: string, parametre?: Record<string, unknown>): Promise<unknown>;
}
interface Sayfa {
  context(): { newCDPSession(s: Sayfa): Promise<Cdp> };
}

const ARALIK_MS = 5;
const SONEK = { Enter: { key: "Enter", text: "\r", windowsVirtualKeyCode: 13 }, Tab: { key: "Tab", text: undefined, windowsVirtualKeyCode: 9 } };
type Sonek = keyof typeof SONEK;
const oturumlar = new WeakMap<Sayfa, Promise<Cdp>>();
const cdpOf = (s: Sayfa): Promise<Cdp> => {
  const c = oturumlar.get(s) ?? s.context().newCDPSession(s);
  oturumlar.set(s, c);
  return c;
};

/** Tuş olaylarıyla okutur (DataWedge "Send characters as events", USB ve Bluetooth okuyucu), sonunda Enter ya da Tab */
export async function tuslaOkut(s: Sayfa, kod: string, sonek: Sonek = "Enter"): Promise<void> {
  const cdp = await cdpOf(s);
  const bas = Date.now();
  const tuslar = [...[...kod].map((c) => ({ key: c, text: c, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0) })), SONEK[sonek]];
  await Promise.all(
    tuslar.flatMap((t, i) => {
      const timestamp = (bas + i * ARALIK_MS) / 1000;
      return [cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...t, timestamp }), cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...t, text: undefined, timestamp })];
    }),
  );
  // Sonraki okutmanın damgası bununkinden önce kalmasın
  await new Promise((r) => setTimeout(r, Math.max(0, bas + tuslar.length * ARALIK_MS - Date.now())));
}

/** Kodu tek seferde odaktaki kutuya yazar (DataWedge'in dize biçimi), sonunda Enter ya da Tab */
export async function metinleOkut(s: Sayfa, kod: string, sonek: Sonek = "Enter"): Promise<void> {
  const cdp = await cdpOf(s);
  await cdp.send("Input.insertText", { text: kod });
  await tuslaOkut(s, "", sonek);
}
