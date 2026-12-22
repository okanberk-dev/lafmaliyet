/**
 * Dosyadan açılış sayımının (KP-48c) metinleri, şubenin diline göre (KP-21'in düzeni: src/lib/perakende/ice-aktarma-metin.ts).
 * Her metin iki dilde, aynı anahtarlarla; tanınmayan dil Türkçe; İngilizcede Türkçe harf yok. Sorunun metni koddan ve
 * değişkenlerinden kurulur (`{sutun}` sütunun şubenin dilindeki adıyla, sayılar dilin biçimiyle, `{deger}` hücrenin metni).
 * Ekranın metinleri (sayfa, önizleme, sonuç, dosya listesi, eylemin ret kodları) `ekran`da; sayıların yazımı ekranındır
 * (metin hazır biçimli sayıyı alır).
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { katalog } from "../dil/katalog";
import type { SubeDili } from "../sube-tipi";

import { SAYIM_SUTUN_ADLARI, type SatirDurumu, type SayimDosyaHataKodu, type SayimDosyaSorunKodu, type SayimDosyaSorunu, type SayimSutunu } from "./sayim-dosya";

/** Dosyadan sayım ekranının metinleri (sayılar ekranda dilin biçimiyle yazılıp verilir) */
export interface SayimDosyaEkranMetinleri {
  // Sayfa ve sayım ekranının bağlantısı
  baslik: string;
  baglanti: string;
  aciklama: string;
  sayimaDon: string;
  acilisDegil: string;
  kapali: string;
  // Dosya seçimi
  sablonIndir: string;
  sablonAdi: string;
  sablonIpucu: string;
  dosyaSec: string;
  baskaDosya: string;
  kural: string;
  zamanKurali: (saatDilimi: string) => string;
  cokBuyuk: string;
  /** Dosya seçimle okuma arasında değişti ya da okunamıyor: yeniden seçilir */
  dosyaOkunamadi: string;
  okunuyor: string;
  yukleniyor: string;
  geriAliniyor: string;
  dosyaHatasi: string;
  // Önizleme
  onizlemeBaslik: (dosya: string) => string;
  sayac: { gecerli: string; uyari: string; hata: string; urun: string; adet: string };
  aralik: (enErken: string, enGec: string) => string;
  cokSatirli: (n: string) => string;
  onceden: (n: string) => string;
  dosyaNotlari: string;
  satirlar: string;
  satir: (n: string) => string;
  durum: Record<SatirDurumu, string>;
  oncedenYuklendi: string;
  yazilmaz: string;
  kodTuru: { barkod: string; sku: string };
  bolum: string;
  gosterilen: (n: string, toplam: string) => string;
  dahaFazla: (n: string) => string;
  // Yükleme ve sonuç
  atla: (n: string) => string;
  atlaIpucu: string;
  atlaGerekli: string;
  yukle: (n: string) => string;
  yuklenecekYok: string;
  oncedenHepsi: string;
  sonucBaslik: string;
  sonuc: (yazilan: string, onceden: string, atlanan: string) => string;
  yenidenOnizle: string;
  /** Eylemin ret kodunun cümlesi ("genel": veri katmanının cümlesi şubenin dilinde, bilinmiyorsa bu) */
  hata: Record<SayimDosyaHataKodu, string>;
  /** Geri alma isteği yolda düştü (bağlantı) */
  geriAlinamadi: string;
  // Yüklenmiş dosyalar ve geri alma
  dosyalar: string;
  dosyalarBos: string;
  /** Yazımdan sonra liste yenilenemedi (ikincil not; yazım olmuştur) ve yeniden deneme düğmesi */
  listeYenilenemedi: string;
  listeyiYenile: string;
  dosyaDurumu: { yuklendi: string; geri_alindi: string };
  /** `geriAlinan` null: geri alınmış satırı yok */
  dosyaSatiri: (satir: string, geriAlinan: string | null) => string;
  geriAl: string;
  geriAlAdli: (dosya: string) => string;
  geriAlBaslik: string;
  geriAlOnay: (dosya: string, n: string) => string;
  geriAlDugme: string;
  geriAlindi: (dosya: string, n: string) => string;
  vazgec: string;
  kapat: string;
  cikisUyarisi: string;
}

export interface SayimDosyaMetinleri {
  /** Sorun kodunun cümlesi; `{ad}` gibi yerler sorunun değişkenleriyle dolar */
  sorun: Record<SayimDosyaSorunKodu, string>;
  ekran: SayimDosyaEkranMetinleri;
}

