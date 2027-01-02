/**
 * Önceki sayımların toplanması ekranının ve toplama belgesinin metinleri, şubenin diline göre (docs/MAGAZA-STOK.md › Önceki
 * sayımları toplama). Cümlelerde sonda nokta yok. Kesin olmayan rakam için "kesin" denmez: "en az … en çok …", "belgelere göre".
 *
 * Saf: DOM'a ve Next'e bağlı değil
 */

import { bolumAdiMetinleri } from "./bolum-adi-metin";
import type { ToplamaOnayi } from "./bolum-sayimi";
import { katalog } from "../dil/katalog";
import { onayMetinleri } from "./sayim-onay-metin";
import type { SecilmezNedeni, SupheNedeni, ToplanmamaNedeni } from "./sayim-topla";

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const cogul = (n: number, bir: string, cok: string) => `${en(n)} ${n === 1 ? bir : cok}`;
const urunler = (n: number) => cogul(n, "product", "products");
const parca = (n: number) => cogul(n, "piece", "pieces");
const isaretli = (yaz: (n: number) => string) => (n: number) => (n > 0 ? `+${yaz(n)}` : n < 0 ? `−${yaz(-n)}` : "0");
/** İşaretli adet: "+5", "−3", "0" */
export const farkYaz = (n: number, dil: string | null | undefined) => isaretli(dil === "en" ? en : tr)(n);

export interface AcikSayimSozu {
  id: number;
  durum: "sayiliyor" | "kasada" | "incelemede" | "onaylandi";
  tur: "sayim" | "bolum" | "toplama";
}

export interface SayimToplaMetinleri {
  /** Sayım listesindeki düğme */
  dugme: string;
  baslik: string;
  aciklama: string;
  bolumAdi: (n: number) => string;
  yer: string;
  azSayim: string;
  /** Geri çekilen toplamayı kasa önceden uygulamış, arada yenisi yapılmış */
  gec: (id: number) => string;
  secim: {
    baslik: string;
    aciklama: string;
    onceki: (id: number) => string;
    oncekiYazilmadi: (id: number) => string;
    adet: (urun: number, adet: number) => string;
    /** Ürünsüz okutulan barkodlar: ürünü sonradan eklenenler ve hâlâ bekleyenler */
    taninan: (barkod: number, adet: number) => string;
    bekleyen: (barkod: number, adet: number) => string;
    acilis: string;
    kategori: (adlar: string) => string;
    iptal: string;
    geriCekildi: string;
    neden: Record<SecilmezNedeni, string>;
    /** Bölüm listesinin başında: öbür sayımların bölümleri de seçilir */
    liste: string;
    /** `belge`nin bölümünün altında; `sayimlar` eskiden yeniye, sonuncusu geçerli */
    ayniYer: (sayimlar: readonly number[], belge: number) => string;
    /** Yeni bölümün numarasını sayfa açıkken başkası açtı */
    numaraAlindi: (ad: string) => string;
    geriAlinan: (adlar: string) => string;
    bos: string;
  };
  soru: {
    baslik: string;
    ayni: (eski: number, yeni: number, urun: number) => string;
    ayniEvet: string;
    ayniHayir: string;
    /** Sayımdan sonra girilen mal; `duzeltme`: eksik kalanın yerine girilmiş olabilen fiş */
    fis: (tur: "duzeltme" | "mal_kabul" | "transfer", id: number, urun: number, adet: number, yer?: string | null) => string;
    fisEvet: (duzeltme: boolean) => string;
    fisHayir: (duzeltme: boolean) => string;
    /** Yanıtlanmış belgenin listesine sonradan giren ürünler: `adlar` ilk birkaçı, `n` hepsi */
    yeniUrun: (adlar: readonly string[], n: number) => string;
    /** Belgenin ürünleri ayrı yanıtlanacaksa açılan liste; `ayrilan`: işaretli ürün */
    urunUrun: (ayrilan: number) => string;
    /** Listede neyin işaretleneceği; `icinde`: belgenin yanıtı "Evet" */
    isaretle: (icinde: boolean, duzeltme: boolean) => string;
    geldiSayildi: (adet: number, sayilan: number) => string;
    secilmeyen: (id: number, urun: number, silindi: boolean) => string;
    gecerli: string;
    yoksay: string;
  };
  onizleme: {
    baslik: string;
    hesaplaniyor: string;
    listeEski: string;
    yenidenDene: string;
    /** Adetlerin yazılacağı yer */
    yazilacakYer: (yer: string) => string;
    yerAciklama: string;
    taninan: (barkod: number, adet: number) => string;
    taninanSatiri: (adet: number) => string;
    /** Tamamlanmamış girişte de okutulmuş, sayımı stoğa hiç girmemiş mal */
    acikMal: (transfer: boolean, id: number, urun: number, adet: number) => string;
    urun: (n: number) => string;
    artan: (n: number, adet: number) => string;
    azalan: (n: number, adet: number) => string;
    ayni: (n: number) => string;
    cok: (n: number) => string;
    tek: (n: number, fazla: number) => string;
    sayarken: (n: number) => string;
    ayniYer: (n: number) => string;
    ayniYerSatiri: (yeni: number, eski: number) => string;
    gelenMal: string;
    aralik: (az: string, cok: string) => string;
    farkAraligi: (az: string, cok: string) => string;
    neden: Record<SupheNedeni, string>;
    gerisi: string;
    kural: string;
    toplanmayan: (n: number) => string;
    toplanmamaNedeni: Record<ToplanmamaNedeni, string>;
    sayimda: (id: number) => string;
    adet: (n: number) => string;
    tablo: string;
    degisen: string;
    hepsi: string;
    ara: string;
    urunBasligi: string;
    bolumler: string;
    sonra: string;
    toplam: string;
    bugun: string;
    fark: string;
    ozetAn: string;
    ozetYok: string;
    dahaFazla: string;
    kisaldi: (n: number) => string;
    bosListe: string;
    bosArama: string;
  };
  onay: {
    uyari: string;
    geriAlma: string;
    dugme: string;
    bekliyor: string;
    yanitla: (n: number) => string;
    adlar: string;
    degismez: string;
    deneme: string;
    bekleyen: (id: number, ad: string) => string;
    kalan: (n: number) => string;
    acik: (x: AcikSayimSozu) => string;
    acigaGit: (id: number) => string;
  };
  belge: {
    tur: string;
    sayimlar: string;
    kasayaGidiyor: string;
    engel: Record<NonNullable<ToplamaOnayi["engel"]>, string>;
    /** Yazılacak ürünü kalmadığı için kendiliğinden kapanan toplama */
    kapandi: Record<"kasada_yok" | "degisti", string>;
    yazilmayan: (n: number) => string;
    /** İptal ve geri çekme pencereleri */
    iptal: { baslik: string; aciklama: string; nedenler: string[] };
    geriCek: { baslik: string; aciklama: string; nedenler: string[] };
    engelBaslik: string;
    onayla: string;
    onaylaniyor: string;
    bolumde: string;
    sonra: string;
    toplam: string;
    yazilmadi: string;
    kalan: (n: number) => string;
    adlariDegistir: string;
  };
}

