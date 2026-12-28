import { bir, cogul } from "../dil/cogul";
import { katalog } from "../dil/katalog";
import { YAZILMIS_RAPOR_KALIR } from "../pos/tills";
import { asilposDurumMetin } from "./durum-metin";
import type { bekleyenYeri } from "./gecis-stok";

const RAPOR_KALIR_EN = asilposDurumMetin.en.raporKalir;

/**
 * AsilPOS'a geçiş günü okuyanın dilinde (switch.ts; pencere src/components/sube-islemleri/gecis-gunu.tsx; docs/ASILPOS.md ›
 * Geçiş günü, docs/DIL.md). Gün ve ay adları biçimlenmiş metin gelir
 */
export const gecisGunuMetin = katalog("AsilPOS'a geçiş günü", {
  tr: {
    sorun: {
      gecersiz: "Geçerli bir gün seçin",
      erken: (gun: string) => `Geçiş günü en erken ${gun} olabilir`,
      gec: (gun: number) => `Geçiş günü en çok ${gun} gün ileride olabilir`,
    },
    /** İşlem geçmişinin ve bildirimin cümlesi; `sube` birden çok kasada */
    degisti: (sube: string | null, once: string, sonra: string) => `${sube ? `${sube}: ` : ""}AsilPOS'a geçiş günü: ${once} → ${sonra}`,
    yok: "yok",
    yokEskiKasa: "yok (eski kasa geçerli)",
    kart: {
      baslik: "AsilPOS'a geçiş günü",
      aciklama: "Bu günden itibaren şubenin gün sonu AsilPOS'tan sayılır. Kapalı dönemi etkileyen değişiklik yazılmaz.",
      asilposDegil: "Geçiş günü yalnız kasa programı AsilPOS olan şubede seçilir.",
    },
    form: {
      etiket: "AsilPOS'a geçiş günü",
      ipucu: `Kasada AsilPOS'u kullanmaya başladığınız ilk iş günü. Boş kalırsa AsilPOS'tan gelen günler deneme sayılır: ürün satışları sayılmaz, Kasa raporu yazılmaz. ${YAZILMIS_RAPOR_KALIR}`,
      kaydet: "Geçiş gününü kaydet",
      kaldir: "Geçiş gününü kaldır",
      vazgec: "Vazgeç",
      degisiklikYok: "Değişiklik yok",
    },
    pencere: {
      baslik: (gun: string) => `Geçiş günü ${gun}`,
      kaydediliyor: "Kaydediliyor…",
      kaydet: "Kaydet",
      kaldir: "Kaldır",
      buGunden: "Bu günden itibaren kasanın kaynağı AsilPOS olur:",
      baglantiYok: "Bağlantı kurulmadı: anahtar girilene kadar AsilPOS günleri gelmez",
      kaldirinca: `AsilPOS'tan gelen bütün günler deneme olur: ürün satışları sayılmaz. ${YAZILMIS_RAPOR_KALIR}`,
      aylar: (aylar: string) => `Kaynağı değişen günlerin ayları: ${aylar}.`,
      ayYok: "Geçmiş hiçbir gün değişmiyor (gün ileride).",
      silinmez: "Hiçbir kayıt silinmez; tarihi sonra değiştirebilir ya da boşaltabilirsiniz.",
    },
    /** Mağazanın stok uyarıları (gecis-stok.ts) */
    stokUyari: {
      ozetYok: { title: "Kasa stok durumunu henüz bildirmedi", text: "Mağaza'da ne kadar ürün olduğu bilinmiyor. Kasa özetini gün kapanınca ve bir belgeyi uygulayınca gönderir." },
      /**
       * `bekleyen`: kasayı bekleyen belgelerin cümlesi (perakende/bekleyen-belge.ts) ve nereye mal getirecekleri (gecis-stok.ts ›
       * bekleyenYeri); varken `depoda` onlardan sonra iç depoda olacak adettir
       */
      magazaBos: (an: string, depoda: string | null, bekleyen?: { cumle: string } & ReturnType<typeof bekleyenYeri>) => {
        const tasi = "satıştan önce depo transferiyle Mağaza'ya taşıyın.";
        const depodakiler = `Ürünler iç depoda (${depoda} adet): ${tasi}`;
        const sonra = () => {
          if (!bekleyen) return depoda ? depodakiler : "Satıştan önce açılış sayımını ya da mal kabulü tamamlayın.";
          const { magazaya, depoya } = bekleyen;
          if (depoda && depoya === "uygulaninca") return `Kasa uygulayınca iç depoda ${depoda} adet olacak: ${magazaya ? "Mağaza'da satılacaksa depo transferiyle taşıyın." : tasi}`;
          if (magazaya) return depoda && `İç depoda ${depoda} adet daha var: Mağaza'da satılacaksa depo transferiyle taşıyın.`;
          return depoda ? depodakiler : `${depoya === "uygulaninca" ? "Kasa uygulayınca" : "Onaylanınca"} ürünleri ${tasi}`;
        };
        return { title: "Mağaza'nın stoğu 0", text: [`Kasanın ${an} özetine göre.`, bekleyen && `${bekleyen.cumle}.`, sonra()].filter(Boolean).join(" ") };
      },
      sayim: (nolar: readonly number[]) => {
        const liste = nolar.map((n) => `#${n}`).join(", ");
        return nolar.length === 1
          ? { title: `Sayım ${liste} onay bekliyor`, text: "Onaylanınca stok değişir: geçişten önce onaylayın ya da iptal edin." }
          : { title: `${nolar.length} sayım onay bekliyor`, text: `Sayım ${liste}. Onaylanınca stok değişir: geçişten önce onaylayın ya da iptal edin.` };
      },
      /** `kalir` / `bekle`: DenemeUyarisi (eski kasa sürümünde deneme bitince stok silinir) */
      denemede: {
        title: "Kasa hâlâ deneme kipinde",
        kalir: "Denemede kapanan günler panele gelmez: gerçek satış başlamadan kasada denemeyi bitirin. Sayım ve mal kabuller kalır, yalnız deneme satışları silinir.",
        bekle: "Denemede kapanan günler panele gelmez. Denemeyi henüz bitirmeyin: stoğu koruyan kasa sürümünü bekleyin.",
      },
      sonuc: "Geçiş günü stoğu değiştirmez ve satışı durdurmaz. Satılan ürün Mağaza'nın stoğundan düşer; orada yoksa stok eksiye iner.",
      onay: "Stok bu haldeyken geçiş gününü kaydetmek istiyorum",
    },
    /** Geçiş gününün etkileri, kafede: her kasada aynı olanlar */
    etki: {
      kasaRaporu: "Kasa raporu bu günden itibaren AsilPOS'un gün sonuyla açılır: o günün gönderimi geldiyse form kendiliğinden dolar (kaydetmez), Z bölümü \"AsilPOS gün sonu (Z)\" olur ve eski kasa Z fotoğrafı istenmez; kayıtlı rapor, günden güne görünüm, e-posta ve WhatsApp AsilPOS'tan farklı yazılanları gösterir.",
      gecRapor: "Geç kasa raporu bu günden itibaren AsilPOS'un gün sonuyla girilir (gelmediyse yazarkasa Z fotoğrafıyla); kasa raporu girilmemiş günün ciro ve açık günü AsilPOS'un Z'sinden sayılır, gün yine \"rapor yok\" görünür.",
      kapaliGun: "\"Kafe kapalıydı\" için bu günden itibaren AsilPOS'un satışlı gün sonu kanıttır: o gün kapalı onaylanamaz, işaretliyse kalkar.",
      satislar: "Ürün satışları bu günden itibaren AsilPOS'un gün sonlarından gelir: Satışlar, Tutarlılık, Ürünler, Analiz ve Genel bakış onları ay toplamı olarak sayar. Bu günden sonraki aylara yüklenen eski kasa ürün listesi sayılmaz (silinmez); geçiş ayında eski kasa ürün listesi geçiş gününden önceki günler içindir.",
      komisyon: "Komisyon & hakediş bu günden itibaren her yemek kartının ve platformun satışını AsilPOS'un ödeme türlerinden kart kart alır (ödeme türünün kanalı AsilPOS'ta seçili olmalı); yazdığınız ekstre yine önce gelir.",
      ikram: "Ürün ikramı bu günden itibaren AsilPOS'ta işaretlenir: AsilPOS'un ikramları Tutarlılık'ın kayıtlı tüketimine, Zayi & ikram'a ve kasa e-postasına girer; gün sonu gelen günde panele girilmiş ürün ikramı sayılmaz, yenisi girilmez. Hammadde ikramı ve zayi panelde kalır.",
      deneme: `AsilPOS'tan gelen bu günden önceki günler deneme sayılır: Ayarlar'da görünür, ürün satışları sayılmaz, Kasa raporu yazılmaz. ${YAZILMIS_RAPOR_KALIR}`,
      fiyatlar: "Kasadaki fiyatlar bu günden itibaren yalnız siteye bağlı olmayan ve fiyatı bu günden sonra panelde değişen ürünler içindir ve yalnız yöneticinin işidir (AsilPOS'ta ürün fiyatını kasiyer değiştiremez; personele görev düşmez): siteye bağlı ürünün yeni fiyatını AsilPOS siteden kendisi alır, Kasaya işle'de, zilde ve Bugün'de görünmez. Eski kasada değişecek fiyatlar kaydedilmeye devam eder, yalnız gizlenir: geçiş günü kaldırılır ya da ileri alınırsa eksiksiz geri gelir.",
      adlar: "Metinler bu günden itibaren eski kasa yerine AsilPOS der: Bugün'ün ve zilin akşam kasa satırı (AsilPOS'ta Günü kapat), Kasa raporu, e-posta ve WhatsApp karşılaştırmaları, kapalı gün kartı; aylık rapor etiketleri (Genel bakış, Gelir-gider, Tutarlılık, Ürünler, Analiz, dışa aktarım, Claude) ayın kasasıyla, geçiş ayında \"Kasa (eski kasa 1–9 · AsilPOS 10–30)\".",
    },
    /** Tahmini stok (her AsilPOS kasasının; src/lib/stock-estimate.ts); `sube` tamlayan ekiyle */
    stok: (sube: string) =>
      `${sube} tahmini stoğu (Stok sayımı › Tahmini stok) bu günden itibaren AsilPOS'un satışlarını, ikram ve zayisini son ay sonu sayımından düşer; kritik eşiğe inen malzeme Genel bakış ve Bugün'de söylenir.`,
    kapsam: (sube: string, otekiler: string) => `Bunların hepsi yalnız ${sube} kasası içindir (her AsilPOS kasasının kendi geçiş günü vardır): ${otekiler}`,
    eskiKasalar: (subeler: readonly string[]) =>
      `${subeler.join(" ve ")} kasası eski kasa olarak kalır; eski kasa kaydı artık çekilmez (canlı bağlantı kaldırıldı), saklanan eski kayıtlar Kasa'da okunur; Kasa raporu, geç rapor, ürün satış listesi, ürün ikramı ve kasadaki fiyatlar orada bugünkü gibidir; Komisyon & hakediş o kasaların raporlarını kasa raporu kuralıyla ekler.`,
    baskaKasaYok: "Başka şubenin kasası bundan etkilenmez: her AsilPOS kasasının kendi geçiş günü vardır.",
    /** Mağazanın listesi (switch.ts switchEffects) */
    magaza: {
      gunSonlari: "Satışlar ve Kasa raporu bu günden itibaren AsilPOS'un gün sonlarından gelir.",
      deneme: "AsilPOS'tan gelen bu günden önceki günler deneme sayılır: ürün satışları sayılmaz, Kasa raporu yazılmaz.",
      fiyatlar: "Kasadaki fiyatlar mağazanın kataloğundan gelir: fiyat panelde değişince kasa yenisini kendisi alır.",
      geriye: "Gün sonra geriye alınırsa aradaki günler toplamlara girer. Kapanmış bir ayın günlerini değiştiren gün kaydedilmez.",
      ileri: "Gün sonra ileri alınırsa aradaki günlerin ürün satışları sayılmaz; o günlere yazılmış Kasa raporları kalır ve sayılır. O günler denemeyse raporlarını silin.",
    },
  },
  en: {
    sorun: {
      gecersiz: "Choose a valid day",
      erken: (gun) => `The switch-over day can’t be before ${gun}`,
      gec: (gun) => `The switch-over day can be at most ${cogul(gun, "day", "days")} ahead`,
    },
    degisti: (sube, once, sonra) => `${sube ? `${sube}: ` : ""}Switch-over day to AsilPOS: ${once} → ${sonra}`,
    yok: "none",
    yokEskiKasa: "none (the old till still counts)",
    kart: {
      baslik: "Switch-over day to AsilPOS",
      aciklama: "From this day the branch’s ends of day count from AsilPOS. A change that affects a closed month isn’t saved.",
      asilposDegil: "A switch-over day can only be chosen for a branch whose till software is AsilPOS.",
    },
    form: {
      etiket: "Switch-over day to AsilPOS",
      ipucu: `The first business day you use AsilPOS on the till. If it is left empty, the days that arrive from AsilPOS count as a trial: product sales aren’t counted and no Cash report is written. ${RAPOR_KALIR_EN}`,
      kaydet: "Save the switch-over day",
      kaldir: "Remove the switch-over day",
      vazgec: "Cancel",
      degisiklikYok: "No changes",
    },
    pencere: {
      baslik: (gun) => `Switch-over day ${gun}`,
      kaydediliyor: "Saving…",
      kaydet: "Save",
      kaldir: "Remove",
      buGunden: "From this day the till’s figures come from AsilPOS:",
      baglantiYok: "Not connected: no AsilPOS days arrive until a key is entered",
      kaldirinca: `Every day from AsilPOS becomes a trial: product sales aren’t counted. ${RAPOR_KALIR_EN}`,
      aylar: (aylar) => `Months with days whose source changes: ${aylar}.`,
      ayYok: "No past day changes (the day is ahead).",
      silinmez: "No record is deleted; you can change or clear the date later.",
    },
    stokUyari: {
      ozetYok: { title: "The till hasn’t reported its stock yet", text: "How much there is on the Shop floor isn’t known. The till sends its summary when the day is closed and when it applies a document." },
      magazaBos: (an, depoda, bekleyen) => {
        const [birim, onu] = depoda && bir(depoda) ? ["unit", "it"] : ["units", "them"];
        const tasi = "to the Shop floor with a stock transfer before selling.";
        const satilacaksa = `to sell ${onu} on the Shop floor, use a stock transfer.`;
        const depodakiler = `The products are in the stockroom (${depoda} ${birim}): move them ${tasi}`;
        const sonra = () => {
          if (!bekleyen) return depoda ? depodakiler : "Complete the opening count or a goods receipt before selling.";
          const { magazaya, depoya } = bekleyen;
          if (depoda && depoya === "uygulaninca") return `After that, the stockroom will have ${depoda} ${birim}: ${magazaya ? satilacaksa : `move ${onu} ${tasi}`}`;
          if (magazaya) return depoda && `The stockroom has ${depoda} more ${birim}: ${satilacaksa}`;
          return depoda ? depodakiler : `${depoya === "uygulaninca" ? "After that" : "Once it’s approved"}, move the products ${tasi}`;
        };
        return { title: "Shop floor stock is 0", text: [`As of the till’s summary of ${an}.`, bekleyen && `${bekleyen.cumle}.`, sonra()].filter(Boolean).join(" ") };
      },
      sayim: (nolar) => {
        const liste = nolar.map((n) => `#${n}`).join(", ");
        return nolar.length === 1
          ? { title: `Count ${liste} is waiting for approval`, text: "Approving it changes the stock: approve or cancel it before the switch." }
          : { title: `${nolar.length} counts are waiting for approval`, text: `Counts ${liste}. Approving them changes the stock: approve or cancel them before the switch.` };
      },
      denemede: {
        title: "The till is still in training mode",
        kalir: "Days closed in training mode don’t reach the panel: end the trial on the till before real sales start. Counts and goods receipts stay; only trial sales are deleted.",
        bekle: "Days closed in training mode don’t reach the panel. Don’t finish the trial yet: wait for the till version that keeps the stock.",
      },
      sonuc: "The switch-over day doesn’t change the stock and doesn’t stop sales. A product sold goes down from the Shop floor stock; if there is none there, the stock goes below zero.",
      onay: "I want to save the switch-over day with the stock as it is",
    },
    etki: {
      kasaRaporu:
        "From this day the Cash report opens with AsilPOS’s end of day: once that day has arrived, the form fills itself in (without saving), the Z section becomes “AsilPOS end of day (Z)” and no photo of the old till’s Z is needed; the saved report, the day-by-day view, the email and WhatsApp show anything that was entered differently from AsilPOS.",
      gecRapor:
        "From this day a late Cash report is entered with AsilPOS’s end of day (if it hasn’t arrived, with a photo of the cash register’s Z); a day without a Cash report takes its revenue and counts as open from AsilPOS’s Z, and still shows “No report”.",
      kapaliGun: "From this day an AsilPOS end of day with sales is the proof for “Café was closed”: that day can’t be approved as closed, and if it is marked closed, the mark is removed.",
      satislar:
        "From this day product sales come from AsilPOS’s ends of day: Sales, Consistency, Products, Analysis and Overview count them as monthly totals. An old till product list uploaded for a later month isn’t counted (nor deleted); in the month of the switch, the old till product list is for the days before the switch-over day.",
      komisyon:
        "From this day Commissions & payouts takes the sales of every meal card and platform separately from AsilPOS’s payment types (the payment type’s channel must be chosen in AsilPOS); a statement you enter still comes first.",
      ikram: "From this day product comps are marked in AsilPOS: they go into the recorded usage in Consistency, into Waste & comps and into the Cash report email; on a day whose end of day has arrived, product comps entered in the panel aren’t counted and new ones can’t be entered. Ingredient comps and waste stay in the panel.",
      deneme: `Days from AsilPOS before this day count as a trial: they show in Settings, but product sales aren’t counted and no Cash report is written. ${RAPOR_KALIR_EN}`,
      fiyatlar:
        "From this day prices on the till are only about products that aren’t linked to the site and whose price changes in the panel after this day, and only an admin deals with them (a cashier can’t change a product’s price in AsilPOS; staff get no task): AsilPOS takes the new price of a product linked to the site from the site by itself, so it doesn’t appear in Update the till, the bell or Today. Prices to change on the old till are still recorded, only hidden: if the switch-over day is removed or moved later, they all come back.",
      adlar:
        "From this day the texts say AsilPOS instead of the old till: the evening till line in Today and the bell (Close the day in AsilPOS), the comparisons in the Cash report, email and WhatsApp, and the closed day card; the labels of monthly reports (Overview, Income & expenses, Consistency, Products, Analysis, export, Claude) name the till of the month, and in the month of the switch “Till (old till 1–9 · AsilPOS 10–30)”.",
    },
    stok: (sube) => `From this day ${sube} estimated stock (Stock count › Estimated stock) goes down with AsilPOS’s sales, comps and waste, starting from the last month-end count; an ingredient that reaches its low-stock threshold is shown in Overview and Today.`,
    kapsam: (sube, otekiler) => `All of this is only for ${sube} till (every AsilPOS till has its own switch-over day): ${otekiler}`,
    eskiKasalar: (subeler) =>
      `${subeler.join(" and ")} ${subeler.length === 1 ? "till stays the old till" : "tills stay the old till"}; records of the old till are no longer fetched (the live connection was removed), and the ones already stored can be read in Cash; the Cash report, late report, product sales list, product comps and prices on the till work there as they do today; Commissions & payouts adds the reports of those tills by the Cash report rule.`,
    baskaKasaYok: "No other branch’s till is affected: every AsilPOS till has its own switch-over day.",
    magaza: {
      gunSonlari: "From this day Sales and the Cash report come from AsilPOS’s ends of day.",
      deneme: "Days from AsilPOS before this day count as a trial: product sales aren’t counted and no Cash report is written.",
      fiyatlar: "Prices on the till come from the store’s catalogue: when a price changes in the panel, the till picks up the new one by itself.",
      geriye: "If the day is later moved back, the days in between enter the totals. A day that changes days of a closed month isn’t saved.",
      ileri: "If the day is later moved forward, product sales of the days in between aren’t counted; Cash reports already saved for those days stay and still count. If those days were a trial, delete their reports.",
    },
  },
});
