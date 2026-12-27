/**
 * İçgörüler: kurallı notların cümleleri (src/lib/calc/icgoruler.ts) ve kartı (src/app/panel/icgoruler-card.tsx). Tutar, yüzde
 * ve tarihler yazılmış gelir. Hangi notun çıkacağı, sırası ve önemi buradaki metne bakmaz
 */

import { cogul } from "./dil/cogul";
import { katalog } from "./dil/katalog";

export const icgoruMetin = katalog("içgörüler", {
  tr: {
    tumSubeler: (konu: string) => `Tüm şubeler: ${konu}`,
    pencere: {
      buHafta: { ad: "bu haftanın", adi: "Bu hafta", oncekine: "geçen haftaya", onceki: "geçen hafta" },
      gecenHafta: { ad: "geçen haftanın", adi: "Geçen hafta", oncekine: "önceki haftaya", onceki: "önceki hafta" },
      son7: { ad: "son 7 günün", adi: "Son 7 gün", oncekine: "önceki 7 güne", onceki: "önceki 7 gün" },
    },
    ciro: {
      gecenYil: "geçen yılın aynı günlerine",
      konu: (ad: string, neye: string, oran: string, dustu: boolean) => `${ad} cirosu ${neye} göre ${oran} ${dustu ? "düştü" : "arttı"}`,
      rakam: (simdi: string, once: string, fark: string) => `${simdi} (öncesi ${once}, ${fark})`,
      neden: (gunler: string, onceki: string, eksik: boolean) =>
        `${gunler} günlerinin ciro toplamı, ${onceki} ile kıyaslandı${eksik ? " (yalnız iki tarafı da bilinen günler)" : ""}; ciro KDV dahil, ödenmez ve ikram hariç.`,
    },
    fis: {
      azaldi: (oran: string) => `fiş sayısı ${oran} azaldı`,
      ortalamaDustu: (oran: string) => `ortalama fiş ${oran} düştü`,
      artti: (oran: string) => `fiş sayısı ${oran} arttı`,
      arttiOrtalamaDustu: (oran: string, ortalama: string) => `fiş sayısı ${oran} arttı, ortalama fiş ${ortalama} düştü`,
      rakam: (n1: string, n2: string, o1: string, o2: string) => `Fiş ${n1} → ${n2} · ortalama fiş ${o1} → ${o2}`,
      neden: (adi: string, onceki: string) => `${adi} fiş sayısı ve ortalama fiş (ciro ÷ fiş), ${onceki} ile aynı günlerde kıyaslandı.`,
    },
    ikram: {
      konu: (oran: string) => `ödenmez ve ikram oranı ${oran}`,
      rakam: (tutar: string, n: number) => `${tutar} (son ${n} gün)`,
      neden: (gunler: string, orta: string, yuksek: string) =>
        `${gunler} kasa raporlarındaki ödenmez ve ikram tutarı ÷ (ciro + ödenmez ve ikram); eşikler ${orta} dikkat, ${yuksek} önemli.`,
    },
    kasaFarki: {
      konu: (n: number) => `kasa ${n} gün üst üste eksik çıktı`,
      rakam: (toplam: string, son: string) => `Toplam ${toplam} · son rapor ${son}`,
      /** `esik` ayrılma ekiyle: "5 TL'den" */
      neden: (n: number, esik: string, orta: number, yuksek: number) =>
        `Son ${n} kasa raporunda sayılan nakit olması gerekenden ${esik} fazla eksikti; art arda ${orta} günden dikkat, ${yuksek} günden önemli sayılır.`,
    },
    fire: {
      konu: (oran: string) => `zayi maliyeti ciroya oranla ${oran}`,
      neden: (ay: string, orta: string, yuksek: string) =>
        `${ay} ayında kayıtlı zayi (atılan, dökülen, bozulan) malzemenin maliyeti ÷ KDV hariç ciro; eşikler ${orta} dikkat, ${yuksek} önemli.`,
    },
    personel: {
      konu: (oran: string) => `personel gideri ciroya oranla ${oran}`,
      rakam: (hedef: string, ay: string) => `Hedef ${hedef} · ${ay}`,
      neden: (ay: string, yuksek: string) =>
        `${ay} ayında Gelir-gider'deki personel gideri ÷ KDV hariç ciro (İşçilik / ciro raporuyla aynı oran); ${yuksek} ve üstü önemli sayılır.`,
    },
    maliyet: {
      konu: (n: string) => `${n} ürünün maliyet oranı arttı`,
      rakam: (urun: string, once: string, sonra: string) => `En çok: ${urun} ${once} → ${sonra}`,
      neden: (puan: string) =>
        `Fiyatı son 30 günde artan hammaddelerin girdiği ürünlerin maliyet oranı, artıştan önceki hesapla kıyaslandı; ${puan} puandan fazla artanlar sayılır.`,
    },
    marj: {
      konu: (n: string) => `${n} ürünün kâr marjı hedefin altına indi`,
      rakam: (urun: string, once: string, sonra: string) => `En çok: ${urun} marj ${once} → ${sonra}`,
      neden: "Maliyeti artan ürünlerden, artıştan önce hedefteyken şimdi “Dikkat” ya da “Düşük kâr” durumuna geçenler (hedef maliyet oranı Ayarlar'da).",
    },
    gider: {
      kim: (kategori: string) => `“${kategori}” harcaması`,
      /** Günlük yapay zekâ özetine giden başlıkta kategorinin adı yok */
      adsiz: "bir harcama kategorisi",
      ustunde: (oran: string) => `${oran} üstünde`,
      kati: (kat: string) => `${kat} katı`,
      /** `olcu`: ustunde ya da kati; `suren`: ay bitmedi, tutar ayın bugüne kadarki kısmı */
      konu: (kim: string, olcu: string, ay: number, suren: boolean) => `${kim} önceki ${ay} ayın ortalamasının ${suren ? "şimdiden " : ""}${olcu}`,
      rakam: (tutar: string, ay: string, n: number, ortalama: string, fark: string) => `${tutar} · ${ay} (önceki ${n} ayın ortalaması ${ortalama}, ${fark})`,
      aylar: (ay: readonly string[]) => (ay.length > 1 ? `${ay.slice(0, -1).join(", ")} ve ${ay[ay.length - 1]}` : ay.join("")),
      neden: (aylar: string, ortakHaric: boolean) => `Gelir-gider'deki aynı satırın ${aylar} ortalamasıyla karşılaştırıldı${ortakHaric ? "; işletme geneli kayıtlar sayılmadı" : ""}.`,
    },
    nakit: {
      /** `gun` bulunma ekiyle: "23 Aralık'ta" */
      konu: (gun: string) => `${gun} para yetmeyebilir`,
      isletme: (konu: string) => `İşletme geneli: ${konu}`,
      rakam: (eksi: string, bakiye: string, gunOnce: number) => `Tahmini ${eksi} · bakiye ${bakiye} (${gunOnce ? `${gunOnce} gün önce` : "bugün"} girildi)`,
      neden: "Nakit planı: o güne kadar planlanan ödemeler, beklenen satış girişi ve son girilen bakiye ile hesaplandı.",
    },
    tukenen: {
      konu: (urun: string, hafta: number, gun: number) => `${urun} son ${hafta} haftada ${gun} ayrı gün Tükendi yapıldı`,
      rakam: (gun: number, son: string) => `${gun} gün · son kez ${son}`,
      /** `subesiz`: "Tümü" seçiliyken yapılan (şubesiz) işaretler de sayıldı */
      neden: (subesiz: boolean): string =>
        subesiz
          ? "Panelin Tükenenler kartından yapılan işaretler sayıldı; kasada ve sitede kapatılanlar bu sayıda yok."
          : "Panelin Tükenenler kartından bu şube seçiliyken yapılan işaretler sayıldı; “Tümü” seçiliyken, kasada ve sitede kapatılanlar bu sayıda yok.",
    },
    karaoke: {
      konu: (nerede: string, oran: string) => `karaoke ${nerede} arası ${oran} dolu`,
      rakam: (oran: string, genel: string) => `Bu saatlerde ${oran} · genel doluluk ${genel}`,
      neden: "Son 4 haftanın en boş saatleri; bugün sayılmaz.",
    },
    bak: {
      kasa: "Kasa raporları",
      zayi: "Zayi ve ikram",
      kayip: "Kayıp önleme",
      iscilik: "İşçilik / ciro",
      zamlar: "Ürünler › zamlar",
      gelirGider: "Gelir-gider",
      nakit: "Nakit planı",
      gecmis: "İşlem geçmişi",
      doluluk: "Karaoke doluluğu",
    },
    kart: {
      baslik: "İçgörüler",
      onem: { yuksek: "Önemli", orta: "Dikkat", dusuk: "Bilgi" },
      nereyeBak: (yer: string) => `Nereye bak: ${yer}`,
      aciklama: "Son günlerin rakamlarından çıkan notlar; seçili aydan bağımsız.",
      aciklamaKisa: "Son günlerin en önemli notları.",
      notSayisi: (n: number) => `${n} not`,
      onemliSayisi: (n: number) => `${n} önemli`,
      ozetNotu: "Günün özeti · yapay zekâ, yalnız aşağıdaki notlardan yazdı",
      bos: "Şu an öne çıkan bir değişiklik yok: son günler öncekilerle benzer.",
      veriYok: "Karşılaştırma yapacak kadar kasa verisi henüz yok; birkaç hafta rapor girilince notlar burada görünür.",
      hepsiGenelBakista: (n: number) => `Tüm ${n} not Genel bakış'ta`,
      ayrintiGenelBakista: "Genel bakış'ta ayrıntısı",
      dahaAz: "Daha az göster",
      tumu: (n: number) => `Tümü (${n} not daha)`,
    },
  },
  en: {
    tumSubeler: (konu) => `All branches: ${konu}`,
    pencere: {
      buHafta: { ad: "this week’s", adi: "This week’s", oncekine: "last week", onceki: "last week" },
      gecenHafta: { ad: "last week’s", adi: "Last week’s", oncekine: "the week before", onceki: "the week before" },
      son7: { ad: "the last 7 days’", adi: "The last 7 days’", oncekine: "the previous 7 days", onceki: "the previous 7 days" },
    },
    ciro: {
      gecenYil: "the same days last year",
      konu: (ad, neye, oran, dustu) => `${ad} revenue ${dustu ? "fell" : "rose"} ${oran} compared with ${neye}`,
      rakam: (simdi, once, fark) => `${simdi} (before ${once}, ${fark})`,
      neden: (gunler, onceki, eksik) =>
        `Total revenue for ${gunler}, compared with ${onceki}${eksik ? " (only the days known on both sides)" : ""}; revenue includes VAT and leaves out no-charge items and comps.`,
    },
    fis: {
      azaldi: (oran) => `number of receipts fell ${oran}`,
      ortalamaDustu: (oran) => `average receipt fell ${oran}`,
      artti: (oran) => `number of receipts rose ${oran}`,
      arttiOrtalamaDustu: (oran, ortalama) => `number of receipts rose ${oran}, average receipt fell ${ortalama}`,
      rakam: (n1, n2, o1, o2) => `Receipts ${n1} → ${n2} · average receipt ${o1} → ${o2}`,
      neden: (adi, onceki) => `${adi} number of receipts and average receipt (revenue ÷ receipts), compared day by day with ${onceki}.`,
    },
    ikram: {
      konu: (oran) => `no-charge and comp share ${oran}`,
      rakam: (tutar, n) => `${tutar} (last ${cogul(n, "day", "days")})`,
      neden: (gunler, orta, yuksek) =>
        `No-charge and comp amount in the cash reports for ${gunler} ÷ (revenue + no-charge and comps); ${orta} counts as attention, ${yuksek} as important.`,
    },
    kasaFarki: {
      konu: (n) => `cash was short ${cogul(n, "day", "days")} in a row`,
      rakam: (toplam, son) => `Total ${toplam} · last report ${son}`,
      neden: (n, esik, orta, yuksek) =>
        `In the last ${cogul(n, "cash report", "cash reports")}, counted cash was short by more than ${esik}; ${cogul(orta, "day", "days")} in a row counts as attention, ${yuksek} as important.`,
    },
    fire: {
      konu: (oran) => `waste cost is ${oran} of revenue`,
      neden: (ay, orta, yuksek) =>
        `Cost of ingredients recorded as waste in ${ay} (thrown away, spilled, spoiled) ÷ revenue excl. VAT; ${orta} counts as attention, ${yuksek} as important.`,
    },
    personel: {
      konu: (oran) => `staff costs are ${oran} of revenue`,
      rakam: (hedef, ay) => `Target ${hedef} · ${ay}`,
      neden: (ay, yuksek) =>
        `Staff costs in Income & expenses for ${ay} ÷ revenue excl. VAT (the same ratio as the Labour / revenue report); ${yuksek} and above counts as important.`,
    },
    maliyet: {
      konu: (n) => `cost ratio rose for ${cogul(n, "product", "products")}`,
      rakam: (urun, once, sonra) => `Most affected: ${urun} ${once} → ${sonra}`,
      neden: (puan) =>
        `Cost ratio of products using ingredients whose price rose in the last 30 days, compared with the ratio before the rise; increases of more than ${cogul(puan, "point", "points")} count.`,
    },
    marj: {
      konu: (n) => `profit margin fell below target for ${cogul(n, "product", "products")}`,
      rakam: (urun, once, sonra) => `Most affected: ${urun} margin ${once} → ${sonra}`,
      neden: "Products whose cost rose and that were on target before the rise but are now “Attention” or “Low profit” (the target cost ratio is in Settings).",
    },
    gider: {
      kim: (kategori) => `spending on “${kategori}”`,
      adsiz: "spending in one category",
      ustunde: (oran) => `${oran} above`,
      kati: (kat) => cogul(kat, "time", "times"),
      konu: (kim, olcu, ay, suren) => `${kim} is ${suren ? "already " : ""}${olcu} the average of the previous ${cogul(ay, "month", "months")}`,
      rakam: (tutar, ay, n, ortalama, fark) => `${tutar} · ${ay} (average of the previous ${cogul(n, "month", "months")} ${ortalama}, ${fark})`,
      aylar: (ay) => (ay.length > 1 ? `${ay.slice(0, -1).join(", ")} and ${ay[ay.length - 1]}` : ay.join("")),
      neden: (aylar, ortakHaric) => `Compared with the ${aylar} average of the same row in Income & expenses${ortakHaric ? "; business-wide records are not counted" : ""}.`,
    },
    nakit: {
      konu: (gun) => `money may run short on ${gun}`,
      isletme: (konu) => `Whole business: ${konu}`,
      rakam: (eksi, bakiye, gunOnce) => `Estimated ${eksi} · balance ${bakiye} (entered ${gunOnce ? `${cogul(gunOnce, "day", "days")} ago` : "today"})`,
      neden: "Cash plan: based on payments planned up to that day, expected sales and the last balance entered.",
    },
    tukenen: {
      konu: (urun, hafta, gun) => `${urun} was marked sold out on ${cogul(gun, "day", "different days")} in the last ${cogul(hafta, "week", "weeks")}`,
      rakam: (gun, son) => `${cogul(gun, "day", "days")} · last on ${son}`,
      neden: (subesiz) =>
        subesiz
          ? "Counts marks made from the panel’s Sold out card; closures at the till or on the site are not included."
          : "Counts marks made from the panel’s Sold out card with this branch selected; closures made under “All branches”, at the till or on the site are not included.",
    },
    karaoke: {
      konu: (nerede, oran) => `karaoke is ${oran} full ${nerede}`,
      rakam: (oran, genel) => `These hours ${oran} · overall ${genel}`,
      neden: "The quietest hours of the last 4 weeks; today is not counted.",
    },
    bak: {
      kasa: "Cash reports",
      zayi: "Waste & comps",
      kayip: "Loss prevention",
      iscilik: "Labour / revenue",
      zamlar: "Products › price rises",
      gelirGider: "Income & expenses",
      nakit: "Cash plan",
      gecmis: "Activity log",
      doluluk: "Karaoke occupancy",
    },
    kart: {
      baslik: "Insights",
      onem: { yuksek: "Important", orta: "Attention", dusuk: "Info" },
      nereyeBak: (yer) => `Where to look: ${yer}`,
      aciklama: "Notes from the figures of the last few days; they don’t depend on the selected month.",
      aciklamaKisa: "The most important notes of the last few days.",
      notSayisi: (n) => cogul(n, "note", "notes"),
      onemliSayisi: (n) => `${n} important`,
      ozetNotu: "Summary of the day · written by AI from the notes below only",
      bos: "Nothing stands out right now: the last few days are similar to the ones before.",
      veriYok: "There isn’t enough till data to compare yet; notes appear here after a few weeks of reports.",
      hepsiGenelBakista: (n) => `All ${cogul(n, "note", "notes")} in Overview`,
      ayrintiGenelBakista: "Details in Overview",
      dahaAz: "Show less",
      tumu: (n) => `All (${n} more)`,
    },
  },
});