const numaralar = (yerel: string, l: readonly number[]) => new Intl.ListFormat(yerel, { type: "conjunction" }).format(l.map((x) => `#${x}`));

export const sayimToplaMetinleri = katalog<SayimToplaMetinleri>("önceki sayımları toplama", {
  tr: {
    dugme: "Sayımları topla",
    baslik: "Önceki sayımları topla",
    aciklama: "Aynı yerin eski sayımları bölüm olur, stok bölümlerin toplamına getirilir",
    bolumAdi: bolumAdiMetinleri.tr.numarali,
    yer: "Toplanan yer",
    azSayim: "Bu yerde toplanabilecek sayım yok: kasanın uyguladığı en az iki sayım gerekir",
    gec: (id) => `#${id} numaralı toplama geri çekilmişti ama kasa onu önceden uygulamış. Stok iki kez düzeltilmiş olabilir: sayımları yeniden toplayın, düzelir`,
    secim: {
      baslik: "Hangi sayımlar toplansın?",
      aciklama: "Her sayım bir bölüm olur. Bir yeri iki kez saydıysanız iki sayıma aynı bölümü seçin: toplanmaz, yenisi geçerli olur. Bölüm adlarını sonra da değiştirebilirsiniz",
      onceki: (id) => `Seçimler önceki toplamadan (#${id}) geldi. Yeniden toplayınca yalnız farkı yazılır`,
      oncekiYazilmadi: (id) => `Bölümler ve seçimler #${id} numaralı toplamadan geldi. O toplama stoğa yazılmadı`,
      adet: (u, a) => `${tr(u)} ürün, ${tr(a)} adet`,
      taninan: (n, a) => `Ürünü sonradan eklenen ${tr(n)} barkod (${tr(a)} adet) da toplanır`,
      bekleyen: (n, a) => `${tr(n)} barkod (${tr(a)} adet) hâlâ ürünlerde yok, toplanmaz`,
      acilis: "Açılış sayımı",
      kategori: (adlar) => (adlar ? `Kategori sayımı: ${adlar}` : "Kategori sayımı"),
      iptal: "İptal edilmişti, stoğa hiç yazılmadı",
      geriCekildi: "Geri çekilmişti, stoğa hiç yazılmadı",
      neden: {
        sayiliyor: "Sürüyor: kasa uygulayınca seçilir",
        kasada: "Kasa yanıtını hazırlıyor: kasa uygulayınca seçilir",
        incelemede: "Onay bekliyor: kasa uygulayınca seçilir",
        onaylandi: "Kasa birazdan uygulayacak, sonra seçilir",
        deneme: "Deneme kipinde sayıldı",
        yanitsiz: "Kasa yanıtlamadan kapandı: o anki stok bilinmiyor",
        bolum: "Bölüm sayımı: bölümleri zaten kayıtlı",
        toplama: "Önceki toplama",
        bolumlu: "Bölümleriyle sayıldı: bölümleri zaten kayıtlı",
        silindi: "Silindi",
      },
      liste: "Başka bir sayımın bölümünü seçerseniz aynı yer iki kez sayılmış olur: toplanmaz, yenisi geçerli olur",
      ayniYer: (l, belge) => `Aynı yer ${l.length > 2 ? l.length : "iki"} kez sayıldı: toplanmaz, ${belge === l.at(-1) ? `sayım ${numaralar("tr", l.slice(0, -1))} yerine bu geçerli` : `sayım #${l.at(-1)} geçerli`}`,
      numaraAlindi: (ad) => `${ad} bu arada başka yer için açıldı: sıradaki numara verildi`,
      geriAlinan: (adlar) => `Arşivden geri alınacak: ${adlar}`,
      bos: "Toplanacak sayımları seçin",
    },
    soru: {
      baslik: "Önce bunları yanıtlayın",
      ayni: (eski, yeni, n) => `Sayım #${eski} ve #${yeni}: ${tr(n)} ürün ikisinde de var. Aynı yer iki kez mi sayıldı?`,
      ayniEvet: "Aynı yer: yenisi geçerli",
      ayniHayir: "Ayrı bölümler: topla",
      fis: (tur, id, u, a, yer) =>
        tur === "duzeltme"
          ? `Düzeltme girişi #${id}${yer === undefined ? "" : ` (${yer ?? "Mağaza"})`}: ${tr(u)} ürün, ${tr(a)} adet. Sayımda eksik kalan mal mı girildi?`
          : yer !== undefined
            ? `Mal kabul #${id} (${yer ?? "Mağaza"}): burada sayılan ürünlerden ${tr(u)} ürün, ${tr(a)} adet sayımdan sonra oraya girildi. Bu, burada sayılan malın kendisi mi?`
          : `${tur === "transfer" ? "Transfer" : "Mal kabul"} #${id}: sayılan ürünlerden ${tr(u)} ürün, ${tr(a)} adet sayımdan sonra girildi. Bu mal sayılırken burada mıydı?`,
      fisEvet: (duzeltme) => (duzeltme ? "Evet, eksik kalan girildi: bir daha toplanmaz" : "Evet, sayılan adetlerin içinde: bir daha toplanmaz"),
      fisHayir: (duzeltme) => (duzeltme ? "Hayır, yeni mal geldi" : "Hayır, sayımdan sonra geldi"),
      yeniUrun: (adlar, n) => `Önceki yanıtınız ${tr(n)} ürünü kapsamıyor: ${adlar.join(", ")}${n > adlar.length ? ` ve ${tr(n - adlar.length)} ürün daha` : ""}. Yeniden yanıtlayın; öbür ürünlerde koyduğunuz işaretler durur`,
      urunUrun: (n) => (n ? `${tr(n)} ürün ayrı yanıtlandı` : "Bütün ürünler için aynı değil mi? Ürün ürün işaretleyin"),
      isaretle: (icinde, duzeltme) =>
        icinde
          ? `${duzeltme ? "Yeni gelen" : "Sayımdan sonra gelen ya da sayılmayan bir rafa konan"} ürünleri işaretleyin: gelen adet sayılanın üstüne eklenir`
          : `${duzeltme ? "Sayımda eksik kalan" : "Sayılan adetlerin içinde olan"} ürünleri işaretleyin: gelen adet bir daha eklenmez`,
      geldiSayildi: (adet, sayilan) => `${tr(adet)} geldi, ${tr(sayilan)} sayıldı`,
      secilmeyen: (id, n, silindi) => (silindi ? `Silinen Sayım #${id}, ${tr(n)} ürünün stoğunu sonradan değiştirmişti` : `Sayım #${id} seçilmedi ama ${tr(n)} ürünün stoğunu sonradan değiştirdi`),
      gecerli: "Geçerli kalsın: ürünleri toplanmaz",
      yoksay: "Yanlıştı: yok say",
    },
    onizleme: {
      baslik: "Önizleme",
      hesaplaniyor: "Hesaplanıyor",
      listeEski: "Bölüm listesi bu arada değişti, yenileniyor",
      yenidenDene: "Yeniden dene",
      yazilacakYer: (yer) => `Yazılacak yer: ${yer}`,
      yerAciklama: "Yalnız bu yerin stoğu değişir. Bu yere giren ve buradan çıkan mal, transferler dahil, hesaba bir kez katılır",
      taninan: (n, a) => `Ürünü sayımdan sonra eklenen ${tr(n)} barkod (${tr(a)} adet) bu toplama girdi`,
      acikMal: (transfer, id, u, a) => `${transfer ? "Transfer" : "Mal kabul"} #${id} henüz tamamlanmadı ve toplanan ürünlerden ${tr(u)} ürün (${tr(a)} adet) orada da okutulmuş. Aynı malsa önce onu tamamlayın: burada sorulur, iki kez eklenmez`,
      taninanSatiri: (a) => `${tr(a)} adedi sonradan eklenen barkoddan`,
      urun: (n) => `${tr(n)} ürün`,
      artan: (n, a) => `${tr(n)} üründe stok artar (+${tr(a)})`,
      azalan: (n, a) => `${tr(n)} üründe azalır (−${tr(a)})`,
      ayni: (n) => `${tr(n)} ürün aynı kalır`,
      cok: (n) => `${tr(n)} ürün birden çok bölümde bulundu ve arada satıldı ya da mal geldi: az olan yazılır. Kesin olsun isterseniz o bölümleri sonra yeniden sayın`,
      tek: (n, f) => `${tr(n)} ürün tek bölümde bulundu ve arada satıldı ya da mal geldi: yazılan büyük olasılıkla doğru, gerçeği en çok ${tr(f)} adet fazla olabilir`,
      sayarken: (n) => `${tr(n)} ürün sayılırken satılmış ya da malı taşınmış olabilir: yazılan birkaç adet şaşabilir. Kesin olsun isterseniz o bölümü sonra yeniden sayın`,
      ayniYer: (n) => `${tr(n)} ürün aynı yerin yeni sayımında bulunmadı: eski sayımdaki adedi kaldı`,
      ayniYerSatiri: (yeni, eski) => `#${yeni} içinde bulunmadı, #${eski} içindeki adet kaldı`,
      gelenMal: "Arada gelen malın sonraki sayımda sayıldığı kabul edildi; ilk bölüme konduysa stok “en çok” yazan kadardır",
      aralik: (az, cok) => `en az ${az}, en çok ${cok}`,
      farkAraligi: (az, cok) => `stok değişimi en az ${az}, en çok ${cok}`,
      neden: { satis: "Arada satıldı", cikis: "Arada stok çıkışı ya da transfer oldu", mal: "Arada mal geldi", sayarken: "Sayılırken satılmış olabilir", sayimda_mal: "Sayım sürerken mal girdi ya da çıktı", ayni_yer: "Aynı yerin yeni sayımında bulunmadı" },
      gerisi: "Öbür ürünlerin toplamı belgelere göre tam",
      kural: "Belgesi olmayan hareketleri (kaybolan, yer değiştiren, belgesi sonra girilen mal) ve iki sayım arasında aynı ürünün hem satılıp hem iade edildiğini bu hesap göremez; bölümü yeniden saymak düzeltir. Aynı rafı iki kez saydıysanız iki sayıma da aynı bölümü seçin",
      toplanmayan: (n) => `Toplanmayanlar: ${tr(n)}`,
      toplanmamaNedeni: {
        barkod: "Tanınmayan barkod: ürünü kataloğa eklenince bu toplamaya kendiliğinden girer",
        kasada_yok: "Kasada karşılığı yok",
        karisti: "Kasa o sayımda farkını hesaplayamamış",
        adetsiz: "Metreyle ya da kiloyla satılıyor",
        ortak: "Barkodu başka bir ürünle aynı",
        gecerli: "Seçilmeyen ama geçerli sayımda da sayıldı",
        sira: "Okutma saatleri sayımların sırasına uymuyor",
        depo_bolumu: "Bölümündeki mal girişten ya da taşımadan geliyor: bölüm sayımıyla sayın",
        eksi: "Stok sıfırın altına düşerdi",
        onceki: "Seçilen sayımlarda yok: önceki toplamadaki adedi duruyor",
      },
      sayimda: (id) => `sayım #${id}`,
      adet: (n) => `${tr(n)} adet`,
      tablo: "Ürünler",
      degisen: "Değişenler",
      hepsi: "Hepsi",
      ara: "Ürün ya da barkod ara",
      urunBasligi: "Ürün",
      bolumler: "Bölümler",
      sonra: "Sonra çıkan / gelen",
      toplam: "Toplam",
      bugun: "Bugünkü stok",
      fark: "Fark",
      ozetAn: "Bugünkü stok kasanın son bildirdiğidir",
      ozetYok: "Kasa stoğunu henüz bildirmedi: bugünkü stok ve toplam yazılmıyor, fark yine doğru",
      dahaFazla: "Daha fazla göster",
      kisaldi: (n) => `${tr(n)} ürün daha toplanacak, burada yazmıyor`,
      bosListe: "Stoğu değişen ürün yok",
      bosArama: "Aramayla eşleşen ürün yok",
    },
    onay: {
      uyari: "Stok bu toplama göre yazılacak. Eski sayımlar olduğu gibi durur. Kasa uygulayana kadar iptal edebilirsiniz",
      geriAlma: "Kasa uyguladıktan sonra yanlış sayımı çıkarıp yeniden toplayın ya da o bölümü yeniden sayın",
      dugme: "Stoğu topla",
      bekliyor: "Toplanıyor",
      yanitla: (n) => (n === 1 ? "Önce yukarıdaki soruyu yanıtlayın" : `Önce yukarıdaki ${tr(n)} soruyu yanıtlayın`),
      adlar: "Önce bölümleri seçin",
      degismez: "Bu sayımlar zaten toplanmış: yazılacak bir şey yok",
      deneme: "Kasa deneme kipinde: sayımlar kasa gerçek kullanıma geçince toplanır",
      bekleyen: (id, ad) => `${id} numaralı belge (${ad}) kasayı bekliyor: kasa uygulayınca toplayın`,
      kalan: (n) => `Bir seferde sığmayan ${tr(n)} ürün kalır: kasa uygulayınca bir kez daha toplayın`,
      acik: ({ id, durum, tur }) => {
        if (tur === "toplama") {
          return { sayiliyor: `Önceki toplama (#${id}) sürüyor`, kasada: `Önceki toplama (#${id}) kasada: kasa uygulayınca biter`, incelemede: `Önceki toplama (#${id}) onay bekliyor: açıp onaylayın ya da iptal edin`, onaylandi: `Önceki toplama (#${id}) onaylandı: kasa birazdan uygulayacak` }[durum];
        }
        const secilir = tur === "sayim";
        const son = secilir ? "Kasa uygulayınca burada seçilir" : "Kasa uygulayınca toplayın";
        return {
          sayiliyor: `Sayım #${id} sürüyor. Onu bitirip ${secilir ? `“${onayMetinleri("tr").degistirme}” ile ` : ""}onaylayın. ${son}`,
          kasada: `Kasa sayım #${id} için yanıtını hazırlıyor. Birkaç dakika sonra onaylayın. ${son}`,
          incelemede: secilir ? `Sayım #${id} onay bekliyor. “${onayMetinleri("tr").degistirme}” ile onaylayın: stok kısa süre yalnız o sayımı gösterir, toplama bunu düzeltir. ${son}` : `Sayım #${id} onay bekliyor: önce onu onaylayın. ${son}`,
          onaylandi: `Sayım #${id} onaylandı, kasa birazdan uygulayacak. ${son}`,
        }[durum];
      },
      acigaGit: (id) => `Sayım #${id} ekranına git`,
    },
    belge: {
      tur: "Önceki sayımların toplamı",
      sayimlar: "Toplanan sayımlar",
      kasayaGidiyor: "Kasaya gidiyor: kasa açıksa en geç 20 dakikada biter. Hemen olsun isterseniz kasanın Stok ekranında “Panelden belgeleri al” düğmesine iki kez, yarım dakika arayla basın",
      engel: {
        iki_kez: "Kasa bu toplamayı iki kez geri çevirdi: arada stoğu değiştiren bir belge uygulandı. Onaylayınca bir kez daha gönderilir",
        kisi: "Toplayan kişinin yetkisi bu arada değişti: yetkili biri onaylasın",
        degisti: "Sayımlar ya da belgeler bu arada değişti. Bir kez daha onaylayın; olmazsa iptal edip yeniden toplayın",
        deneme: "Kasa deneme kipine geçmiş: bu toplamayı iptal edin, kasa gerçek kullanıma geçince yeniden toplayın",
        kasada_yok: "Ürünlerin hiçbirine yazılamıyor: kasada yoklar ya da stokları sıfırın altına düşerdi. Bu toplamayı iptal edin",
      },
      kapandi: {
        kasada_yok: "Toplama kapandı, stok değişmedi: ürünlerin hiçbiri kasada yok",
        degisti: "Toplama kapandı, stok değişmedi: kasa yanıtlayana kadar sayımlar ya da belgeler değişti, yazılacak ürün kalmadı. Yeniden bakıp yeniden toplayın",
      },
      yazilmayan: (n) => `${tr(n)} ürün yazılmadı, listede “Yazılmadı” yazar. Kasa uygulayınca yeniden toplayın`,
      iptal: { baslik: "Toplama iptal edilsin mi?", aciklama: "Stok değişmez, eski sayımlar olduğu gibi durur. İsterseniz yeniden toplarsınız", nedenler: ["Yanlış bölüm seçildi", "Yanlış sayım seçildi", "Yeniden toplanacak"] },
      geriCek: { baslik: "Onaylı toplama geri çekilsin mi?", aciklama: "Kasa henüz uygulamadıysa stok değişmez, eski sayımlar olduğu gibi durur; isterseniz yeniden toplarsınız. Kasa geri çekmeden önce uyguladıysa toplama geçerli kalır", nedenler: ["Yanlış bölüm seçildi", "Yanlış sayım seçildi", "Kasa bekletiyor"] },
      engelBaslik: "Toplama onay bekliyor",
      onayla: "Onayla",
      onaylaniyor: "Onaylanıyor",
      bolumde: "Bölümlerde",
      sonra: "Sonra",
      toplam: "Toplam",
      yazilmadi: "Yazılmadı",
      kalan: (n) => `Sığmayan ${tr(n)} ürün kaldı: kasa uygulayınca bir kez daha toplayın`,
      adlariDegistir: "Bölüm adlarını değiştir",
    },
  },
  en: {
    dugme: "Add up counts",
    baslik: "Add up earlier counts",
    aciklama: "Earlier counts of the same place become sections, and stock is set to the total of the sections",
    bolumAdi: bolumAdiMetinleri.en.numarali,
    yer: "Place to add up",
    azSayim: "No counts to add up here: at least two counts applied by the till are needed",
    gec: (id) => `Total #${id} was withdrawn, but the till had already applied it. Stock may have been corrected twice: add up the counts again to put it right`,
    secim: {
      baslik: "Which counts should be added up?",
      aciklama: "Each count becomes a section. If you counted one place twice, choose the same section for both counts: they aren't added, the later one is used. You can rename the sections later",
      onceki: (id) => `Your choices come from the last time you added up (#${id}). Adding up again only writes the difference`,
      oncekiYazilmadi: (id) => `The sections and choices come from total #${id}. That total was never written to stock`,
      adet: (u, a) => `${urunler(u)}, ${parca(a)}`,
      taninan: (n, a) => `${cogul(n, "barcode", "barcodes")} (${parca(a)}) added to your products later will be added up too`,
      bekleyen: (n, a) => `${cogul(n, "barcode is", "barcodes are")} still not in your products (${parca(a)}) and won't be added up`,
      acilis: "Opening count",
      kategori: (adlar) => (adlar ? `Category count: ${adlar}` : "Category count"),
      iptal: "Was cancelled, never written to stock",
      geriCekildi: "Was withdrawn, never written to stock",
      neden: {
        sayiliyor: "Still going: you can choose it once the till has applied it",
        kasada: "The till is preparing its answer: you can choose it once the till has applied it",
        incelemede: "Waiting for approval: you can choose it once the till has applied it",
        onaylandi: "The till will apply it shortly, then you can choose it",
        deneme: "Counted in training mode",
        yanitsiz: "Closed before the till answered: stock at that moment is unknown",
        bolum: "Section count: its sections are already saved",
        toplama: "Earlier total",
        bolumlu: "Counted with sections: its sections are already saved",
        silindi: "Deleted",
      },
      liste: "If you choose another count's section, the same place was counted twice: they aren't added, the later one is used",
      ayniYer: (l, belge) =>
        `Same place counted ${l.length > 2 ? `${l.length} times` : "twice"}: not added, ${belge === l.at(-1) ? `this one is used instead of ${l.length > 2 ? "counts" : "count"} ${numaralar("en-GB", l.slice(0, -1))}` : `count #${l.at(-1)} is used`}`,
      numaraAlindi: (ad) => `${ad} was opened for another place in the meantime: this count got the next number`,
      geriAlinan: (adlar) => `Will be restored from the archive: ${adlar}`,
      bos: "Choose the counts to add up",
    },
    soru: {
      baslik: "Answer these first",
      ayni: (eski, yeni, n) => `Counts #${eski} and #${yeni}: ${urunler(n)} ${n === 1 ? "is" : "are"} in both. Was the same place counted twice?`,
      ayniEvet: "Same place: use the later one",
      ayniHayir: "Different sections: add up",
      fis: (tur, id, u, a, yer) =>
        tur === "duzeltme"
          ? `Correction receipt #${id}${yer === undefined ? "" : ` (${yer ?? "Shop"})`}: ${urunler(u)}, ${parca(a)}. Was this stock that the count had missed?`
          : yer !== undefined
            ? `Goods receipt #${id} (${yer ?? "Shop"}): ${urunler(u)} of the ones counted here, ${parca(a)}, entered there after the count. Is this the same stock that was counted here?`
          : `${tur === "transfer" ? "Transfer" : "Goods receipt"} #${id}: ${urunler(u)} of the counted ones, ${parca(a)}, entered after the count. Was this stock already here when it was counted?`,
      fisEvet: (duzeltme) => (duzeltme ? "Yes, it was missed: don't add it again" : "Yes, it's in the counted quantities: don't add it again"),
      fisHayir: (duzeltme) => (duzeltme ? "No, new stock arrived" : "No, it arrived after the count"),
      yeniUrun: (adlar, n) => `Your earlier answer doesn't cover ${urunler(n)}: ${adlar.join(", ")}${n > adlar.length ? ` and ${en(n - adlar.length)} more` : ""}. Answer again; your marks on the other products stay`,
      urunUrun: (n) => (n ? `${urunler(n)} answered separately` : "Not the same for every product? Mark them one by one"),
      isaretle: (icinde, duzeltme) =>
        icinde
          ? `Mark the products that ${duzeltme ? "are new stock" : "arrived after the count or went to a shelf that wasn't counted"}: the received quantity is added to the counted one`
          : `Mark the products that ${duzeltme ? "the count had missed" : "are in the counted quantities"}: the received quantity isn't added again`,
      geldiSayildi: (adet, sayilan) => `${en(adet)} received, ${en(sayilan)} counted`,
      secilmeyen: (id, n, silindi) => (silindi ? `Deleted count #${id} had changed the stock of ${urunler(n)} afterwards` : `Count #${id} isn't chosen, but it changed the stock of ${urunler(n)} afterwards`),
      gecerli: "Keep it: don't add up its products",
      yoksay: "It was wrong: ignore it",
    },
    onizleme: {
      baslik: "Preview",
      hesaplaniyor: "Working it out",
      listeEski: "The section list has changed, loading the new one",
      yenidenDene: "Try again",
      yazilacakYer: (yer) => `Goes into: ${yer}`,
      yerAciklama: "Only this place's stock changes. Goods that came in or left here, transfers included, are counted once",
      taninan: (n, a) => `${cogul(n, "barcode", "barcodes")} (${parca(a)}) added to your products after the count ${n === 1 ? "is" : "are"} included`,
      acikMal: (transfer, id, u, a) => `${transfer ? "Transfer" : "Goods receipt"} #${id} isn't complete yet, and ${urunler(u)} added up here (${parca(a)}) ${u === 1 ? "is" : "are"} scanned there too. If it's the same stock, complete it first: you'll be asked here and it won't be added twice`,
      taninanSatiri: (a) => `${parca(a)} from a barcode added later`,
      urun: (n) => urunler(n),
      artan: (n, a) => `stock goes up for ${en(n)} (+${en(a)})`,
      azalan: (n, a) => `goes down for ${en(n)} (−${en(a)})`,
      ayni: (n) => `${en(n)} ${n === 1 ? "stays" : "stay"} the same`,
      cok: (n) => `${urunler(n)} ${n === 1 ? "was" : "were"} found in more than one section and sold or received in between: the lower figure is written. To be certain, count those sections again later`,
      tek: (n, f) => `${urunler(n)} ${n === 1 ? "was" : "were"} found in one section and sold or received in between: the figure is very likely right, the real one can be up to ${parca(f)} higher`,
      sayarken: (n) => `${urunler(n)} may have been sold or moved while being counted: the figure can be a few pieces off. To be certain, count that section again later`,
      ayniYer: (n) => `${urunler(n)} ${n === 1 ? "wasn't" : "weren't"} found in the later count of the same place: the figure from the earlier count stays`,
      ayniYerSatiri: (yeni, eski) => `Not found in #${yeni}, the figure from #${eski} stays`,
      gelenMal: "Stock received in between is taken as counted in the later count; if it was put in the first section, stock is the “at most” figure",
      aralik: (az, cok) => `at least ${az}, at most ${cok}`,
      farkAraligi: (az, cok) => `stock changes by at least ${az}, at most ${cok}`,
      neden: { satis: "Sold in between", cikis: "Stock removed or transferred in between", mal: "Stock received in between", sayarken: "May have been sold while counting", sayimda_mal: "Stock moved in or out during the count", ayni_yer: "Not found in the later count of the same place" },
      gerisi: "The totals of the other products are complete according to the documents",
      kural: "Movements without a document (lost, moved to another place, document entered later), and a product both sold and returned between two counts, can't be seen here; counting the section again corrects them. If you counted the same shelf twice, choose the same section for both counts",
      toplanmayan: (n) => `Not added up: ${en(n)}`,
      toplanmamaNedeni: {
        barkod: "Unknown barcode: once its product is in the catalogue, it is included here automatically",
        kasada_yok: "Not at the till",
        karisti: "The till couldn't work out the difference in that count",
        adetsiz: "Sold by the metre or by weight",
        ortak: "Shares its barcode with another product",
        gecerli: "Also counted in a count that isn't chosen but still counts",
        sira: "The scan times don't match the order of the counts",
        depo_bolumu: "Its section stock comes from a receipt or a move: use a section count",
        eksi: "Stock would go below zero",
        onceki: "Not in the chosen counts: the figure from the last total stays",
      },
      sayimda: (id) => `count #${id}`,
      adet: (n) => parca(n),
      tablo: "Products",
      degisen: "Changes",
      hepsi: "All",
      ara: "Search product or barcode",
      urunBasligi: "Product",
      bolumler: "Sections",
      sonra: "Out / in since",
      toplam: "Total",
      bugun: "Stock today",
      fark: "Difference",
      ozetAn: "Stock today is what the till last reported",
      ozetYok: "The till hasn't reported its stock yet: stock today and the total aren't shown, the difference is still right",
      dahaFazla: "Show more",
      kisaldi: (n) => `${cogul(n, "more product", "more products")} will be added up but ${n === 1 ? "isn't" : "aren't"} listed here`,
      bosListe: "No product's stock changes",
      bosArama: "No products match your search",
    },
    onay: {
      uyari: "Stock will be set to this total. The earlier counts stay as they are. You can cancel until the till applies it",
      geriAlma: "After the till has applied it, leave out the wrong count and add up again, or count that section again",
      dugme: "Add up stock",
      bekliyor: "Adding up",
      yanitla: (n) => (n === 1 ? "First answer the question above" : `First answer the ${en(n)} questions above`),
      adlar: "First choose the sections",
      degismez: "These counts are already added up: there is nothing to write",
      deneme: "The till is in training mode: counts can be added up once the till is in real use",
      bekleyen: (id, ad) => `Document ${id} (${ad}) is waiting for the till: add up once the till has applied it`,
      kalan: (n) => `${urunler(n)} won't fit this time: add up once more after the till has applied it`,
      acik: ({ id, durum, tur }) => {
        if (tur === "toplama") {
          return { sayiliyor: `The last total (#${id}) is still going`, kasada: `The last total (#${id}) is at the till: it finishes once the till applies it`, incelemede: `The last total (#${id}) is waiting for approval: open it and approve or cancel it`, onaylandi: `The last total (#${id}) is approved: the till will apply it shortly` }[durum];
        }
        const secilir = tur === "sayim";
        const son = secilir ? "You can choose it here once the till has applied it" : "Add up once the till has applied it";
        return {
          sayiliyor: `Count #${id} is still going. Finish it and approve it${secilir ? ` with “${onayMetinleri("en").degistirme}”` : ""}. ${son}`,
          kasada: `The till is preparing its answer for count #${id}. Approve it in a few minutes. ${son}`,
          incelemede: secilir ? `Count #${id} is waiting for approval. Approve it with “${onayMetinleri("en").degistirme}”: for a short time stock shows only that count, adding up corrects it. ${son}` : `Count #${id} is waiting for approval: approve it first. ${son}`,
          onaylandi: `Count #${id} is approved, the till will apply it shortly. ${son}`,
        }[durum];
      },
      acigaGit: (id) => `Go to count #${id}`,
    },
    belge: {
      tur: "Total of earlier counts",
      sayimlar: "Counts added up",
      kasayaGidiyor: "On its way to the till: if the till is on, it takes 20 minutes at most. To do it now, press “Get panel documents” on the till's Stock screen twice, half a minute apart",
      engel: {
        iki_kez: "The till sent this total back twice: a document that changes stock was applied in between. Approving sends it once more",
        kisi: "The person who added up no longer has permission: someone with permission should approve it",
        degisti: "The counts or documents changed in the meantime. Approve once more; if that doesn't work, cancel it and add up again",
        deneme: "The till has switched to training mode: cancel this total and add up again once the till is in real use",
        kasada_yok: "None of the products can be written: they aren't at the till or their stock would go below zero. Cancel this total",
      },
      kapandi: {
        kasada_yok: "This total was closed, stock hasn't changed: none of the products are at the till",
        degisti: "This total was closed, stock hasn't changed: counts or documents changed before the till answered and nothing was left to write. Add up again",
      },
      yazilmayan: (n) => `${n === 1 ? "1 product wasn't written, it's" : `${en(n)} products weren't written, they're`} marked “Not written” in the list. Add up again once the till has applied it`,
      iptal: { baslik: "Cancel this total?", aciklama: "Stock doesn't change and the earlier counts stay as they are. You can add up again if you like", nedenler: ["Wrong section chosen", "Wrong count chosen", "Adding up again"] },
      geriCek: { baslik: "Withdraw the approved total?", aciklama: "If the till hasn't applied it yet, stock doesn't change and the earlier counts stay as they are; you can add up again. If the till applied it before the withdrawal, the total stays in force", nedenler: ["Wrong section chosen", "Wrong count chosen", "The till keeps waiting"] },
      engelBaslik: "The total is waiting for approval",
      onayla: "Approve",
      onaylaniyor: "Approving",
      bolumde: "In sections",
      sonra: "Since",
      toplam: "Total",
      yazilmadi: "Not written",
      kalan: (n) => `${urunler(n)} didn't fit: add up once more after the till has applied it`,
      adlariDegistir: "Change section names",
    },
  },
});