const TR: SayimDosyaMetinleri = {
  sorun: {
    tur_desteklenmiyor: ".xlsx ya da .csv dosyası seçin. Eski .xls dosyasını tablo programında açıp .xlsx olarak kaydedin",
    dosya_bos: "Dosya boş",
    veri_yok: "Dosyada sayım satırı yok",
    dosya_cok_buyuk: "Dosya 4 MB'tan büyük: bölün",
    dosya_acilmadi: "Dosya okunamadı: tablo programında açıp .xlsx olarak yeniden kaydedin",
    acilmis_cok_buyuk: "Dosya açılınca çok büyük: kullanılmayan sütunları silin ya da bölün",
    sayfa_yok: "Dosyada dolu sayfa yok",
    baslik_yok: "1. satır sütun adlarını taşımalı (Barkod, Adet, Sayım zamanı)",
    cok_satir: "En çok {en} satır: dosyayı bölün",
    cok_sutun: "En çok 250 sütun",
    tirnak_kapanmadi: "{satir}. satırda açılan tırnak kapanmamış",
    cift_sutun: "{sutun} için iki sütun var ({sutunlar}): birini silin",
    zaman_iki_sutun: "Tarih ve saat tek sütunda olmalı (ör. 2026-12-13 09:30); sütunlar: {sutunlar}",
    kod_sutunu_yok: "Barkod ya da Stok kodu sütunu ekleyin",
    adet_sutunu_yok: "Adet sütunu ekleyin",
    zaman_sutunu_yok: "Sayım zamanı sütunu ekleyin (ör. 2026-12-13 09:30)",
    belge_satir_cok: "Bu dosyayla sayım {en} ürünü aşıyor: bölüm bölüm sayın",
    yok_sayilan_sutunlar: "Yok sayılan sütunlar: {adlar}",
    kodlama_1252: "Dosya UTF-8 değildi, Windows-1252 olarak okundu: özel harfleri denetleyin",
    formul_sonucu: "{sayi} formül hücresinin saklı sonucu kullanıldı",
    gizli_satir: "{sayi} gizli satır da okundu (süzgeç satırı çıkarmaz)",
    okunan_sayfa: "Okunan sayfa: {ad}",
    sayi_hucresi_kod: "{sayi} barkod ya da stok kodu dosyada sayıydı: baştaki sıfırları denetleyin",
    dosya_onceden: "Bu dosya bu sayıma önceden yüklendi: {sayi} satır yeniden yazılmaz",
    kod_yok: "Barkod ya da stok kodu yok",
    hucre_gecersiz: "{sutun} hücresi okunamadı ({deger})",
    bilimsel_gosterim: "Tablo programı barkodu sayıya çevirmiş ({deger}): sütunu Metin yapıp yeniden yazın",
    sayi_kod: "Tablo programı bu kodu sayı olarak saklamış, bozulmuş olabilir: sütunu Metin yapıp yeniden yazın",
    barkod_uzun: "Barkod çok uzun (en çok {en} karakter)",
    bilinmeyen_barkod: "Bilinmeyen barkod: bu mağazanın kataloğunda yok",
    bilinmeyen_sku: "Bilinmeyen stok kodu: bu mağazanın kataloğunda yok",
    adetle_sayilmiyor: "Bu ürün adetle sayılmıyor (metre ya da kilo): sayıma girmez",
    adet_yok: "Adet yok",
    adet_gecersiz: "Adet okunamadı ({deger}): tam sayı yazın",
    adet_kesirli: "Adet kesirli ({deger}): tam sayı yazın",
    adet_eksi: "Adet eksi olamaz",
    adet_binlik: "Adet belirsiz ({deger}): binlik ayırıcı olmadan yazın (ör. 1200)",
    adet_cok: "Adet en çok {en}",
    toplam_cok: "Bu ürünün sayımdaki toplamı {en} adedi aşıyor",
    zaman_yok: "Sayım zamanı yok",
    zaman_gecersiz: "Sayım zamanı okunamadı ({deger}): ör. 2026-12-13 09:30 ya da 13/12/2026 09:30",
    zaman_saatsiz: "Sayım zamanında saat yok ({deger}): saati ekleyin",
    zaman_gun_ay: "Gün önce yazılır (GG/AA/YYYY): ay 12'den büyük olamaz ({deger})",
    zaman_gelecek: "Sayım zamanı gelecekte",
    bolum_gecersiz: "Bölüm en çok {en} karakter olur, yazdırılamayan karakter almaz",
    adet_sifir: "Sıfır yazılmaz: sayılmayan ürünlere onayda karar verilir",
    zaten_sayilmis: "Bu sayımda zaten sayıldı: {sayilan}. Dosya üstüne ekler",
    kapsam_disi: "Sayılan bölümlerin dışında: yine yazılır, onayda işaretli görünür",
    zaman_eski: "Sayım zamanı bir yıldan eski",
  },
  ekran: {
    baslik: "Dosyadan sayım yükle",
    baglanti: "Dosyadan sayım yükle",
    aciklama:
      "Kâğıtta ya da el okuyucusuyla yapılan açılış sayımını bu sayıma ekleyin: her satırda barkod (ya da stok kodu), adet ve sayım zamanı. Satırlar dosyadaki anla yazılır; önce önizlenir, hiçbir şey yazılmadan sorunlar gösterilir.",
    sayimaDon: "Sayıma dön",
    acilisDegil: "Dosyadan yalnız açılış sayımına yüklenir.",
    kapali: "Sayım artık sürmüyor: dosya yalnız sayım sürerken yüklenir ve geri alınır.",
    sablonIndir: "Şablonu indir",
    sablonAdi: "sayim-sablonu.csv",
    sablonIpucu: "Başlıklı boş CSV: Barkod, Stok kodu, Adet, Sayım zamanı, Bölüm. Stok kodu ve Bölüm isteğe bağlı.",
    dosyaSec: "Dosya seç",
    baskaDosya: "Başka dosya seç",
    kural: ".xlsx ya da .csv, en çok 4 MB ve 20.000 satır. Bilinmeyen barkod yazılmaz, nedeniyle listelenir.",
    zamanKurali: (saatDilimi) => `Sayım zamanı tarih ve saattir, gün önce: 13/12/2026 09:30 ya da 2026-12-13 09:30. Saat dilimi yazılmamışsa mağazanın saatiyle (${saatDilimi}) okunur.`,
    cokBuyuk: "Dosya 4 MB'tan büyük: bölün",
    dosyaOkunamadi: "Dosya değişti ya da okunamıyor: yeniden seçin.",
    okunuyor: "Okunuyor…",
    yukleniyor: "Yükleniyor…",
    geriAliniyor: "Geri alınıyor…",
    dosyaHatasi: "Dosya yüklenemez",
    onizlemeBaslik: (dosya) => `Önizleme: ${dosya}`,
    sayac: { gecerli: "geçerli satır", uyari: "uyarılı satır", hata: "sorunlu satır", urun: "ürün", adet: "toplam adet" },
    aralik: (enErken, enGec) => (enErken === enGec ? `Sayım zamanı: ${enErken}` : `Sayım zamanı: ${enErken} ile ${enGec} arası`),
    cokSatirli: (n) => `${n} ürün birden çok satırda: adetleri toplanır`,
    onceden: (n) => `${n} satır bu sayıma önceden yüklendi: yeniden yazılmaz`,
    dosyaNotlari: "Dosya notları",
    satirlar: "Satırlar (önce sorunlular)",
    satir: (n) => `Satır ${n}`,
    durum: { gecerli: "Geçerli", uyari: "Uyarı", hata: "Sorunlu" },
    oncedenYuklendi: "Önceden yüklendi",
    yazilmaz: "Yazılmaz",
    kodTuru: { barkod: "Barkod", sku: "Stok kodu" },
    bolum: "Bölüm",
    gosterilen: (n, toplam) => `${toplam} satırın ${n} tanesi gösteriliyor`,
    dahaFazla: (n) => `Daha fazla göster (${n} satır kaldı)`,
    atla: (n) => `Sorunlu ${n} satırı atla, kalanını yükle`,
    atlaIpucu: "Sorunlu satırlar yazılmaz ve bu listede kalır; dosyayı düzeltip yeniden yükleyebilirsiniz.",
    atlaGerekli: "Yüklemek için sorunlu satırların atlanmasını seçin ya da dosyayı düzeltin.",
    yukle: (n) => `${n} satırı sayıma yükle`,
    yuklenecekYok: "Yüklenecek satır yok",
    oncedenHepsi: "Bu dosya bu sayıma zaten yüklendi: yazılacak yeni satır yok",
    sonucBaslik: "Dosya sayıma yüklendi",
    sonuc: (yazilan, onceden, atlanan) => `${yazilan} satır yazıldı, ${onceden} satır önceden yüklenmişti, ${atlanan} satır atlandı.`,
    yenidenOnizle: "Yeniden önizle",
    hata: {
      genel: "Yüklenemedi. Bağlantıyı denetleyip yeniden deneyin.",
      degisti: "Sayım ya da dosya önizlemeden sonra değişti: yeniden önizleyin",
      atla: "Sorunlu satırlar var: atlanmasını seçin ya da dosyayı düzeltin",
      kapali: "Sayım artık sürmüyor: dosya yalnız sayım sürerken yüklenir ve geri alınır",
      acilis_degil: "Dosyadan yalnız açılış sayımına yüklenir",
      yetki_yok: "Bunu yalnız yönetici ve müdür yapar",
      belge_yok: "Sayım bulunamadı",
      dosya_yok: "Bu dosya bu sayıma yüklenmemiş",
      dosya_secin: "Yüklenecek dosyayı seçin",
      yazilacak_yok: "Yüklenecek satır yok",
    },
    geriAlinamadi: "Geri alınamadı. Bağlantıyı denetleyip yeniden deneyin.",
    dosyalar: "Bu sayıma yüklenen dosyalar",
    dosyalarBos: "Henüz dosya yüklenmedi.",
    listeYenilenemedi: "Bu liste yenilenemedi, eski olabilir. Bağlantıyı denetleyip yeniden deneyin.",
    listeyiYenile: "Listeyi yenile",
    dosyaDurumu: { yuklendi: "Yüklendi", geri_alindi: "Geri alındı" },
    dosyaSatiri: (satir, geriAlinan) => (geriAlinan === null ? `${satir} satır sayımda` : `${satir} satır sayımda, ${geriAlinan} satır geri alındı`),
    geriAl: "Bu dosyayı geri al",
    geriAlAdli: (dosya) => `Bu dosyayı geri al: ${dosya}`,
    geriAlBaslik: "Dosya geri alınsın mı?",
    geriAlOnay: (dosya, n) => `${dosya} dosyasının sayımdaki ${n} satırı geri alınır. Telefonların ve kasanın okuttukları değişmez.`,
    geriAlDugme: "Geri al",
    geriAlindi: (dosya, n) => `${dosya}: ${n} satır geri alındı.`,
    vazgec: "Vazgeç",
    kapat: "Kapat",
    cikisUyarisi: "Yükleme sürüyor. Sayfadan çıkılsın mı?",
  },
};

