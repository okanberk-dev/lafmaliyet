/**
 * Yöneticinin gördüğü şubelerin konsoldaki metinleri (docs/ROLLER.md › Şubelerle sınırlı yönetici): "Gördüğü şubeler" alanı,
 * onay pencerelerinin cümleleri ve şube sayfasındaki "Şubenin yöneticileri". Kural ve cümleyi kuran işlevler
 * src/lib/yonetici-kapsami.ts'te; seçimin ret metinleri src/lib/yonetici-metin.ts'te
 */

import { bir, cogul } from "./dil/cogul";
import { hataKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";

/** "Gördüğü şubeler" alanı (KAPSAM_ALANI); SECIN taslağın hatası olarak da döner (taslakSecimi) */
export const kapsamAlaniMetin = katalog("gördüğü şubeler", {
  tr: {
    ETIKET: "Gördüğü şubeler",
    SECILI: "Seçili şubeler",
    SECIN: "Seçin: yönetici bütün şubeleri mi, yalnız seçtiğiniz şubeleri mi görsün?",
    TUM_IPUCU: "Bütün şubeleri, işletme geneli ekranları ve ileride açılacak şubeleri görür.",
    SECILI_IPUCU: "Yalnız işaretlediğiniz şubeleri görür. Yeni açılan şubeyi görmez.",
    TL_GRUBU: "Türk lirası şubeleri",
    YURT_DISI_GRUBU: "Yurt dışı şubeleri",
    GENEL_ACIK: "İşletme geneli ekranlar (ürün kataloğu, tedarikçiler, cari, vergi, nakit planı) açık: Türk lirası şubelerinin hepsi seçili.",
    DEGISTIR: "Şubeleri değiştir",
    KAYDET: "Şubeleri kaydet",
  },
  en: {
    ETIKET: "Branch access",
    SECILI: "Selected branches",
    SECIN: "Choose: should the admin see all branches or only the ones you select?",
    TUM_IPUCU: "Sees all branches, the screens for the whole business and any branch opened later.",
    SECILI_IPUCU: "Sees only the branches you tick. Doesn’t see a newly opened branch.",
    TL_GRUBU: "Turkish lira branches",
    YURT_DISI_GRUBU: "Branches abroad",
    GENEL_ACIK: "Screens for the whole business (product catalogue, suppliers, supplier accounts, tax, cash plan) are open: all Turkish lira branches are selected.",
    DEGISTIR: "Change branches",
    KAYDET: "Save branches",
  },
});
hataKaydet({ tr: kapsamAlaniMetin.tr.SECIN, en: kapsamAlaniMetin.en.SECIN });

/** Alanın altındaki satır, seçimin adı ve onay pencerelerinin cümleleri */
export const kapsamCumleMetin = katalog("yöneticinin şubeleri", {
  tr: {
    kapaliSube: (ad: string) => `${ad} (kapalı)`,
    hicbiri: "hiçbir şube",
    genelKapali: "İşletme geneli ekranlar kapalı kalır.",
    genelEksik: (adlar: string, _kac: number) => `İşletme geneli ekranlar kapalı kalır: ${adlar} seçili değil.`,
    butunSubeleri: "bütün şubeleri",
    yalniz: (adlar: string, kac: number) => `yalnız ${adlar} ${kac === 1 ? "şubesini" : "şubelerini"}`,
    kapananBaglanti: (kac: number) => `Artık görmeyeceği şubelerin hesaplarına açılmış ${kac} davet ya da parola bağlantısı da kapanır; gerekirse yenisini gönderin.`,
    hepsi: {
      baslik: "Bütün şubeleri görsün mü?",
      govde: (ad: string) => `${ad} bütün şubeleri ve işletme geneli ekranları görecek; başka işletmelerin şubeleri de buna dahil. Açık oturumları kapanır.`,
      dugme: "Bütün şubeleri ver",
    },
    degisir: {
      baslik: (ad: string) => `${ad}: şubeleri değişsin mi?`,
      govde: (ad: string, subeleri: string) => `${ad} ${subeleri} görecek. Açık oturumları kapanır, yeniden giriş yapar.`,
    },
    /** Şubeyi kapatma pencerelerinin uyarısı */
    tekSubesi: (ad: string) => `Bu şube ${ad} adlı yöneticinin tek açık şubesi: şube kapanınca bu yönetici giriş yapamaz.`,
    tekSubeleri: (adlar: string) => `Bu şube ${adlar} adlı yöneticilerin tek açık şubesi: şube kapanınca bu yöneticiler giriş yapamaz.`,
    cikarma: (ad: string, sube: string, oburleri: string, kac: number) =>
      `${ad} artık ${sube} şubesini görmeyecek; öbür ${kac === 1 ? "şubesi" : "şubeleri"} (${oburleri}) kalır. Açık oturumları kapanır.`,
    sinirlama: (ad: string, sube: string) =>
      `${ad} şu an bütün şubeleri görüyor. Onaylarsanız yalnız ${sube} şubesini görecek; öbür şubeler ve işletme geneli ekranlar ona kapanır. Açık oturumları kapanır.`,
  },
  en: {
    kapaliSube: (ad) => `${ad} (closed)`,
    hicbiri: "no branches",
    genelKapali: "Screens for the whole business stay closed.",
    genelEksik: (adlar, kac) => `Screens for the whole business stay closed: ${adlar} ${bir(kac) ? "isn’t" : "aren’t"} selected.`,
    butunSubeleri: "all branches",
    yalniz: (adlar, kac) => `only the ${adlar} ${bir(kac) ? "branch" : "branches"}`,
    kapananBaglanti: (kac) => `${cogul(kac, "invitation or password link", "invitation or password links")} for accounts in the branches they will no longer see also ${bir(kac) ? "stops" : "stop"} working; send new ones if needed.`,
    hepsi: {
      baslik: "Give access to all branches?",
      govde: (ad) => `${ad} will see all branches and the screens for the whole business, including the branches of other businesses. Their open sessions end.`,
      dugme: "Give all branches",
    },
    degisir: {
      baslik: (ad) => `Change ${ad}’s branches?`,
      govde: (ad, subeleri) => `${ad} will see ${subeleri}. Their open sessions end and they need to sign in again.`,
    },
    tekSubesi: (ad) => `This is the only open branch of the admin ${ad}: when the branch closes, they can’t sign in.`,
    tekSubeleri: (adlar) => `This is the only open branch of the admins ${adlar}: when the branch closes, they can’t sign in.`,
    cikarma: (ad, sube, oburleri, kac) => `${ad} will no longer see the ${sube} branch; their other ${bir(kac) ? "branch" : "branches"} (${oburleri}) ${bir(kac) ? "stays" : "stay"}. Their open sessions end.`,
    sinirlama: (ad, sube) => `${ad} can see all branches now. If you confirm, they will see only the ${sube} branch; the other branches and the screens for the whole business close to them. Their open sessions end.`,
  },
});

/** Şubeler › şube › "Şubenin yöneticileri" (SUBENIN_YONETICILERI) */
export const subeninYoneticileriMetin = katalog("şubenin yöneticileri", {
  tr: {
    BASLIK: "Şubenin yöneticileri",
    ACIKLAMA: "Bu şubeyle sınırlı yöneticiler. Asıl yönetici ve bütün şubeleri gören yöneticiler bu şubeyi zaten görür.",
    BOS: "Bu şubeyle sınırlı yönetici yok.",
    EKLE: "Yönetici ekle",
    VAR_OLAN: "Var olan yöneticiye bu şubeyi ekle",
    CIKAR: "Bu şubeden çıkar",
    SINIRLA: "Yalnız bu şubeyle sınırla",
    KAPALI: "Kapalı şubeye yeni yönetici eklenmez; önce şubeyi açın.",
    EKLENEBILIR_YOK: "Şubelerle sınırlı başka yönetici yok. Bütün şubeleri gören bir yöneticiyi bu şubeyle sınırlamak için listedeki 'Yalnız bu şubeyle sınırla'yı kullanın.",
    YABANCI: "Yurt dışı şubesi yalnız tek başına verilebilir.",
    SON_BASLIK: "Bu, yöneticinin tek şubesi",
    SON_GOVDE:
      "Son şube çıkarılırsa hesap hiçbir şubeyi görmez; boş bir şube listesi hiçbir zaman 'bütün şubeler' sayılmaz. Hesap kullanılmayacaksa erişimini kapatın; başka şubeye geçecekse önce o şubeyi ekleyin.",
    ERISIMI_KAPAT: "Erişimi kapat",
    ZATEN_GORUYOR: "Bu yönetici bütün şubeleri zaten görüyor",
    ZATEN_SINIRLI: "Bu yönetici zaten şubelerle sınırlı; şubelerini listeden değiştirin",
  },
  en: {
    BASLIK: "Admins of this branch",
    ACIKLAMA: "Admins limited to this branch. The primary admin and the admins who see all branches already see this branch.",
    BOS: "No admin is limited to this branch.",
    EKLE: "Add an admin",
    VAR_OLAN: "Add this branch to an existing admin",
    CIKAR: "Remove from this branch",
    SINIRLA: "Limit to this branch only",
    KAPALI: "A new admin can’t be added to a closed branch; open the branch first.",
    EKLENEBILIR_YOK: "There is no other admin limited to branches. To limit an admin who sees all branches to this branch, use “Limit to this branch only” in the list.",
    YABANCI: "A branch abroad can only be given on its own.",
    SON_BASLIK: "This is the admin’s only branch",
    SON_GOVDE:
      "If their last branch is removed, the account sees no branches; an empty branch list never counts as “all branches”. If the account won’t be used, turn off its access; if they are moving to another branch, add that branch first.",
    ERISIMI_KAPAT: "Turn off access",
    ZATEN_GORUYOR: "This admin already sees all branches",
    ZATEN_SINIRLI: "This admin is already limited to certain branches; change their branches in the list",
  },
});
// Eylemin reddi ve formun engeli olarak dolaşanlar (src/server/actions/yonetici-kapsami.ts, src/server/yonetici-hesaplari.ts)
for (const k of ["KAPALI", "YABANCI", "ZATEN_GORUYOR", "ZATEN_SINIRLI"] as const) hataKaydet({ tr: subeninYoneticileriMetin.tr[k], en: subeninYoneticileriMetin.en[k] });
