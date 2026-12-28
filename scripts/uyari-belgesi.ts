// docs/UYARILAR.md'nin içeriği: uyarı kodlarının listesinden (src/lib/uyari/uyari-metin.ts) ve kodun geçtiği dosyalardan. Belgeyi
// `npm run asistan:bilgi` yazar (scripts/asistan-bilgi.ts), tazeliğini tests/uyari-kodlari.test.ts sınar. Dosya adı yazılır,
// satır numarası yazılmaz: belge her düzenlemede değişmesin. Dosya okur; src altında değil, yayına girmez.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { EMEKLI_KODLAR, KODLAR, uyariMetin, type UyariBilgisi, type UyariDuzeyi, type UyariKodu } from "../src/lib/uyari/uyari-metin";

/** Listenin kendisi ve ondan üretilenler: kodun "yeri" değildir */
const SAYILMAZ = new Set(["src/lib/uyari/uyari-metin.ts", "src/lib/assistant/knowledge-data.ts"]);

/** Kod → geçtiği dosyalar (yorumlar sayılmaz) */
export function uyariKaynaklari(kok: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of readdirSync(join(kok, "src"), { recursive: true, encoding: "utf8" }).sort()) {
    const yol = relative(kok, join(kok, "src", f)).split(sep).join("/");
    if (!/\.tsx?$/.test(yol) || SAYILMAZ.has(yol)) continue;
    const kaynak = readFileSync(join(kok, yol), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
    for (const kod of new Set([...kaynak.matchAll(/["'`]([PKU]-\d{3})\b/g)].map((m) => m[1]))) out.set(kod, [...(out.get(kod) ?? []), yol]);
  }
  return out;
}

const DUZEY: Record<UyariDuzeyi, string> = {
  bilgi: "bilgi (iş oldu)",
  uyari: "uyarı (iş sürüyor, bir şey eksik)",
  hata: "hata (iş yapılmadı ya da ekran açılamadı)",
  dur: "dur (paranın ya da kaydın sonucu belirsiz)",
};
const KIM: Record<UyariBilgisi["kim"], string> = { kisi: "uyarıyı gören kişi", yonetici: "yönetici", sahip: "panelin sahibi", gelistirici: "geliştirici (Kopyala'nın metniyle)" };
const KAYDA: Record<UyariBilgisi["kayda"], string> = {
  evet: "evet",
  denenir: "denenir, veritabanına ya da panele ulaşılamıyorsa yazılamaz; o zaman tek iz kopyalanan metin ve sunucu günlüğüdür",
  hayir: "hayır",
};
const ALANLAR: readonly [RegExp, string][] = [
  [/^P-1/, "Veritabanı (P-1xx)"],
  [/^P-2/, "Bağlantı ve sürüm (P-2xx)"],
  [/^P-3/, "Kayıt kısıtı (P-3xx)"],
  [/^P-4/, "Dosya (P-4xx)"],
  [/^P-5/, "Kasadan gelenler (P-5xx)"],
  [/^P-6/, "Dış hizmetler (P-6xx)"],
  [/^P-7/, "Günlük iş ve bildirim (P-7xx)"],
  [/^P-9/, "Tanınmayan hata (P-900, P-901)"],
];

const GIRIS = `# Uyarı kodları

> Bu belge \`src/lib/uyari/uyari-metin.ts\`'ten üretilir (\`npm run asistan:bilgi\`), elle düzenlenmez. \`tests/uyari-kodlari.test.ts\` güncelliğini sınar.

Kişinin kendi düzeltemediği ya da sonucu belirsiz kalan her uyarının sonunda ayraç içinde bir kod yazar: (P-900, kayıt 483920). P-900 uyarının nedenini, kayıt numarası o olayı söyler. "Tutar girin" gibi, kişinin hemen düzelteceği uyarı kod almaz. P panelin, K kasanın (AsilPOS), U AsilPOS Uzaktan'ın kodudur; burada panelin kodları var. Kod dil değişince değişmez.

## Uyarı çıkınca ne yapılır

Kodlu bildirim süresi dolunca kaybolmaz. "Yapılmış olabilir" diyen ya da işin yarıda kaldığını söyleyen uyarı siz kapatana kadar durur; başka bir işi başarmanız ya da başka sayfaya geçmeniz onu kapatmaz. Aynı işi yeniden denediğinizde yeni deneme yapılamazsa da durur, çünkü ilk deneme yazılmış olabilir. İş sonradan olsa bile bazı ekranlarda durur: sayfayı yenileyip kaydın bir kez yazıldığına bakın, sonra uyarıyı kapatın. "Kaydedilmedi" diyen uyarı en az birkaç saniye durur, sonra söylediği geçerli değilse kendiliğinden kapanır: internet gelince "internet yok" uyarısı, siz ekranı kullanmaya devam edip bir işi başarınca veya başka sayfaya geçince ötekiler. Çıkış yapınca hepsi kapanır. Önce uyarının kendisini okuyun: ne olduğunu, nedenini ve ne yapacağınızı söyler. "Kaydedilmedi" yazıyorsa hiçbir şey yazılmamıştır, yeniden girebilirsiniz. "Yapılmış olabilir" yazıyorsa sayfayı yenileyip kaydın orada olup olmadığına bakın; bakmadan yeniden girmeyin, aynı kayıt iki kez yazılabilir. Mağazada belge açarken çıktıysa altındaki bağlantı belge listesini açar.

Çözemediğiniz uyarıyı personel yöneticisine gösterir; yönetici **Kopyala**'ya dokunup metni geliştiriciye gönderir. Kopyalanan metinde yalnız kodun başlığı, kayıt numarası, uyarının çıktığı ekranın yolu, saat, panelin sürümü, şubenin adı, cihazın türü ve kişinin rolü vardır; ad, tutar, telefon, adres ve parola yoktur. Başka sayfaya geçip sonra kopyalasanız da metin uyarının çıktığı yeri yazar. Metin panoya alınamazsa seçili bir kutuda gösterilir. Kopyalayamazsanız kodu ve kayıt numarasını söylemeniz ya da ekranın fotoğrafını göndermeniz yeter.

Yönetici aynı kodu ya da numarayı [Ayarlar › Hata kaydı](/panel/ayarlar#hatalar)'ndaki arama kutusuna yazar: kodun anlamı ve hatanın ayrıntısı çıkar, çözülmüş satırlar da bulunur. Bir satır son 5 numarasını tutar; numara bulunmazsa aynı kodlu satırlar gösterilir, saatine bakılır.

Müşterinin gördüğü ekranda (QR menü) kod ve neden yazmaz.
`;

/** Belgenin tamamı; `kaynaklar`: uyariKaynaklari */
export function uyarilarBelgesi(kaynaklar: ReadonlyMap<string, readonly string[]>): string {
  const kodlar = Object.keys(KODLAR) as UyariKodu[];
  const bolum = ([kalip, ad]: (typeof ALANLAR)[number]): string => {
    const icinde = kodlar.filter((k) => kalip.test(k));
    if (!icinde.length) return "";
    return `\n## ${ad}\n${icinde.map(satir).join("")}`;
  };
  const satir = (kod: UyariKodu): string => {
    const [tr, en, b]: [(typeof uyariMetin.tr.kod)[UyariKodu], (typeof uyariMetin.en.kod)[UyariKodu], UyariBilgisi] = [uyariMetin.tr.kod[kod], uyariMetin.en.kod[kod], KODLAR[kod]];
    return `
### ${kod} · ${tr.baslik}

- İngilizcesi: ${en.baslik}
- Anlamı: ${tr.neden}
- Ne yapmalı: ${tr.yap}
- Kim çözer: ${KIM[b.kim]}
- Düzey: ${DUZEY[b.duzey]}
- Hata kaydına yazılır mı: ${KAYDA[b.kayda]}
- Teknik nedeni: ${b.teknik}
- Koddaki yeri: ${(kaynaklar.get(kod) ?? []).map((f) => `\`${f}\``).join(", ")}
`;
  };
  const emekli = Object.entries(EMEKLI_KODLAR);
  return `${GIRIS}${ALANLAR.map(bolum).join("")}${emekli.length ? `\n## Artık kullanılmayan kodlar\n\n${emekli.map(([k, b]) => `- ${k} · ${b}`).join("\n")}\n` : ""}`;
}
