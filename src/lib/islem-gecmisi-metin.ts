import { bir, cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";
import { ortakBicim } from "@/lib/dil/ortak-bicim";

const { num } = ortakBicim("en");

/**
 * İşlem geçmişinin satırı, "Daha eski kayıtlar" ve indirilen listesi (docs/DIL.md › Saklanan metin). İşlemin adı ve ayrıntısı
 * kayıtta Türkçe durur ve öyle gösterilir; çevrilen yalnız çerçevedir: gün, kişi, aracı, tür. Türün eşleştiği sözcükler
 * src/lib/islem-gecmisi.ts'te, Türkçe
 */
export const islemGecmisiMetin = katalog("işlem geçmişi", {
  tr: {
    /** Listenin başında, yalnız İngilizce ekranda (Türkçe ekranda gerek yok) */
    kayitTurkce: "İşlem kayıtları Türkçe tutulur",
    bugun: "Bugün",
    dun: "Dün",
    isletmeGeneli: "İşletme geneli",
    sistem: "Sistem",
    araci: { asistan: "asistan aracılığıyla", sesli: "sesli", yazili: "yazılı" },
    /** Kişi adına asistan; satırda adın iki yanına, düz metinde bütün */
    adina: { bas: "Asistan (adına: ", son: ")" },
    planAdimi: (plan: string, adim: string) => `plan #${plan} · adım ${adim}`,
    /** Asistanın kalıcı izniyle sabah işinde yapılan iş */
    kaliciIzin: (izin: string) => `kalıcı izin #${izin}`,
    tur: {
      silme: "Silinenler",
      karaoke: "Karaoke",
      kullanici: "Kullanıcı ve parola",
      ayar: "Ayarlar",
      parasut: "Paraşüt",
      odeme: "Ödeme ve hatırlatıcı",
      urun: "Ürün ve reçete",
      fatura: "Fatura",
      hammadde: "Hammadde",
      satis: "Satış",
      sayim: "Stok sayımı",
      gider: "Gider ve personel",
      diger: "Diğer",
    },
    aralik: { hafta: "Bu hafta", ay: "Bu ay", "gecen-ay": "Geçen ay", ozel: "Özel aralık" },
    hesapsiz: "Hesabı olmayan kayıtlar (Sistem, eski)",
    csv: { baslik: ["Tarih", "Kişi", "Şube", "İşlem", "Ayrıntı"] as readonly string[], ad: (bas: string, bit: string) => `islem-gecmisi-${bas}-${bit}.csv` },
    eski: {
      araligi: "Tarih aralığı",
      baslangic: "Başlangıç günü",
      bitis: "Bitiş günü",
      tur: "İşlem türü",
      butunIslemler: "Bütün işlemler",
      kisi: "Kişi",
      herkes: "Herkes",
      ipucu: "İşlem, ayrıntı ya da kişi",
      araEtiketi: "Eski kayıtlarda ara",
      ara: "Ara",
      /** Kalın sayının ardı */
      islem: (_n: number) => "işlem",
      dahaVar: " (daha var)",
      yalnizYuklenen: "Yalnız yüklenmiş kayıtlar indirilir",
      csvIndir: "Görünen listeyi CSV indir",
      yukleniyor: "Yükleniyor…",
      dahaFazla: "Daha fazla",
      bos: "Bu aralıkta eşleşen işlem yok",
      bosNe: "Aralığı genişletin ya da süzgeçleri değiştirin.",
      yuklenemedi: "Kayıtlar yüklenemedi",
      yuklenemediNe: "Süzgeçleri kontrol edip yeniden deneyin.",
      yenidenDene: "Yeniden dene",
      iskelet: "Yükleniyor",
    },
  },
  en: {
    kayitTurkce: "Activity entries are kept in Turkish",
    bugun: "Today",
    dun: "Yesterday",
    isletmeGeneli: "Whole business",
    sistem: "System",
    araci: { asistan: "via the assistant", sesli: "voice", yazili: "typed" },
    adina: { bas: "Assistant (for ", son: ")" },
    planAdimi: (plan, adim) => `plan #${plan} · step ${adim}`,
    kaliciIzin: (izin) => `standing permission #${izin}`,
    tur: {
      silme: "Deleted items",
      karaoke: "Karaoke",
      kullanici: "Users and passwords",
      ayar: "Settings",
      parasut: "Paraşüt",
      odeme: "Payments and reminders",
      urun: "Products and recipes",
      fatura: "Invoices",
      hammadde: "Ingredients",
      satis: "Sales",
      sayim: "Stock count",
      gider: "Expenses and staff",
      diger: "Other",
    },
    aralik: { hafta: "This week", ay: "This month", "gecen-ay": "Last month", ozel: "Choose dates" },
    hesapsiz: "Entries without an account (System, old)",
    csv: { baslik: ["Date", "Person", "Branch", "Activity", "Details"], ad: (bas, bit) => `activity-log-${bas}-${bit}.csv` },
    eski: {
      araligi: "Date range",
      baslangic: "Start day",
      bitis: "End day",
      tur: "Type of entry",
      butunIslemler: "All entries",
      kisi: "Person",
      herkes: "Everyone",
      ipucu: "Entry, details or person",
      araEtiketi: "Search older entries",
      ara: "Search",
      islem: (n) => (bir(n) ? "entry" : "entries"),
      dahaVar: " (there are more)",
      yalnizYuklenen: "Only the entries loaded so far are downloaded",
      csvIndir: "Download this list as CSV",
      yukleniyor: "Loading…",
      dahaFazla: "Load more",
      bos: "No matching entries in this period",
      bosNe: "Choose a longer period or change the filters. Entries are kept in Turkish, so search with Turkish words.",
      yuklenemedi: "The entries couldn’t be loaded",
      yuklenemediNe: "Check the filters and try again.",
      yenidenDene: "Try again",
      iskelet: "Loading",
    },
  },
});

/** "Daha eski kayıtlar"ın retleri (src/server/actions/islem-gecmisi.ts); eylem iletisi olarak kaydedildiği için ayrı katalog */
export const islemGecmisiHata = katalog("işlem geçmişi retleri", {
  tr: {
    ikiGun: "Başlangıç ve bitiş gününü seçin",
    tarih: "Geçersiz tarih",
    sira: "Başlangıç günü bitişten sonra olamaz",
    uzun: (gun: number) => `Aralık en çok ${gun} gün olabilir`,
    aralik: "Geçersiz aralık",
    tur: "Geçersiz işlem türü",
    kisi: "Geçersiz kişi",
    arama: "Arama çok uzun",
    sayfa: "Geçersiz sayfa",
  },
  en: {
    ikiGun: "Choose the start and end days",
    tarih: "Invalid date",
    sira: "The start day can’t be after the end day",
    uzun: (gun) => `The period can be ${cogul(num(gun), "day", "days")} at most`,
    aralik: "Invalid period",
    tur: "Invalid type of entry",
    kisi: "Invalid person",
    arama: "The search is too long",
    sayfa: "Invalid page",
  },
});
