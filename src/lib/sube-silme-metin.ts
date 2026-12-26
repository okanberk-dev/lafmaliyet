import { cogul } from "./dil/cogul";
import { katalog } from "./dil/katalog";

/**
 * Silinenler'in sözleri okuyanın dilinde (sube-silme.ts, src/server/sube-kalici-silme.ts; docs/DIL.md): süre, ad onayı,
 * geri alma ve kalıcı silmenin retleri. Taşıma ve hemen silme (konsolun "Şubeyi sil" kartı) henüz yalnız Türkçe ekrandadır;
 * onların kendi cümleleri sube-silme.ts'te
 */
export const subeSilmeMetin = katalog("Şube silme", {
  tr: {
    adTutmuyor: "Yazdığınız ad şubenin adıyla aynı değil",
    kaldi: (gun: number) => `${gun} gün kaldı`,
    silinebilir: "Kalıcı silinebilir",
    silinemez: (sube: string) => `${sube} silinemez`,
    onceTasiyin: (sube: string) => `${sube} Silinenler'de değil: kalıcı silmeden önce Silinenler'e taşıyın`,
    silinenlerdeDegil: (sube: string) => `${sube} Silinenler'de değil`,
    ayniAd: (sube: string) => `“${sube}” adında başka bir şube var: önce onu yeniden adlandırın`,
    kaliciSilinemez: (sube: string, engeller: string) => `${sube} kalıcı silinemez: ${engeller}`,
    /** Kapanmış ay değişmez: ayların adları, birden çok mu ve hangi iş */
    kapaliAy: (aylar: string, cok: boolean, is: "tasima" | "geri-alma" | "kalici-silme") =>
      `Bu şubenin kapanmış ayda kaydı var (${aylar}) ve kapanmış ay değişmez: önce ${cok ? "o ayları" : "o ayı"} Ayarlar › Dönem kapanışı'ndan açın${
        { tasima: " ya da şubeyi kapalı bırakın", "geri-alma": ", sonra geri alın", "kalici-silme": " ya da şubeyi Silinenler'de bırakın" }[is]
      }`,
  },
  en: {
    adTutmuyor: "The name you typed isn’t the same as the branch’s name",
    kaldi: (gun) => `${cogul(gun, "day", "days")} left`,
    silinebilir: "Can be deleted for good",
    silinemez: (sube) => `${sube} can’t be deleted`,
    onceTasiyin: (sube) => `${sube} isn’t in Deleted branches: move it there before you delete it for good`,
    silinenlerdeDegil: (sube) => `${sube} isn’t in Deleted branches`,
    ayniAd: (sube) => `Another branch is called “${sube}”: rename it first`,
    kaliciSilinemez: (sube, engeller) => `${sube} can’t be deleted for good: ${engeller}`,
    kapaliAy: (aylar, cok, is) =>
      `This branch has records in a closed month (${aylar}) and a closed month doesn’t change: first reopen ${cok ? "those months" : "that month"} in Settings › Period closing${
        { tasima: ", or leave the branch closed", "geri-alma": ", then restore the branch", "kalici-silme": ", or leave the branch in Deleted branches" }[is]
      }`,
  },
});