const EN: SayimDosyaMetinleri = {
  sorun: {
    tur_desteklenmiyor: "Choose an .xlsx or .csv file. For an old .xls file, open it in a spreadsheet app and save it as .xlsx",
    dosya_bos: "The file is empty",
    veri_yok: "The file has no count rows",
    dosya_cok_buyuk: "The file is larger than 4 MB: split it",
    dosya_acilmadi: "The file could not be read: open it in a spreadsheet app and save it as .xlsx again",
    acilmis_cok_buyuk: "The file is too large when unpacked: delete unused columns or split it",
    sayfa_yok: "The file has no sheet with data",
    baslik_yok: "Row 1 must hold the column names (Barcode, Quantity, Counted at)",
    cok_satir: "At most {en} rows: split the file",
    cok_sutun: "At most 250 columns",
    tirnak_kapanmadi: "A quote opened on row {satir} is never closed",
    cift_sutun: "Two columns hold {sutun} ({sutunlar}): delete one",
    zaman_iki_sutun: "Date and time must be in one column (e.g. 2026-12-13 09:30); columns: {sutunlar}",
    kod_sutunu_yok: "Add a Barcode or SKU column",
    adet_sutunu_yok: "Add a Quantity column",
    zaman_sutunu_yok: "Add a Counted at column (e.g. 2026-12-13 09:30)",
    belge_satir_cok: "With this file the count would pass {en} products: count section by section",
    yok_sayilan_sutunlar: "Ignored columns: {adlar}",
    kodlama_1252: "The file was not UTF-8 and was read as Windows-1252: check special characters",
    formul_sonucu: "{sayi} formula cells: their saved results were used",
    gizli_satir: "{sayi} hidden rows were read too (a filter does not remove rows)",
    okunan_sayfa: "Sheet read: {ad}",
    sayi_hucresi_kod: "{sayi} barcodes or SKUs were numbers in the file: check for lost leading zeros",
    dosya_onceden: "This file was already loaded into this count: {sayi} rows are not written again",
    kod_yok: "No barcode or SKU",
    hucre_gecersiz: "The {sutun} cell could not be read ({deger})",
    bilimsel_gosterim: "The barcode was turned into a number by the spreadsheet app ({deger}): format the column as Text and type it again",
    sayi_kod: "The spreadsheet app stored this code as a number and may have changed it: format the column as Text and type it again",
    barkod_uzun: "Barcode too long (at most {en} characters)",
    bilinmeyen_barkod: "Unknown barcode: not in this shop's catalogue",
    bilinmeyen_sku: "Unknown SKU: not in this shop's catalogue",
    adetle_sayilmiyor: "This product is not counted in units (metres or kilograms): it can't go into the count",
    adet_yok: "No quantity",
    adet_gecersiz: "Quantity could not be read ({deger}): write a whole number",
    adet_kesirli: "Quantity has a fraction ({deger}): write a whole number",
    adet_eksi: "Quantity can't be negative",
    adet_binlik: "Quantity is ambiguous ({deger}): write it without a thousands separator (e.g. 1200)",
    adet_cok: "Quantity at most {en}",
    toplam_cok: "This product's total in the count would pass {en}",
    zaman_yok: "No count time",
    zaman_gecersiz: "Count time could not be read ({deger}): e.g. 2026-12-13 09:30 or 13/12/2026 09:30",
    zaman_saatsiz: "The count time has no time of day ({deger}): add the time",
    zaman_gun_ay: "Write the day first (DD/MM/YYYY): the month can't be greater than 12 ({deger})",
    zaman_gelecek: "The count time is in the future",
    bolum_gecersiz: "Section: at most {en} characters, no hidden characters",
    adet_sifir: "Zero is not written: products not counted are decided at approval",
    zaten_sayilmis: "Already counted in this count: {sayilan}. The file adds to it",
    kapsam_disi: "Outside the sections being counted: it is still written and shows as marked at approval",
    zaman_eski: "The count time is more than a year old",
  },
  ekran: {
    baslik: "Load counts from a file",
    baglanti: "Load counts from a file",
    aciklama:
      "Add an opening count done on paper or with a handheld scanner to this count: each row holds a barcode (or SKU), a quantity and the time it was counted. Rows are written at the time in the file. You see a preview first: nothing is written until you load.",
    sayimaDon: "Back to the count",
    acilisDegil: "Only an opening count can be loaded from a file.",
    kapali: "This count is no longer running: files are loaded and undone only while counting.",
    sablonIndir: "Download template",
    sablonAdi: "count-template.csv",
    sablonIpucu: "An empty CSV with the column names: Barcode, SKU, Quantity, Counted at, Section. SKU and Section are optional.",
    dosyaSec: "Choose file",
    baskaDosya: "Choose another file",
    kural: ".xlsx or .csv, at most 4 MB and 20,000 rows. An unknown barcode is not written; it is listed with the reason.",
    zamanKurali: (saatDilimi) => `Counted at is a date and a time, day first: 13/12/2026 09:30 or 2026-12-13 09:30. Without a time zone it is read in the shop's time (${saatDilimi}).`,
    cokBuyuk: "The file is larger than 4 MB: split it",
    dosyaOkunamadi: "The file changed or can't be read: choose it again.",
    okunuyor: "Reading…",
    yukleniyor: "Loading…",
    geriAliniyor: "Undoing…",
    dosyaHatasi: "The file can't be loaded",
    onizlemeBaslik: (dosya) => `Preview: ${dosya}`,
    sayac: { gecerli: "valid rows", uyari: "rows with warnings", hata: "rows with problems", urun: "products", adet: "total quantity" },
    aralik: (enErken, enGec) => (enErken === enGec ? `Counted at: ${enErken}` : `Counted between ${enErken} and ${enGec}`),
    cokSatirli: (n) => `${n} products are on more than one row: their quantities are added up`,
    onceden: (n) => `${n} rows were already loaded into this count: they are not written again`,
    dosyaNotlari: "Notes on the file",
    satirlar: "Rows (problems first)",
    satir: (n) => `Row ${n}`,
    durum: { gecerli: "Valid", uyari: "Warning", hata: "Problem" },
    oncedenYuklendi: "Already loaded",
    yazilmaz: "Not written",
    kodTuru: { barkod: "Barcode", sku: "SKU" },
    bolum: "Section",
    gosterilen: (n, toplam) => `Showing ${n} of ${toplam} rows`,
    dahaFazla: (n) => `Show more (${n} rows left)`,
    atla: (n) => `Skip the ${n} rows with problems and load the rest`,
    atlaIpucu: "Rows with problems are not written and stay in this list; you can fix the file and load it again.",
    atlaGerekli: "To load, tick the box to skip the rows with problems, or fix the file.",
    yukle: (n) => `Load ${n} rows into the count`,
    yuklenecekYok: "No rows to load",
    oncedenHepsi: "This file was already loaded into this count: there are no new rows to write",
    sonucBaslik: "File loaded into the count",
    sonuc: (yazilan, onceden, atlanan) => `${yazilan} rows written, ${onceden} already loaded before, ${atlanan} skipped.`,
    yenidenOnizle: "Preview again",
    hata: {
      genel: "Couldn't load. Check the connection and try again.",
      degisti: "The count or the file changed: preview again",
      atla: "Some rows have problems: tick the box to skip them, or fix the file",
      kapali: "This count is no longer running: files are loaded and undone only while counting",
      acilis_degil: "Only an opening count can be loaded from a file",
      yetki_yok: "Only an admin or a manager can do this",
      belge_yok: "Count not found",
      dosya_yok: "This file was not loaded into this count",
      dosya_secin: "Choose a file to load",
      yazilacak_yok: "There are no rows to load",
    },
    geriAlinamadi: "Couldn't undo. Check the connection and try again.",
    dosyalar: "Files loaded into this count",
    dosyalarBos: "No files loaded yet.",
    listeYenilenemedi: "This list couldn't be refreshed and may be out of date. Check the connection and try again.",
    listeyiYenile: "Refresh the list",
    dosyaDurumu: { yuklendi: "Loaded", geri_alindi: "Undone" },
    dosyaSatiri: (satir, geriAlinan) => (geriAlinan === null ? `${satir} rows in the count` : `${satir} rows in the count, ${geriAlinan} undone`),
    geriAl: "Undo this file",
    geriAlAdli: (dosya) => `Undo this file: ${dosya}`,
    geriAlBaslik: "Undo this file?",
    geriAlOnay: (dosya, n) => `The ${n} rows of ${dosya} are taken out of the count. What phones and tills scanned stays as it is.`,
    geriAlDugme: "Undo",
    geriAlindi: (dosya, n) => `${dosya}: ${n} rows undone.`,
    vazgec: "Cancel",
    kapat: "Close",
    cikisUyarisi: "Loading is in progress. Leave the page?",
  },
};

