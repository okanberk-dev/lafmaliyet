/**
 * Panel asistanının onay kartı: durumlar, doğrulama, dış etkiler, düğmeler ve çok adımlı planın sözleri
 * (docs/ASISTAN-ISLEMLER.md). Kartın içeriği (satırlar, uyarılar) src/lib/assistant/onizleme-metin.ts'te
 */

import { bir, cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

/** "2. adım" / "step 2"; "1., 2. ve 4. adım" / "steps 1, 2 and 4" */
const adimTr = (ks: readonly number[]) => (ks.length ? `${ks.length === 1 ? `${ks[0]}.` : `${ks.slice(0, -1).map((k) => `${k}.`).join(", ")} ve ${ks[ks.length - 1]}.`} adım` : "");
const adimEn = (ks: readonly number[]) => (ks.length ? (ks.length === 1 ? `step ${ks[0]}` : `steps ${ks.slice(0, -1).join(", ")} and ${ks[ks.length - 1]}`) : "");
const bas = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const nokta = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

export const kartMetin = katalog("asistan onay kartı", {
  tr: {
    etki: {
      site: "Site / QR menü",
      asilpos: "AsilPOS",
      modpos: "Eski kasa",
      eposta: "E-posta",
      kasa: "Kasa raporu",
      gelirGider: "Gelir-gider",
      nakit: "Nakit planı",
      maliyet: "Ürün maliyetleri",
      stok: "Stok / alınan miktar",
      personel: "Personelin vardiyası",
    },
    durum: {
      pending: "onay bekliyor",
      running: "işleniyor",
      done: "yapıldı",
      failed: "yapılamadı",
      unknown: "sonucu belirsiz",
      cancelled: "vazgeçildi",
      expired: "süresi doldu",
      undoing: "geri alınıyor",
      undone: "geri alındı",
    },
    /** Kartın sonuç başlığı (durumun büyük harfle başlayan hâli) */
    durumBasi: {
      pending: "Onay bekliyor",
      running: "İşleniyor",
      done: "Yapıldı",
      failed: "Yapılamadı",
      unknown: "Sonucu belirsiz",
      cancelled: "Vazgeçildi",
      expired: "Süresi doldu",
      undoing: "Geri alınıyor",
      undone: "Geri alındı",
    },
    adimYapilmadi: "Yapılmadı",
    dogrulama: { mismatch: "yapıldı ama beklenenle uyuşmuyor", unread: "yapıldı, doğrulanamadı", checking: "yapıldı, kontrol ediliyor" },
    /** Plan adımının başlığının yanında durur, satır kırmaz: İngilizcesi Türkçesinden uzun olmaz */
    dogrulamaBasi: { mismatch: "Yapıldı ama beklenenle uyuşmuyor", unread: "Yapıldı, doğrulanamadı", checking: "Yapıldı, kontrol ediliyor" },
    dogrulamaBasligi: { mismatch: "Yapıldı, kontrol edin", unread: "Yapıldı, doğrulanamadı", checking: "Yapıldı, kontrol ediliyor" },
    geriAcik: "Geri al'a basın ya da ilgili ekranda bakın.",
    geriGec: "Geri alma süresi geçti; ilgili ekranda bakın.",
    geriYok: "İlgili ekranda bakın; düzeltmenin yolu yukarıda, “Geri alma” satırında.",
    okunuyor: "Yazılan yeniden okunuyor, sonucu birazdan burada yazar.",
    okunamadi: "Yazılan yeniden okunamadı, doğrulanamadı: ilgili ekranda bakın.",
    uyusmuyor: (farklar: string, neYapilir: string) => `Yapıldı ama beklenenle uyuşmuyor: ${farklar}. ${neYapilir}`,
    yazilanUyusmuyor: (farklar: string, neYapilir: string) => `Yazılan beklenenle uyuşmuyor: ${farklar}. ${neYapilir}`,
    sonucOkunamadi: "Sonuç sunucudan okunamadı; ilgili ekranda bakın.",
    oneri: "Asistanın önerisi",
    kart: {
      ad: (baslik: string) => `Onay kartı: ${baslik}`,
      oneriAdi: (baslik: string) => `Asistanın önerisi, onay kartı: ${baslik}`,
      fisiAc: "Fiş fotoğrafını aç",
      adimlar: "Planın adımları",
      etkiler: "Dış etkiler",
      not: "Asistanın notu:",
      geriAlma: "Geri alma:",
      onaysiz: (saat: string) => `Onaylamadıkça hiçbir şey değişmez · son geçerlilik ${saat} (10 dk)`,
      geri: "Geri",
      vazgec: "Vazgeç",
      onayla: "Onayla",
      isleniyor: "İşleniyor…",
      /** `hemen` kart kendiliğinden uygulanırken */
      yapiliyor: "Söylediğiniz gibi yapılıyor…",
      geriAl: (saat: string) => `Geri al (son: ${saat})`,
      geriAliniyor: "Geri alınıyor…",
      suresiDoldu: "Hiçbir şey değişmedi; asistandan yeniden isteyin.",
      yanitYok: "Sunucudan yanıt alınamadı. Yeniden deneyin; işlem yapıldıysa kart bunu söyler.",
      tutariYaz: "Tutarı yeniden yazın",
      tutariYazNot: "Bu kart para ya da ücret yazar. Kesin yapmak için tutarı karttaki gibi yeniden yazın.",
      /** Kartın neden kendiliğinden uygulanmadığı (sorma-sinifi.ts SORMA_NEDENLERI) */
      neden: {
        oneri: "Bunu siz istemediniz, asistan önerdi; yapılması için onaylayın.",
        geriAlinamaz: "Bu kayıt karttan geri alınamadığı için kendiliğinden yapılmadı.",
        durum: "Kaydın şimdiki hâli yüzünden kendiliğinden yapılmadı; bakıp onaylayın.",
        disMetin: "Bu sohbette fatura, kasa ya da fiş gibi dışarıdan gelen metin okunduğu için kendiliğinden yapılmadı.",
        ad: "Adı son iletinizde açıkça geçmediği için kendiliğinden yapılmadı.",
      },
      ikiKezNot: "Bu iş iki kez sorulur: Onayla, sonra Kesin yap.",
      kesinSoru: (baslik: string, tutarlar: string, kalan: number) => `${baslik}${tutarlar ? ` (${tutarlar}${kalan ? `; ${kalan} tutar daha` : ""})` : ""}. Kesin yapılsın mı?`,
      kesinDegismedi: "Bir kez daha soruyoruz: ilk onayınız alındı, henüz hiçbir şey değişmedi.",
      kesinYap: "Kesin yap",
      belirsizYanit: "Sunucudan yanıt alınamadı; işlem yapılmış olabilir. Kendiliğinden yinelenmez: önce sonucu denetleyin.",
      denetle: "Sonucu denetle",
      /** Ardına nedeni (kodlu cümle) gelir */
      denetlenemedi: "Sonuç okunamadı; işlem yapılmış olabilir.",
      denetleniyor: "Denetleniyor…",
      tutarFarkli: "Karttaki tutarla aynı değil.",
      dahaFazla: (n: number) => `${n} değişiklik daha`,
      para: "Para etkisi",
      yerine: " yerine ",
    },
    plan: {
      adimlar: adimTr,
      baslik: (n: number, adlar: string) => `${n} adımlı plan: ${adlar}`,
      konu: (n: number) => `${n} adım`,
      geriAlElle: (n: number, son: string, yol: string) =>
        `Sonuç kartındaki tek Geri al ${n === 2 ? "1. adımı" : `1–${n - 1}. adımları ters sırayla`} geri alır (1 saat, bu arada değişmediyse). ${n}. adım (${son}) kartla geri alınmaz: ${yol}`,
      geriAl: "Sonuç kartındaki tek Geri al bütün adımları ters sırayla geri alır (1 saat, bu arada değişmediyse).",
      uyari:
        "Onayınız bütün adımlar içindir; adımlar sırayla uygulanır. Bir adım yapılamazsa yapılmış adımlar ters sırayla geri alınır ve hiçbir şey değişmez; geri alma da yapılamazsa kart hangi adımların uygulanmış kaldığını yazar.",
      adimdaki: (k: number, metin: string) => `${k}. adım: ${metin}`,
      okuRecete: (ks: readonly number[]) =>
        `Birim maliyet ve kâr farkı hammaddelerin şimdiki fiyatıyla hesaplandı; bu plandaki ${adimTr(ks)} önerinin reçetesindeki bir hammaddenin fiyatını değiştiriyor: plandan sonra fark buradakinden farklı olur.`,
      okuFiyat: (ks: readonly number[]) =>
        `Birim maliyet ve marj hammaddelerin şimdiki fiyatıyla hesaplandı; bu plandaki ${adimTr(ks)} bu ürünün reçetesindeki bir hammaddenin fiyatını değiştiriyor: plandan sonra maliyet ve marj buradakinden farklı olur.`,
      okuGenel: (ks: readonly number[]) =>
        `Bu adımın kartı şimdiki değerlerle hesaplandı; bu plandaki ${adimTr(ks)} onun hesabına giren bir kaydı değiştiriyor: plandan sonra sonuç buradakinden farklı olabilir.`,
      yapildi: (n: number) => `${n} adımın hepsi yapıldı.`,
      yapilamadi: (k: number, neden: string, once: number) =>
        `${k}. adım yapılamadı: ${nokta(neden)}${once ? ` Önceki ${once === 1 ? "adım" : "adımlar"} geri alındı; hiçbir şey değişmedi.` : " Hiçbir şey değişmedi."}`,
      belirsiz: (k: number, neden: string, kalan: readonly number[]) =>
        `${k}. adımda sorun çıktı: ${nokta(neden)}${kalan.length ? ` Hâlâ uygulanmış: ${adimTr(kalan)}.` : ""} ${k}. adım da yazmış olabilir. Sonucu ilgili ekranlarda denetleyin; kart yeniden onaylanamaz.`,
      elle: (ks: readonly number[], yollar: string) => (ks.length ? ` ${adimTr(ks)} kartla geri alınmaz${yollar ? `: ${yollar}` : "; ilgili ekranda bakın."}` : ""),
      geriAlindi: (n: number, elle: string) => `Plan geri alındı (${n} adım).${elle}`,
      geriAlinamadi: (k: number, neden: string, n: number, kalan: readonly number[], elle: string) =>
        `${k}. adım geri alınamadı: ${nokta(neden)}${n ? ` ${n} adım geri alındı.` : ""} Hâlâ uygulanmış: ${adimTr(kalan)}.${elle}`,
      geriAlmasiYok: (k: number) => `${k}. adımın geri alması yok.`,
      telafiYarim: (neden: string, geri: string) => `${neden} (geri alma da tamamlanamadı: ${geri})`,
    },
    baskaDil: (dil: "tr" | "en") => `Bu kart ${dil === "en" ? "İngilizce" : "Türkçe"} hazırlandı; tutarlar da öyle yazılı. Onayladığınız iş aynıdır.`,
  },
  en: {
    etki: {
      site: "Website / QR menu",
      asilpos: "AsilPOS",
      modpos: "Old till",
      eposta: "Email",
      kasa: "Cash report",
      gelirGider: "Income & expenses",
      nakit: "Cash plan",
      maliyet: "Product costs",
      stok: "Stock / amount bought",
      personel: "Staff shifts",
    },
    durum: {
      pending: "waiting for approval",
      running: "in progress",
      done: "done",
      failed: "couldn’t be done",
      unknown: "result unknown",
      cancelled: "cancelled",
      expired: "expired",
      undoing: "being undone",
      undone: "undone",
    },
    durumBasi: {
      pending: "Waiting for approval",
      running: "In progress",
      done: "Done",
      failed: "Couldn’t be done",
      unknown: "Result unknown",
      cancelled: "Cancelled",
      expired: "Expired",
      undoing: "Being undone",
      undone: "Undone",
    },
    adimYapilmadi: "Not done",
    dogrulama: { mismatch: "done but doesn’t match what was expected", unread: "done, couldn’t be verified", checking: "done, being checked" },
    dogrulamaBasi: { mismatch: "Done, please check", unread: "Done, couldn’t be verified", checking: "Done, being checked" },
    dogrulamaBasligi: { mismatch: "Done, please check", unread: "Done, couldn’t be verified", checking: "Done, being checked" },
    geriAcik: "Press Undo or check the screen concerned.",
    geriGec: "It’s too late to undo; check the screen concerned.",
    geriYok: "Check the screen concerned; how to fix it is above, on the “To undo” line.",
    okunuyor: "What was written is being read again; the result appears here shortly.",
    okunamadi: "What was written couldn’t be read again, so it wasn’t verified: check the screen concerned.",
    uyusmuyor: (farklar, neYapilir) => `Done, but it doesn’t match what was expected: ${farklar}. ${neYapilir}`,
    yazilanUyusmuyor: (farklar, neYapilir) => `What was written doesn’t match what was expected: ${farklar}. ${neYapilir}`,
    sonucOkunamadi: "The result couldn’t be read from the server; check the screen concerned.",
    oneri: "Suggestion from the assistant",
    kart: {
      ad: (baslik) => `Approval card: ${baslik}`,
      oneriAdi: (baslik) => `Suggestion from the assistant, approval card: ${baslik}`,
      fisiAc: "Open the receipt photo",
      adimlar: "Steps of the plan",
      etkiler: "Effects outside the panel",
      not: "Assistant’s note:",
      geriAlma: "To undo:",
      onaysiz: (saat) => `Nothing changes until you approve · valid until ${saat} (10 min)`,
      geri: "Back",
      vazgec: "Cancel",
      onayla: "Approve",
      isleniyor: "Working…",
      yapiliyor: "Doing it as you asked…",
      geriAl: (saat) => `Undo (until ${saat})`,
      geriAliniyor: "Undoing…",
      suresiDoldu: "Nothing has changed; ask the assistant again.",
      yanitYok: "No answer from the server. Try again; if the job was done, the card says so.",
      tutariYaz: "Type the amount again",
      tutariYazNot: "This card records money or pay. To do it for sure, type the amount again as it is on the card.",
      neden: {
        oneri: "You didn’t ask for this, the assistant suggested it; approve it if you want it done.",
        geriAlinamaz: "It wasn’t done by itself because it can’t be undone from the card.",
        durum: "It wasn’t done by itself because of the record’s current state; check it and approve.",
        disMetin: "It wasn’t done by itself because text from outside, such as an invoice, the till or a receipt, was read in this chat.",
        ad: "It wasn’t done by itself because your last message doesn’t clearly name it.",
      },
      ikiKezNot: "You’re asked twice for this job: Approve, then Do it for sure.",
      kesinSoru: (baslik, tutarlar, kalan) => `${baslik}${tutarlar ? ` (${tutarlar}${kalan ? `; ${cogul(kalan, "more amount", "more amounts")}` : ""})` : ""}. Do it for sure?`,
      kesinDegismedi: "Asking once more: we have your first approval, and nothing has changed yet.",
      kesinYap: "Do it for sure",
      belirsizYanit: "No answer from the server; the job may have been done. It isn’t repeated by itself: check the result first.",
      denetle: "Check the result",
      denetlenemedi: "The result couldn’t be read; the job may have been done.",
      denetleniyor: "Checking…",
      tutarFarkli: "Not the same as the amount on the card.",
      dahaFazla: (n) => `${n} more ${bir(n) ? "change" : "changes"}`,
      para: "Effect on money",
      yerine: " changes to ",
    },
    plan: {
      adimlar: adimEn,
      baslik: (n, adlar) => `${n}-step plan: ${adlar}`,
      konu: (n) => cogul(n, "step", "steps"),
      geriAlElle: (n, son, yol) =>
        `The single Undo on the result card undoes ${n === 2 ? "step 1" : `steps 1–${n - 1} in reverse order`} (1 hour, if nothing changed in the meantime). Step ${n} (${son}) can’t be undone from the card: ${yol}`,
      geriAl: "The single Undo on the result card undoes all the steps in reverse order (1 hour, if nothing changed in the meantime).",
      uyari:
        "Your approval covers all the steps; they are applied in order. If a step can’t be done, the steps already done are undone in reverse order and nothing changes; if they can’t be undone either, the card says which steps stayed applied.",
      adimdaki: (k, metin) => `Step ${k}: ${metin}`,
      okuRecete: (ks) =>
        `The unit cost and the profit difference use the ingredients’ current prices; ${adimEn(ks)} of this plan ${ks.length === 1 ? "changes" : "change"} the price of an ingredient in the suggested recipe: after the plan the difference won’t be the one shown here.`,
      okuFiyat: (ks) =>
        `The unit cost and the margin use the ingredients’ current prices; ${adimEn(ks)} of this plan ${ks.length === 1 ? "changes" : "change"} the price of an ingredient in this product’s recipe: after the plan the cost and the margin won’t be the ones shown here.`,
      okuGenel: (ks) =>
        `This step’s card was calculated with current values; ${adimEn(ks)} of this plan ${ks.length === 1 ? "changes" : "change"} a record used in that calculation: after the plan the result may differ from what is shown here.`,
      yapildi: (n) => (bir(n) ? "The step is done." : `All ${n} steps are done.`),
      yapilamadi: (k, neden, once) =>
        `Step ${k} couldn’t be done: ${nokta(neden)}${once ? ` The previous ${once === 1 ? "step was" : "steps were"} undone; nothing has changed.` : " Nothing has changed."}`,
      belirsiz: (k, neden, kalan) =>
        `Something went wrong in step ${k}: ${nokta(neden)}${kalan.length ? ` Still applied: ${adimEn(kalan)}.` : ""} Step ${k} may have been written too. Check the result on the screens concerned; the card can’t be approved again.`,
      elle: (ks, yollar) => (ks.length ? ` ${bas(adimEn(ks))} can’t be undone from the card${yollar ? `: ${yollar}` : "; check the screen concerned."}` : ""),
      geriAlindi: (n, elle) => `The plan was undone (${cogul(n, "step", "steps")}).${elle}`,
      geriAlinamadi: (k, neden, n, kalan, elle) =>
        `Step ${k} couldn’t be undone: ${nokta(neden)}${n ? ` ${cogul(n, "step was", "steps were")} undone.` : ""} Still applied: ${adimEn(kalan)}.${elle}`,
      geriAlmasiYok: (k) => `Step ${k} can’t be undone.`,
      telafiYarim: (neden, geri) => `${neden} (undoing couldn’t be completed either: ${geri})`,
    },
    baskaDil: (dil) => `This card was prepared in ${dil === "en" ? "English" : "Turkish"}, and its amounts are written that way. The job you approve is the same.`,
  },
});