/** Kalıcı silmeyi durduran kayıtlar: sayısı ve ne yapılacağı (kurallar: src/server/sube-kalici-silme.ts) */
export const kaliciSilmeEngelMetin = katalog("Kalıcı silmenin engelleri", {
  tr: {
    fatura: (n: number) => `Bu şubeye yazılmış ${n} fatura var: önce faturaların şubesini değiştirin (başka şube ya da işletme geneli)`,
    parasut: (n: number) => `${n} fatura bu şubenin Paraşüt hesabından geldi: faturanın kaynağı değişmez, şube kapalı kalır`,
    kasadanCari: (n: number) => `Bu şubenin kasasından ödenmiş ${n} tedarikçi kaydı var (Cari): ödemeyi kasadan çıkandan ayırın ya da silin`,
    ayar: (n: number) => `${n} ayar başka şubede bu şubenin ayarına bağlı ("… ile aynı"): o şubede ayrı ayara geçin`,
    defterDonem: (n: number) => `Bu şubenin stok defterinde ${n} dönem var: stok defteri değişmez ve silinmez, şube Silinenler'de kalır`,
    defterHareket: (n: number) => `Bu şubenin stok defterinde ${n} hareket var: stok defteri değişmez ve silinmez`,
    defterAcilis: (n: number) => `Bu şubenin stok defterinde ${n} açılış eki var: stok defteri değişmez ve silinmez`,
    defterMuhur: (n: number) => `Bu şubenin stok defterinde ${n} yeniden mühür kaydı var: stok defteri değişmez ve silinmez`,
    kontrolListesi: (n: number) => `Başka şube bu şubenin kontrol listesi şablonuyla ${n} liste açmış: o listeler önce silinmeli`,
    urunGecmisi: (n: number) => `Başka şubenin ${n} ürün geçmişi satırı bu şubenin kataloğuna bağlı`,
    satis: (n: number) => `Başka şubenin ${n} satış satırı bu şubenin kataloğuna bağlı`,
    belgeSatiri: (n: number) => `Başka şubenin stok belgesinde bu şubenin kataloğundan ${n} satır var`,
    belgeOkutma: (n: number) => `Başka şubenin stok belgesinde bu şubenin kataloğundan ${n} okutma var`,
    belgeDepo: (n: number) => `Başka şubenin ${n} stok belgesi bu şubenin deposuna bağlı`,
    bolumDepo: (n: number) => `Başka şubenin ${n} bölümü bu şubenin deposuna bağlı`,
    belgeBolum: (n: number) => `Başka şubenin ${n} stok belgesi bu şubenin bölümüne bağlı`,
    bolumOkutma: (n: number) => `Başka şubenin stok belgesinde bu şubenin bölümünden ${n} okutma var`,
    bolumHareketi: (n: number) => `Başka şubenin ${n} bölüm hareketi bu şubenin bölümüne bağlı`,
    bolumHareketiUrun: (n: number) => `Başka şubenin ${n} bölüm hareketi bu şubenin kataloğuna bağlı`,
    bolumHareketiBelge: (n: number) => `Başka şubenin ${n} bölüm hareketi bu şubenin stok belgesine bağlı`,
    yerUrun: (n: number) => `Başka şubenin ${n} yer kaydı bu şubenin kataloğuna bağlı`,
    yerDepo: (n: number) => `Başka şubenin ${n} yer kaydı bu şubenin deposuna bağlı`,
    yerBelge: (n: number) => `Başka şubenin ${n} yer kaydı bu şubenin stok belgesine bağlı`,
    iceAktarma: (n: number) => `Başka şubenin ürün içe aktarmasında bu şubenin kataloğundan ${n} satır var`,
    borcluHarcama: (n: number) => `Bu şubenin ${n} harcaması Tedarikçiler'deki borca bağlı: borcun gider şubesini değiştirin ya da borcu silin`,
    transfer: (n: number) => `Bu şubenin ${n} şubeler arası transfer satırı var: transferin öbür ucu başka şubede, önce transferi geri alın`,
    sinirliYonetici: (n: number) => `${n} etkin yönetici yalnız bu şubeyle sınırlı: Şubenin yöneticileri bölümünden başka şube ekleyin ya da erişimini kapatın`,
    mudur: (n: number) => `${n} müdür hesabı bu şubeye bağlı: Kullanıcılar'da başka şubeye bağlayın ya da rolünü değiştirin`,
    kasadanHarcama: (n: number) => `Başka şubenin ya da işletme genelinin ${n} harcaması bu şubenin kasadan çıkanına bağlı: harcamayı kasadan çıkandan ayırın`,
    gunSonu: (n: number) => `Başka şubenin ${n} AsilPOS gün sonu bu şubenin kasa raporuna bağlı`,
  },
  en: {
    fatura: (n) => `${cogul(n, "invoice is", "invoices are")} recorded for this branch: change the branch of the invoices first (another branch or the whole business)`,
    parasut: (n) => `${cogul(n, "invoice", "invoices")} came from this branch’s Paraşüt account: an invoice’s source can’t change, so the branch stays closed`,
    kasadanCari: (n) => `${cogul(n, "supplier entry", "supplier entries")} paid from this branch’s till (Suppliers): unlink the payment from the till or delete it`,
    ayar: (n) => `${cogul(n, "setting", "settings")} in another branch linked to this branch’s setting (“Same as …”): give that branch its own setting`,
    defterDonem: (n) => `This branch’s stock ledger has ${cogul(n, "period", "periods")}: the stock ledger can’t be changed or deleted, so the branch stays in Deleted branches`,
    defterHareket: (n) => `This branch’s stock ledger has ${cogul(n, "movement", "movements")}: the stock ledger can’t be changed or deleted`,
    defterAcilis: (n) => `This branch’s stock ledger has ${cogul(n, "opening addition", "opening additions")}: the stock ledger can’t be changed or deleted`,
    defterMuhur: (n) => `This branch’s stock ledger was locked again ${cogul(n, "time", "times")}: the stock ledger can’t be changed or deleted`,
    kontrolListesi: (n) => `Another branch opened ${cogul(n, "checklist", "checklists")} from this branch’s template: delete those first`,
    urunGecmisi: (n) => `${cogul(n, "product history line", "product history lines")} of another branch linked to this branch’s catalogue`,
    satis: (n) => `${cogul(n, "sales line", "sales lines")} of another branch linked to this branch’s catalogue`,
    belgeSatiri: (n) => `${cogul(n, "line", "lines")} from this branch’s catalogue in another branch’s stock document`,
    belgeOkutma: (n) => `${cogul(n, "scan", "scans")} from this branch’s catalogue in another branch’s stock document`,
    belgeDepo: (n) => `${cogul(n, "stock document", "stock documents")} of another branch linked to this branch’s stockroom`,
    bolumDepo: (n) => `${cogul(n, "section", "sections")} of another branch linked to this branch’s stockroom`,
    belgeBolum: (n) => `${cogul(n, "stock document", "stock documents")} of another branch linked to this branch’s section`,
    bolumOkutma: (n) => `${cogul(n, "scan", "scans")} from this branch’s section in another branch’s stock document`,
    bolumHareketi: (n) => `${cogul(n, "section move", "section moves")} of another branch linked to this branch’s section`,
    bolumHareketiUrun: (n) => `${cogul(n, "section move", "section moves")} of another branch linked to this branch’s catalogue`,
    bolumHareketiBelge: (n) => `${cogul(n, "section move", "section moves")} of another branch linked to this branch’s stock document`,
    yerUrun: (n) => `${cogul(n, "location record", "location records")} of another branch linked to this branch’s catalogue`,
    yerDepo: (n) => `${cogul(n, "location record", "location records")} of another branch linked to this branch’s stockroom`,
    yerBelge: (n) => `${cogul(n, "location record", "location records")} of another branch linked to this branch’s stock document`,
    iceAktarma: (n) => `${cogul(n, "line", "lines")} from this branch’s catalogue in another branch’s product import`,
    borcluHarcama: (n) => `${cogul(n, "expense", "expenses")} of this branch linked to a debt in Suppliers: change the branch of the debt’s cost or delete the debt`,
    transfer: (n) => `${cogul(n, "transfer line", "transfer lines")} between this branch and another one: the other end is in the other branch, so undo the transfer first`,
    sinirliYonetici: (n) => `${cogul(n, "active administrator", "active administrators")} limited to this branch only: add another branch in the branch’s administrators section or turn off their access`,
    mudur: (n) => `${cogul(n, "manager account", "manager accounts")} linked to this branch: in Users, link them to another branch or change their role`,
    kasadanHarcama: (n) => `${cogul(n, "expense", "expenses")} of another branch or the whole business linked to a payment from this branch’s till: unlink it from the payment`,
    gunSonu: (n) => `${cogul(n, "AsilPOS end of day", "AsilPOS ends of day")} of another branch linked to this branch’s cash report`,
  },
});