export const sayimDosyaMetin = katalog<SayimDosyaMetinleri>("sayım dosyası", { tr: TR, en: EN });

/** Şubenin dilindeki metinler; tanınmayan dil Türkçe */
export function sayimDosyaMetinleri(dil: SubeDili | string | null | undefined): SayimDosyaMetinleri {
  return sayimDosyaMetin(dil);
}

/** Dilin sayı biçimi ("en-GB" / "tr-TR") */
export function sayimDosyaYereli(dil: SubeDili | string | null | undefined): string {
  return dil === "en" ? "en-GB" : "tr-TR";
}

/** Sütunun şubenin dilindeki adı (şablon başlığı) */
export function sayimSutunAdi(sutun: string, dil: SubeDili | string | null | undefined): string {
  const a = Object.hasOwn(SAYIM_SUTUN_ADLARI, sutun) ? SAYIM_SUTUN_ADLARI[sutun as SayimSutunu] : null;
  return a ? a[dil === "en" ? "en" : "tr"] : sutun;
}

/** Sorunun şubenin dilindeki cümlesi; `{deger}` değişkende yoksa hücrenin metni */
export function sayimDosyaSorunMetni(s: SayimDosyaSorunu, dil: SubeDili | string | null | undefined): string {
  const yerel = sayimDosyaYereli(dil);
  const p = s.param ?? {};
  return sayimDosyaMetinleri(dil).sorun[s.kod].replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = p[k];
    if (k === "deger" && v === undefined) return s.deger ?? "";
    if (v === undefined) return "";
    if (k === "sutun") return sayimSutunAdi(String(v), dil);
    if (typeof v === "number") return v.toLocaleString(yerel);
    return String(v);
  });
}

/** Dosyadan sayım sayfasının sekme başlığı, şubenin dilinde */
export function sayimDosyaSayfaBasligi(sube: { locale?: string | null } | null | undefined): string {
  return sayimDosyaMetinleri(sube?.locale === "en" ? "en" : "tr").ekran.baslik;
}
