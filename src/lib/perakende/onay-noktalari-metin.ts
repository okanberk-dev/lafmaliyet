/**
 * "Onaylamadan önce bakın" bloğunun metinleri, kişinin dilinde (docs/DIL.md). Hangi noktanın yazılacağı ./onay-noktalari.ts.
 * Her nokta: olan (`cumle`), yapılacak (`oneri`), satırların bağlantısı (`gor`) ve işaretlenince ne olacağı (`isaret`).
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { KASA_MENUYU_YENILE } from "../asilpos/kasa-yollari";
import { katalog } from "../dil/katalog";
import type { SonrakiOrnek } from "./sayim-belgeleri";
import { sayiYaz } from "./sayim-onay-metin";

const tr = (n: number) => sayiYaz(n, "tr");
const adet = (n: number) => `${sayiYaz(n, "en")} ${n === 1 ? "pc" : "pcs"}`;
const urun = (n: number) => `${sayiYaz(n, "en")} ${n === 1 ? "product" : "products"}`;

export const onayNoktalariMetni = katalog("onaylamadan önce bakılacaklar", {
  tr: {
    baslik: "Onaylamadan önce bakın",
    /** Onayla kapalıyken yanında */
    isaretleyin: "Onaylamak için yukarıdaki kutuları işaretleyin",
    yanitlayin: "Onaylamak için yukarıdaki soruyu yanıtlayın",
    kasayiBekleyin: "Kasa belgeyi uygulayınca onaylayabilirsiniz: birkaç dakika sonra sayfayı yeniden yükleyin",
    /** Ürünler okutulduktan sonra tamamlanan belge (./sayim-belgeleri.ts); `belge`: "Transfer #8" */
    sonraki: {
      /** Ardından belgenin tamamlandığı an */
      cumle: (belge: string, n: number, adet: number, giris: boolean) => `${belge} ile ${tr(n)} ürün (${tr(adet)} adet) ${giris ? "buraya geldi" : "buradan çıktı"}. Belge, ${n === 1 ? "bu ürün" : "bu ürünler"} okutulduktan sonra tamamlandı:`,
      soru: "Bu mal sayılan adetlerin içinde mi?",
      cikis: {
        evet: "Evet, sayıldı, sonra çıktı",
        evetAciklama: "Çıkan adet sayılandan düşülür.",
        hayir: "Hayır, sayılırken burada değildi",
        hayirAciklama: "Sayılan adet olduğu gibi kalır.",
      },
      giris: {
        evet: "Evet, sayılırken buradaydı",
        evetAciklama: "Sayılan adet olduğu gibi kalır.",
        hayir: "Hayır, sayımdan sonra geldi",
        hayirAciklama: "Gelen adet sayılanın üstüne eklenir.",
        /** "Evet"in altında: ürünün çıkan malı da soruluyor */
        gelipGecen: "Gelip sayılmadan yine çıktıysa da bunu seçin.",
      },
      /** `bolumde`: rakam yerin toplamıdır, sayılmayan bölümler dahil; çıkan malın sorusu orada başkadır (`bolum.cikis`) */
      satir: (ad: string, x: SonrakiOrnek, giris: boolean, bolumde?: boolean) => {
        const disarida = bolumde ? "bu ürünü baştan saymanız gerekir" : "bu ürün sayımın dışında kalır, sayım stoğunu değiştirmez";
        const adet = (n: number) => `${bolumde ? "toplam " : ""}${tr(n)}`;
        // Öbür belge yanıtsızken rakamı çıkmayan yanıt yanlış değildir: "baştan sayın" demek kişiyi öbür yanıta iterdi
        const yok = x.degisebilir ? "sonuç bu ürünün öbür belgesine bağlıdır" : disarida;
        const kalir = (yanit: string, n: number | null) => `${yanit} derseniz ${n === null ? yok : `${adet(n)} kalır`}`;
        const [evet, hayir] = bolumde && !giris ? [x.disindaysa, x.icindeyse] : [x.icindeyse, x.disindaysa];
        const sonuc = evet !== null && hayir !== null ? `Evet derseniz ${adet(evet)}, ${kalir("Hayır", hayir)}` : `${kalir("Evet", evet)}. ${kalir("Hayır", hayir)}`;
        return `${ad}: sayılan ${tr(x.sayilan)}, ${giris ? "gelen" : "çıkan"} ${tr(x.adet)}. ${sonuc}.${x.degisebilir && (evet !== null || hayir !== null) ? " Bu ürünün öbür belgesini yanıtlayınca bu sayı değişebilir." : ""}${x.sorulmayan ? ` Okutulduktan sonra başka belgeyle ${x.sorulmayan > 0 ? "gelen" : "çıkan"} ${tr(Math.abs(x.sorulmayan))} adet de bu hesabın içinde.` : ""}`;
      },
      /** Seçeneğin altında: bu yanıtla sayımın dışında kalacak `n` ürün, belgedeki `hepsi` üründen */
      disarida: (n: number, hepsi: number) => (n < hepsi ? `${tr(n)} ürün sayımın dışında kalır, sayım stoğunu değiştirmez.` : `${n === 1 ? "Bu ürün" : "Bu ürünler"} sayımın dışında kalır, sayım stoğunu değiştirmez.`),
      /** Bölüm sayımının onayında soruların kutusu */
      bolum: {
        baslik: (n: number, yanitsiz: boolean) => (!yanitsiz ? `Ürünler okutulduktan sonra tamamlanan ${n === 1 ? "belge" : "belgeler"}` : n === 1 ? "Önce bu belgeyi yanıtlayın" : `Önce bu ${tr(n)} belgeyi yanıtlayın`),
        aciklama: "Yanıtınız aşağıdaki adetleri değiştirir.",
        /** Mal sayılmayan bir bölümden de çıkmış olabilir: sayılanların içinde değildir ama sayılan bölümün eksiğini de açıklamaz */
        cikis: {
          soru: "Bu mal, sayılan bölümlerden sayılmadan önce mi çıktı?",
          evet: "Evet, sayılırken çıkmıştı",
          evetAciklama: "Sayılan adet olduğu gibi kalır.",
          hayir: "Hayır, sonra çıktı ya da sayılmayan bir yerdeydi",
          hayirAciklama: "Çıkan adet toplamdan düşülür.",
        },
        gelisHayir: "Hayır, sonra geldi ya da sayılmayan bir yere kondu",
        gelisHayirAciklama: "Gelen adet toplama eklenir.",
        /** Seçeneğin altında: bu yanıtla baştan sayılacak `n` ürün, belgedeki `hepsi` üründen */
        bastan: (n: number, hepsi: number) => (n < hepsi ? `${tr(n)} ürünü baştan saymanız gerekir.` : `${n === 1 ? "Bu ürünü" : "Bu ürünleri"} baştan saymanız gerekir.`),
      },
      fazla: (n: number) => `ve ${tr(n)} ürün daha`,
      /** Yanıt sayılan adedin doğru kalmasını belgenin kasada uygulanmasına bağlıyor */
      bekliyor: "Kasa bu belgeyi henüz uygulamadı. Kasa uygulayınca sayımı onaylayabilirsiniz: birkaç dakika sonra sayfayı yeniden yükleyin. Belge yanlışsa geri çekin, soru kalkar.",
    },
    sifirlaBekler: "Sayılmayan ürünlerden bazıları sayımdan sonra bir belgeyle çıktı ve kasa o belgeyi henüz uygulamadı. Kasa uygulayınca Sıfırla'yla onaylayabilirsiniz: birkaç dakika sonra sayfayı yeniden yükleyin. Belge yanlışsa geri çekin.",
    azalan: {
      cumle: (n: number, dusen: number) => `${tr(n)} ürünün stoğu azalacak (${tr(dusen)} adet). ${n === 1 ? "Daha önce sayılmış ya da belgeyle gelmişti." : "Bu ürünler daha önce sayılmış ya da belgeyle gelmişti."}`,
      oneri: "Malın bir kısmı başka raftaysa Saymaya devam'a dokunup onu da okutun. Gerçekten satıldıysa ya da kaybolduysa onaylayın.",
      gor: "Bu ürünleri gör",
      isaret: (n: number) => `Baktım: ${n === 1 ? "bu ürünün" : `bu ${tr(n)} ürünün`} stoğu azalsın`,
    },
    artan: {
      cumle: (n: number) => `${tr(n)} ürün burada daha önce sayılmıştı, stoğu artacak. Yeni sayı eskisinin yerine geçer, üstüne eklenmez.`,
      gor: "Bu ürünleri gör",
    },
    bilinmeyen: {
      cumle: (n: number, girmeyen: number) => `${tr(n)} bilinmeyen barkod (${tr(girmeyen)} adet) stoğa girmeyecek.`,
      oneri: "Önce bunları ürün olarak ekleyin: okutmalar kendiliğinden eşleşir. Onaydan sonra barkodlar burada okunur ama stoğa hiç girmez.",
      gor: "Barkodları gör",
      isaret: (girmeyen: number) => `Bu ${tr(girmeyen)} adet olmadan onayla`,
    },
    kasadaYok: {
      cumle: (n: number) => `${tr(n)} ürün henüz kasada yok: sayım dışında kalacak.`,
      oneri: `Saymaya devam'a dokunup sayımı yeniden bitirin: kasa eksik ürünleri önce kendisi alır, gün kapalıyken de. Acele varsa önce kasada ${KASA_MENUYU_YENILE}'ye basın (İngilizce kasada Admin › Products › Refresh products). Yine gelmezse Ürünler ekranında fiyatına ve satışta olduğuna bakın.`,
      gor: "Bu ürünleri gör",
      isaret: (n: number) => `${n === 1 ? "Bu ürün" : `Bu ${tr(n)} ürün`} olmadan onayla`,
    },
    hesapsiz: {
      cumle: (n: number) => `Kasa ${tr(n)} ürünün farkını göndermedi: sayım dışında kalacak.`,
      oneri: "Kasadaki birimi metre ya da kilo olabilir: öyle ürün adetle sayılmaz. Birimi kasada düzeltin, sonra Saymaya devam'a dokunup sayımı yeniden bitirin.",
      gor: "Bu ürünleri gör",
      isaret: (n: number) => `${n === 1 ? "Bu ürün" : `Bu ${tr(n)} ürün`} olmadan onayla`,
    },
    karisik: {
      cumle: (n: number) => (n === 1 ? "1 ürün sayılırken mal geldi ya da çıktı, sayısı beklenenle tutmuyor. Bu ürün sayımın dışında kalacak, stoğu değişmez." : `${tr(n)} ürün sayılırken mal geldi ya da çıktı, sayıları beklenenle tutmuyor. Bu ürünler sayımın dışında kalacak, stokları değişmez.`),
      oneri: (n: number) => `Onaydan sonra ${n === 1 ? "bu ürünü" : "bu ürünleri"} bölüm sayımıyla sayın. Burada yeniden okutmayın: yeni okutmalar eskisinin üstüne eklenir.`,
      gor: "Bu ürünleri gör",
      isaret: (n: number) => `${n === 1 ? "Bu ürün" : `Bu ${tr(n)} ürün`} olmadan onayla`,
    },
    sifirla: {
      cumle: (n: number, silinen: number) => `“Sıfırla” ${tr(n)} ürünün stoğunu siler (${tr(silinen)} adet).`,
      /** Ardından sayımların bağlantıları */
      sayimlar: "Daha önce sayılanlar:",
      sayim: (ad: string, n: number) => `${ad}, ${tr(n)} ürün`,
      oneri: "Bu mallar hâlâ mağazadaysa ya da depodaysa Değiştirme'yi seçin.",
      gor: "Bu ürünleri gör",
      isaret: (n: number) => `${n === 1 ? "Bu ürünün" : `Bu ${tr(n)} ürünün`} stoğunu sıfırla`,
    },
    telefon: {
      /** Ardından telefonların listesi */
      cumle: (n: number) => `${tr(n)} telefonda gönderilmemiş okutma kalmış olabilir.`,
      oneri: "O kişi internet varken sayımı aynı telefonda bir kez açsın: okutmalar kendiliğinden gelir.",
      isaret: (n: number) => `Bu ${tr(n)} okutmayı beklemeden onayla`,
    },
    /** Telefonla sayılan her belgede, noktalardan ayrı tek satır: panel çevrimdışı telefonda yapılan okutmayı bilemez */
    cevrimdisiNotu: "Telefon çevrimdışıyken okutulanlar, o telefon internete bağlanana kadar burada görünmez. Sayanlara sorun.",
    yolda: {
      /** Ardından belgelerin bağlantıları */
      cumle: (n: number) => `Bu yerin ${tr(n)} belgesi hâlâ kasayı bekliyor. Kasa uygulayınca beklenen sayılar değişebilir.`,
    },
    /** Bitir penceresi (sayım sürerken, yalnız onaylayana) */
    bitir: {
      baslik: "Onaylanınca",
      azalan: (n: number, dusen: number) => `Daha önce sayılmış ya da belgeyle gelmiş ${tr(n)} ürünün stoğu azalacak (${tr(dusen)} adet). Malın bir kısmı başka raftaysa bitirmeden okutun.`,
      satir: (ad: string, stok: number, sayilan: number) => `${ad}: stok ${tr(stok)}, okutulan ${tr(sayilan)}`,
      fazla: (n: number) => `ve ${tr(n)} ürün daha`,
      /** Ardından kasanın bildirim anı */
      bildirim: "Kasanın son bildirdiği stokla; sonraki satışlar yok:",
    },
    /** Fark listesinde ürünün geldiği belge (`belge`: "Mal kabul #7, 3 Ara 2026") */
    geldi: (belge: string, n: number) => `${belge}: ${tr(n)} adet geldi.`,
  },
  en: {
    baslik: "Check before you approve",
    isaretleyin: "Tick the boxes above to approve",
    yanitlayin: "Answer the question above to approve",
    kasayiBekleyin: "You can approve once the till has applied the document: reload the page in a few minutes",
    sonraki: {
      cumle: (belge, n, x, giris) => `${belge} ${giris ? "brought in" : "took out"} ${urun(n)} (${adet(x)}). It was completed after ${n === 1 ? "this product was" : "these products were"} scanned:`,
      soru: "Are these goods included in the counted figures?",
      cikis: {
        evet: "Yes, they were counted and left afterwards",
        evetAciklama: "What left is taken off the counted figure.",
        hayir: "No, they were already gone when we counted",
        hayirAciklama: "The counted figure stays as it is.",
      },
      giris: {
        evet: "Yes, they were already here when we counted",
        evetAciklama: "The counted figure stays as it is.",
        hayir: "No, they arrived after the count",
        hayirAciklama: "What arrived is added to the counted figure.",
        gelipGecen: "Choose this too if they arrived and left again before we counted.",
      },
      satir: (ad, x, giris, bolumde) => {
        const disarida = (yanit: string) => (bolumde ? `${yanit} means you need to count this product again` : `${yanit} leaves this product out of the count: the count doesn't change its stock`);
        const kalir = (yanit: string, n: number | null) => (n === null ? (x.degisebilir ? `If ${yanit}, the result depends on this product's other document` : disarida(yanit)) : `${yanit} leaves ${sayiYaz(n, "en")}${bolumde ? " in total" : ""}`);
        const [evet, hayir] = bolumde && !giris ? [x.disindaysa, x.icindeyse] : [x.icindeyse, x.disindaysa];
        const ayrac = evet === null ? ". " : ", ";
        return `${ad}: counted ${sayiYaz(x.sayilan, "en")}, ${giris ? "arrived" : "left"} ${sayiYaz(x.adet, "en")}. ${kalir("Yes", evet)}${ayrac}${kalir("No", hayir)}.${x.degisebilir && (evet !== null || hayir !== null) ? " Answering this product's other document can change this figure." : ""}${x.sorulmayan ? ` This includes ${sayiYaz(Math.abs(x.sorulmayan), "en")} that ${x.sorulmayan > 0 ? "arrived" : "left"} with another document after scanning.` : ""}`;
      },
      disarida: (n, hepsi) =>
        n < hepsi ? `${urun(n)} will be left out of the count: the count doesn't change ${n === 1 ? "its" : "their"} stock.` : `${n === 1 ? "This product is" : "These products are"} left out of the count: the count doesn't change ${n === 1 ? "its" : "their"} stock.`,
      bolum: {
        baslik: (n, yanitsiz) => (!yanitsiz ? `${n === 1 ? "Document" : "Documents"} completed after scanning` : n === 1 ? "Answer this document first" : `Answer these ${sayiYaz(n, "en")} documents first`),
        aciklama: "Your answer changes the figures below.",
        cikis: {
          soru: "Did these goods leave the counted sections before we counted?",
          evet: "Yes, they were already gone when we counted",
          evetAciklama: "The counted figure stays as it is.",
          hayir: "No, they left afterwards or were somewhere we didn't count",
          hayirAciklama: "What left is taken off the total.",
        },
        gelisHayir: "No, they arrived afterwards or went somewhere we didn't count",
        gelisHayirAciklama: "What arrived is added to the total.",
        bastan: (n, hepsi) => (n < hepsi ? `You need to count ${urun(n)} again.` : `You need to count ${n === 1 ? "this product" : "these products"} again.`),
      },
      fazla: (n) => `and ${sayiYaz(n, "en")} more ${n === 1 ? "product" : "products"}`,
      bekliyor: "The till hasn't applied this document yet. You can approve the count once it has: reload the page in a few minutes. If the document is wrong, withdraw it and this question goes away.",
    },
    sifirlaBekler: "Some of the products that weren't counted left with a document after the count, and the till hasn't applied that document yet. You can approve with Set to zero once it has: reload the page in a few minutes. If the document is wrong, withdraw it.",
    azalan: {
      cumle: (n, dusen) => `Stock goes down for ${urun(n)} (${adet(dusen)}). ${n === 1 ? "It was" : "They were"} counted before or came in with a document.`,
      oneri: "If more of the goods lie on another shelf, tap Reopen count and scan them too. If they were really sold or lost, approve.",
      gor: "See these products",
      isaret: (n) => `I checked: lower the stock of ${n === 1 ? "this product" : `these ${sayiYaz(n, "en")} products`}`,
    },
    artan: {
      cumle: (n) => `${n === 1 ? "1 product was counted here before and its" : `${urun(n)} were counted here before and their`} stock goes up. The new figure replaces the old one, it isn't added to it.`,
      gor: "See these products",
    },
    bilinmeyen: {
      cumle: (n, girmeyen) => `${sayiYaz(n, "en")} unknown ${n === 1 ? "barcode" : "barcodes"} (${adet(girmeyen)}) will not go into stock.`,
      oneri: "Add them as products first: their scans are then matched automatically. After approval you can still read the barcodes here, but they never reach the stock.",
      gor: "See the barcodes",
      isaret: (girmeyen) => `Approve without ${girmeyen === 1 ? "this 1 pc" : `these ${adet(girmeyen)}`}`,
    },
    kasadaYok: {
      cumle: (n) => `${urun(n)} ${n === 1 ? "is" : "are"} not at the till yet: ${n === 1 ? "it" : "they"} will be left out.`,
      oneri: "Tap Reopen count and finish the count again: the till gets the missing products by itself first, even while the day is closed. If you are in a hurry, tap Admin › Products › Refresh products on the till first. If they still don't arrive, check on the Products screen that they have a price and are on sale.",
      gor: "See these products",
      isaret: (n) => `Approve without ${n === 1 ? "this product" : `these ${urun(n)}`}`,
    },
    hesapsiz: {
      cumle: (n) => `The till gave no figure for ${urun(n)}: ${n === 1 ? "it" : "they"} will be left out.`,
      oneri: "The unit at the till may be metre or kilogram: such products can't be counted in pieces. Correct the unit there, then tap Reopen count and finish the count again.",
      gor: "See these products",
      isaret: (n) => `Approve without ${n === 1 ? "this product" : `these ${urun(n)}`}`,
    },
    karisik: {
      cumle: (n) => (n === 1 ? "Stock came in or went out while 1 product was being counted, and its figure doesn't match. It will be left out of the count and its stock doesn't change." : `Stock came in or went out while ${urun(n)} were being counted, and the figures don't match. They will be left out of the count and their stock doesn't change.`),
      oneri: (n) => `After approving, count ${n === 1 ? "this product" : "these products"} with a section count. Don't scan ${n === 1 ? "it" : "them"} again here: new scans are added to the old ones.`,
      gor: "See these products",
      isaret: (n) => `Approve without ${n === 1 ? "this product" : `these ${urun(n)}`}`,
    },
    sifirla: {
      cumle: (n, silinen) => `“Set to zero” wipes the stock of ${urun(n)} (${adet(silinen)}).`,
      sayimlar: "Counted before:",
      sayim: (ad, n) => `${ad}, ${urun(n)}`,
      oneri: "If these goods are still in the store or in a stockroom, choose Keep.",
      gor: "See these products",
      isaret: (n) => `Set ${n === 1 ? "this product" : `these ${urun(n)}`} to zero`,
    },
    telefon: {
      cumle: (n) => `${sayiYaz(n, "en")} ${n === 1 ? "phone" : "phones"} may still hold scans that were not sent.`,
      oneri: "Ask that person to open this count once on the same phone, with internet: the scans are then sent automatically.",
      isaret: (n) => `Approve without waiting for ${n === 1 ? "this 1 scan" : `these ${sayiYaz(n, "en")} scans`}`,
    },
    cevrimdisiNotu: "Scans made while a phone was offline don't show here until it connects. Ask the people who counted.",
    yolda: {
      cumle: (n) => `${n === 1 ? "1 document for this place is" : `${sayiYaz(n, "en")} documents for this place are`} still waiting for the till. The expected figures can change when the till applies ${n === 1 ? "it" : "them"}.`,
    },
    bitir: {
      baslik: "Once approved",
      azalan: (n, dusen) => `Stock goes down for ${urun(n)} (${adet(dusen)}) counted before or received with a document. If more of the goods lie on another shelf, scan them before you finish.`,
      satir: (ad, stok, sayilan) => `${ad}: stock ${sayiYaz(stok, "en")}, scanned ${sayiYaz(sayilan, "en")}`,
      fazla: (n) => `and ${sayiYaz(n, "en")} more ${n === 1 ? "product" : "products"}`,
      bildirim: "Based on the till's last stock report, without later sales:",
    },
    geldi: (belge, n) => `Came in with ${belge}: ${adet(n)}.`,
  },
});
