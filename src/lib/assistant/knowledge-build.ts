/*
 * Panel asistanının bilgi tabanının derlenmesi (saf; scripts/asistan-bilgi.ts yazar, tests/panel-asistani.test.ts
 * tazeliğini sınar). docs/*.md belgeleri `##` başlıklarından bölümlere ayrılır, markdown ve geliştirici ayrıntısı (kod
 * blokları, dosya yolları, işlev adları) atılır, her bölüm kısaltılır. Sonuç src/lib/assistant/knowledge-data.ts'e
 * TS modülü olarak gömülür: sunucu paketine kendiliğinden girer (docs/ klasörü Next'in işlev izine girmez; çalışma
 * anında dosya okunmaz), testler doğrudan içe aktarır. Belge değişince `npm run asistan:bilgi` yeniden yazar; unutulursa
 * test düşer.
 */

import { ESKI_URUN_ADI } from "@/lib/asilpos/eski-adlar";

export interface KnowledgeSection {
  /** Belgenin dosya adı (ör. KASA-RAPORU.md) */
  doc: string;
  /** Belgenin başlığı ("Gün sonu kasa raporu") */
  docTitle: string;
  /** Bölümün başlığı (giriş bölümünde belgenin başlığı) */
  title: string;
  /** İlgili ekran (bölümde geçen ilk /panel yolu, yoksa belgenin) */
  path: string | null;
  /** Bölümün sadeleşmiş metni (en çok SECTION_MAX karakter) */
  text: string;
}

/** Geliştirici belgeleri: kurulum, tasarım dili, API ayrıntıları, eski plan. Asistanın bilgisine girmez */
export const EXCLUDED_DOCS = [
  "DEPLOY.md",
  "TASARIM.md",
  "PROMPT-VE-PLAN.md",
  "KOYU-TEMA.md",
  "MODPOS-API.md",
  "modpos-kasa-foyu-api.md",
  "parasut-api-spec.md",
  "hesap-sozlesmesi.md",
  "YAZARKASA-Z.md",
  "SENKRON.md",
  // Perakende kataloğunun tasarım notu (tablo, sütunlar, göç, testler); kullanıcıya dönük kısa paragrafı SUBE.md'de
  "PERAKENDE-KATALOG.md",
  // Mağaza stok belgesinin tasarım notu (tablolar, durum makinesi, kör sayım, testler; KP-46a); ekranı gelince (KP-48, KP-49)
  // kullanıcıya dönük kısa paragrafı ayrıca yazılır
  "MAGAZA-STOK.md",
  // Mağaza stok belgelerinin kasa sözleşmesi (uçlar, alanlar, hata kodları); kullanıcıya dönük tek cümlesi ASILPOS.md'de
  "MAGAZA-STOK-SOZLESME.md",
  // Panelden kaldırılan özelliğin belgesi (26 Ekim 2026): asistan kalkmış ekranı anlatmasın
  "MAL-SIPARISI.md",
  // Asistanın işlem kataloğu (geliştirici belgesi: eylem adları, uyarlayıcılar); kullanıcıya dönük özeti ASISTAN.md'de
  "ASISTAN-ISLEMLER.md",
  // Para biçimi araçlarının geliştirici kılavuzu (bir ekranı para birimine hazırlamak); kullanıcıya dönük kuralı SUBE.md'de
  "PARA-BICIMI.md",
  // Ad değişikliğinde eski adla kalan tek satırlık yönlendirme (docs/ASILPOS.md'ye): bilgisi yeni belgede
  `${ESKI_URUN_ADI.toUpperCase()}.md`,
] as const;

/**
 * Panelden kaldırılan ekranlar (docs/MAL-SIPARISI.md; tests/hizli-siparis-kaldirildi.test.ts): öteki belgelerde bunları
 * anan satır ve başlığında "kaldırıldı" yazan bölüm bilgi tabanına girmez, böyle bir yol bölümün ekranı olmaz. Asistan
 * kalkmış ekranı anlatmaz, ona bağlantı vermez. Katlanmış metinde (küçük harf, aksansız; fold) aranır.
 */
const REMOVED = /hizli[ -]sayim|mal[ -]siparis|siparis taslag/;
const REMOVED_SECTION = /\(kaldirildi\)|; kaldirildi\)/;

/** Küçük harf, ı → i, aksansız (knowledge.ts foldText ile aynı) */
const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");

/** Geliştiriciye yönelik bölümler (başlığa göre) */
const DEV_SECTION = /\(teknik\)|^test|^dosyalar|^kod\b|geliştirici|migration|^uç(lar)?\b|^api\b|^ortam değişken|\(prompt\)|\bprompt\b|^(npm run )?db:/i;

export const SECTION_MAX = 1500;
/** Bölüm başına en çok parça (uzun teknik bölümlerin sonu düşer) */
export const SECTION_CHUNKS = 4;

/**
 * Satır içi kod: panel yolu ve düz sözcük kalır; işlev, tablo, dosya, ortam değişkeni adı düşer. Düşen parçanın yerine
 * DROP işareti konur (aşağıda): çevresindeki ayraç ve noktalama, düşen parça bilinerek temizlenir (tidyDropped)
 */
function inlineCode(code: string): string {
  if (/^\/panel[\w/#?=&-]*$/.test(code)) return code;
  // Belge göndermesi ("`docs/FIYATLAR.md` › …") burada düşmez: devDetail onu belgenin adına çevirir ya da düşürür
  if (/^(?:[\w.-]+\/)*[\w.-]+\.md$/.test(code)) return code;
  if (/^[\p{Ll}\d çğıöşü'’ .,:%-]+$/u.test(code) && !/[._]\w/.test(code) && code.length <= 40) return code;
  // Kullanıcının gördüğü ileti ya da formül ("Geçen hafta kasa cirosu 68.900 ₺ · önceki 4 haftaya göre %12 az", "ciro ÷
  // (1 + satış KDV)"): en az dört sözcük, Türkçe harf ya da ₺, kod işareti (süslü/köşeli ayraç, alt çizgi, eğik çizgi,
  // camelCase, nokta ile bağlı ad) yok
  if ((code.match(/ /g)?.length ?? 0) >= 3 && /^[^{}<>=_\\/$|#@*[\]`~^]+$/.test(code) && !/[a-z][A-Z]|[A-Za-z]\.[A-Za-z]/.test(code) && /[çğıöşüÇĞİÖŞÜ₺]/.test(code))
    return code;
  return DROP;
}

/**
 * Düşen geliştirici ayrıntısının (kod alıntısı, dosya yolu, uç adresi) yerinde geçici işaret (özel kullanım karakteri,
 * belgelerde geçmez). Kod önce işaretle değiştirilir, sonra tidyDropped çevresini toparlar; böylece "( )", "(,; ,)",
 * ",,", "ile değişir;,;" gibi kalıntılar ve yalnız etiketi kalan parçalar ("sözleşme", "sitedeki belge") metne sızmaz.
 */
const DROP = "\uE000";
const D = DROP;
/**
 * Durum ekli düşen kod ("`x`'e", "`x`'te", "`x`'ten", "`x`'le", "`x`'i") cümlenin öznesi değildir: DROP'un ardına bu işaret
 * konur, yan cümle kuralı ("özneyi düşen yan cümle düşer") onu atlar ("; `log`'a yalnız maliyet satırı yazılır" → "; yalnız
 * maliyet satırı yazılır" doğru kalır). İlgi eki ("`x`'in alanı") işaretlenmez: sahibi düşen ad yanlış özneye bağlanır
 */
const OBL = "\uE001";
const OBLIQUE = /^['’](?:n?[dt][ae](?:n|ki)?|[ny]?[ae]|y?l[ae]|[ny]?[ıiuü])$/u;
/** Düşen parça (durum işaretiyle ya da işaretsiz) */
const DX = `${D}${OBL}?`;

/** Belge adı (docs/ kökünde, dizinsiz): bilgi tabanında varsa belgenin başlığıyla anılır, yoksa düşer */
type DocTitles = ReadonlyMap<string, string>;

/** Harf içeren sözcük sayısı (DROP ve noktalama sayılmaz) */
const wordCount = (s: string) => (s.match(/[\p{L}\d][\p{L}\d'’-]*/gu) ?? []).length;

/**
 * Bir ayraç içi parça bu kadar sözcükten azsa ayraç bütünüyle düşer ("(kod)", "(saf)"). İki sözcük kalır: "(İstanbul
 * günü)", "(gider faturası)", "(yönetici, müdür)" bilgidir; iki sözcüklük etiket + kod ("(kasa deposu X)") etiket kuralıyla gider
 */
const THIN_PAREN_WORDS = 2;
/** Satırda düşen parçadan sonra bu kadar sözcük kalmazsa (ya da düşen parça başına 5 sözcükten az: alan listesi) satır düşer */
const THIN_LINE_WORDS = 3;
/**
 * Düşen parçanın hemen ardındaki bu kadar sözcüklük, rakamsız ayraç onu anlatır ("`POST /api/pos/gun` (gün sonu)"), onunla
 * düşer. Rakamlı ayraç (tarih, kod: "(LM-4b, 24 Kasım 2026)") ve uzun ayraç kalır
 */
const LABEL_PAREN_WORDS = 4;

/**
 * Düşenin ardından gelen edat: nesnesi düşünce cümleyi bozar ("ortamda X ile değişir" → "ortamda ile değişir", "eski değer
 * X olarak eklenir" → "eski değer olarak eklenir": yanlış anlam). Edat da düşer: "ortamda değişir", "eski değer eklenir".
 * Bağlaçlar (ve, ya da) burada değil: onları silmek iki ögeyi birleştirir ("kendi X ya da Getir'in" → "kendi Getir'in")
 */
const POSTPOSITION = "ile|olarak|gibi|yerine|üzerinden|için|göre|kadar|dışında|hariç";

/**
 * Düşen parçaların (DROP) çevresini toparlar: art arda düşenler tek olur; yalnız düşen ya da düşenle etiketten oluşan ayraç
 * ("(; ,)", "(sözleşme X, sitedeki belge Y)") bütünüyle, yoksa yalnız düşen parça ve bağlı ayraç/virgül/noktalı virgül
 * kalkar. Özneyi düşen yan cümle ("X günün son hâlidir"), nesnesi düşen edat ve iki sözcükten kısa kalan cümle de gider.
 * `thinLine` açıksa geriye anlamlı bir şey kalmayan satır ("" döner) düşer.
 */
export function tidyDropped(line: string, thinLine = true): string {
  if (!line.includes(DROP)) return line;
  const endsColon = /:\s*$/.test(line);
  let s = line;
  // Art arda düşen parçalar ("`a`, `b` ve `c`", "`a` › `b`") tek parça; düşenin hemen ardındaki kısa ayraç onu anlatır
  // ("Uçlar: `POST /api/pos/gun` (gün sonu), …": "Uçlar: (gün sonu), …" kalmasın). Uzun ayraç kalır (kendi bilgisi var)
  const run = new RegExp(`${DX}(?:\\s*[,;·/›→+]\\s*|\\s+(?:ve|ile|veya|ya da)\\s+|\\s+)${DX}`, "g");
  const label = new RegExp(`(^|-\\s|·\\s)?${DX}\\s*\\(([^()\\d]*)\\)`, "g");
  for (let prev = ""; prev !== s; ) {
    prev = s;
    // Madde ya da tablo hücresi başında ayraç düşenin okunur adıdır, ayraçsız yerine geçer ("- `zam_etkisi` (Hammadde
    // zamlarının etkisi) ·" → "- Hammadde zamlarının etkisi ·"); başka yerde düşenle gider ("Kod: `a.ts` (saf rapor)" kalmasın)
    s = s
      .replace(run, (m) => (m.endsWith(OBL) ? D + OBL : D))
      .replace(label, (all, pre: string | undefined, inner: string) => (wordCount(inner) > LABEL_PAREN_WORDS ? all : pre !== undefined ? pre + inner.trim() : D));
  }
  // Ayraçlar (içten dışa): düşenden başka bir şey taşımayan ayraç ve etiketten başka bir şey kalmayan ayraç düşer. Düşenle
  // başlayıp onu anlatan yan cümle ("(X = bu, 25 sn)", "(X raporu gösteriyor)": özneyi kaybeden parça yanıltır) ilk
  // noktalı virgüle kadar düşer; ardındaki yan cümleler kendi bilgisidir ("(X korur; düzen yalnız sahibin kararıyla değişir)")
  const subject = new RegExp(`^\\s*${D}\\s*(?:[=→]|\\p{L})[^;]*(?:;\\s*|$)`, "u");
  for (let prev = ""; prev !== s; ) {
    prev = s;
    s = s.replace(/\s*\(([^()]*)\)/g, (all, inner: string) => {
      if (!inner.includes(DROP)) return all;
      const rest = inner.replace(subject, "");
      if (rest !== inner) return rest.trim() && wordCount(rest.split(DROP).join(" ")) >= THIN_PAREN_WORDS ? ` (${rest.trim()})` : "";
      return wordCount(inner.split(DROP).join(" ")) < THIN_PAREN_WORDS ? "" : all;
    });
  }
  // "; sözleşme X", "(ayrıntı Y)", ", sitedeki belge Z": ";", "," ya da "(" sonrası en çok üç sözcüklük etiket + düşen parça; etiket yalnız kalmasın
  s = s.replace(new RegExp(`([;,(]\\s*)(?:\\p{L}[\\p{L}'’]*\\s+){0,2}\\p{L}[\\p{L}'’]*:?\\s+${DX}(?=\\s*[;,.)]|$)`, "gu"), "$1");
  // Nesnesi düşen edat da düşer ("X ile değişir" → "değişir"; yukarıda POSTPOSITION)
  s = s.replace(new RegExp(`(${DX})\\s+(?:${POSTPOSITION})(?=[\\s,;.:)]|$)`, "gu"), "$1");
  // Yan cümlenin öznesi düşmüşse ("…girer; X yazılmaz (…)" → "…girer; yazılmaz": önceki özneye bağlanır, yanlış anlam)
  // yan cümle noktalı virgüle (o da gider), iki noktaya ya da cümle sonuna kadar düşer. Başı: satır, cümle ya da noktalı
  // virgül; iki nokta ardı değil ("Tutarlar: X iskonto öncesi brüt, Y KDV": alan listesinde açıklama kendi başına okunur).
  // Cümle başında kalan yan cümlenin ilk harfi büyür ("…işlemde. X günün son hâlidir; öncekiler…" → "…işlemde. Öncekiler…")
  s = s.replace(
    new RegExp(
      `(^(?:-\\s|\\d{1,3}[.)]\\s)?|[.!?]\\s+|;\\s*)${D}\\s+(?=\\p{Ll})(?:[^;:.!?()]|\\([^()]*\\))*(?:;\\s*(\\p{Ll})?|(?=:|[.!?](?:\\s|$)|$))`,
      "gu",
    ),
    (_all, pre: string, next?: string) => pre + (next && !/;\s*$/.test(pre) ? next.toLocaleUpperCase("tr-TR") : (next ?? "")),
  );
  // Düşenin hemen ardından olumsuz yüklem gelirse ("Z no'su `x`'e yazılmaz" → "Z no'su yazılmaz", "Eski AsilPOS `y`
  // göndermez" → "Eski AsilPOS göndermez") olumsuzluk genişler, yanlış olur: o yan cümle (ayraç içindeyse ayraç içi, virgüle
  // kadar) düşer. Sıralamanın son ögesiyse ("görsel, ad ve `x` yazılmaz") kalır: olumsuzluk öteki ögeler için de doğrudur;
  // "yok sayılır" ve olumsuz koşul ("`x` demezse …") olumsuz yüklem sayılmaz
  s = s.replace(
    new RegExp(
      `(^(?:-\\s|\\d{1,3}[.)]\\s)?|[.!?]\\s+|[,;:(]\\s*)(?:[^,;:.!?()]|\\([^()]*\\))*?(?<!(?:,|(?:^|\\s)(?:ve|veya|ya da))\\s*)${DX}\\s+(?:(?:hiç|asla|artık|da|de|bile)\\s+)?(?:\\p{L}{2,}(?:m[ae]z(?!s[ae])|m[ıiuü]yor|m[ae]mış)\\p{L}*|(?:yok(?:tur)?|değil(?:dir)?)(?=\\s*[,;:.)]|$))(?![\\p{L}])(?:[^,;:.!?()]|\\([^()]*\\))*(?:,\\s*|(?=[;:)]|[.!?](?:\\s|$)|$))`,
      "gu",
    ),
    "$1",
  );
  s = s.split(OBL).join("");
  // Düşenden sonra iki sözcükten az kalan cümle ("Ortam değişkenleri X. Adresler Y." → iki etiket) düşer
  if (thinLine) {
    const marker = /^(?:-\s|\d{1,3}[.)]\s)?/.exec(s)?.[0] ?? "";
    s =
      marker +
      s
        .slice(marker.length)
        .split(/(?<=[.!?])\s+(?=[\p{Lu}"“(])/u)
        .filter((sentence) => !sentence.includes(DROP) || wordCount(sentence.split(DROP).join(" ")) >= THIN_PAREN_WORDS + 1)
        .join(" ");
  }
  // Satırda gerçekten delik bırakan düşenler (ayraçla ve etiketle gidenler sayılmaz)
  const dropped = s.split(DROP).length - 1;
  s = s.split(DROP).join("");
  // Geride kalan noktalama kalıntıları (biri ötekini açığa çıkarabilir: değişmeyene dek)
  for (let prev = ""; prev !== s; ) {
    prev = s;
    s = s
      .replace(/(^|[\s(])['’]\p{Ll}{1,4}(?=[\s.,;:)]|$)/gu, "$1")
      .replace(/[›→]\s*(?=[,;.)]|$)/g, "")
      .replace(/\(\s*[,;:·›→]*\s*\)/g, "")
      .replace(/\(\s*(?:…\s*)?[,;:·]+\s*/g, "(")
      .replace(/\(\s+/g, "(")
      .replace(/\s*[,;:·›→]+\s*\)/g, ")")
      .replace(/([,;])(?:\s*[,;])+/g, "$1")
      .replace(/:\s*([,;])/g, "$1")
      .replace(/\s*·(?:\s*·)+/g, " ·")
      .replace(/^(-\s|\d{1,3}[.)]\s)?(?:[·,;:]\s*|\.\s+)+/, "$1")
      .replace(/[;,]\s*([:;.)])/g, "$1")
      .replace(/[,;]\s*$/, "")
      .replace(/:\s*(\([^()]*\))$/, " $1")
      .replace(/\s+(?:·|[,;])\s*$/, "")
      .replace(/\s+([.,;:)!?])/g, "$1")
      .replace(/([,;:])\s*\./g, ".")
      .replace(/(?<!\.)([.!?])\s*[.:](?=\s|$)/g, "$1")
      .replace(/(?<!\.)\.\.(?![.\d])/g, ".")
      .replace(/[,;]?\s*(?<!\p{L})ör\.(?=\s*[;)]|$)/gu, "")
      .replace(/([.!?])\s*[;,]\s*/g, "$1 ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }
  // Düşen parçanın önündeki "Etiket:" yalnız kalmışsa iki nokta da gider (satır kendisi ":" ile bitmiyordu)
  if (!endsColon) s = s.replace(/:$/, "");
  // Satırın özü düşen ayrıntıysa (alan listesi gibi) geriye kalan kırıntı yanıltır: satır bütünüyle düşer
  // Tablo satırında (hücreler " · " ile) iki sözcük yeter: "- Şube açmak · `createBranch`" → "- Şube açmak"
  const thin = / · /.test(line) ? THIN_LINE_WORDS - 1 : THIN_LINE_WORDS;
  if (thinLine && (wordCount(s) < thin || (dropped >= 3 && wordCount(s) <= 5 * dropped))) return "";
  return s;
}

/**
 * HTML yorumlarını atar. Düzenli ifade değil, tarayıcının kuralı: yorum "<!--" ile açılır, ilk "-->" ya da "--!>" ile
 * kapanır, kapanmayan yorum metnin sonuna kadar sürer. Silme iki parçayı birleştirip yeni bir "<!--" oluşturabilir
 * ("<!<!-- x -->--"): metinde "<!--" kalmayana kadar tekrarlanır (her geçiş en az 4 karakter siler, biter).
 */
export function stripHtmlComments(text: string): string {
  let s = text;
  while (s.includes("<!--")) {
    let out = "";
    let i = 0;
    for (;;) {
      const open = s.indexOf("<!--", i);
      if (open < 0) {
        out += s.slice(i);
        break;
      }
      out += s.slice(i, open);
      const ends = [s.indexOf("-->", open + 4), s.indexOf("--!>", open + 4)].filter((n) => n >= 0);
      if (!ends.length) break;
      const end = Math.min(...ends);
      i = end + (s.startsWith("--!>", end) ? 4 : 3);
    }
    s = out;
  }
  return s;
}

/** Blok başlatan satır (boş, madde, başlık, tablo): satır içi kod ya da bağlantı onun içine taşmaz */
const BLOCK_START = /^\s*$|^\s{0,3}(?:[-*•]|\d{1,3}[.)])\s|^\s{0,3}#|^\s*\|/;

/**
 * Satır sonunda bölünmüş satır içi kod ("`{ ok: true,\n LAFMALIYET_URL }`") ve bağlantı ("[X.md ›\n Y](X.md#y)") önceki
 * satıra eklenir: satır satır işlenince ne kod düşüyor ne bağlantı açılıyordu (ortam değişkeni adı ve "](X.md#…)" sızıyordu)
 */
function joinWrapped(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    const open = prev !== undefined && !/^\s*\||^\s{0,3}#/.test(prev) && ((prev.match(/`/g)?.length ?? 0) % 2 === 1 || /\[[^\]]*$|\]\([^)\s]*$/.test(prev));
    if (open && !BLOCK_START.test(line)) out[out.length - 1] = `${prev.trimEnd()} ${line.trim()}`;
    else out.push(line);
  }
  return out;
}

/**
 * Markdown → düz metin. Belgeler ~120 karakterde satır kırar: paragrafın satırları birleşir; madde, tablo satırı (" · "
 * ile hücreler, başında "- ") ve ara başlık ayrı satırda kalır, paragraflar boş satırla ayrılır. Düşen geliştirici
 * ayrıntısının (kod, dosya adı, uç adresi) kalıntısı tidyDropped ile temizlenir; `titles` verilirse ("X.md" → belgenin
 * başlığı) başka belgeye gönderme okunur adla kalır; `title` bir başlık metnidir (anlamlı bir şey kalmasa da satır düşmez).
 */
export function plainDoc(md: string, titles?: DocTitles, title = false): string {
  let s = md.replace(/\r\n?/g, "\n");
  s = stripHtmlComments(s);
  s = s.replace(/^\s*```[\s\S]*?^\s*```\s*$/gm, "");
  s = s.replace(/\*\*/g, "");
  const out: string[] = [];
  const headings: boolean[] = [];
  let joinable = false;
  for (let line of joinWrapped(s.split("\n"))) {
    if (!line.trim()) {
      if (out.length && out[out.length - 1] !== "") {
        out.push("");
        headings.push(false);
      }
      joinable = false;
      continue;
    }
    // Tablo: ayırıcı satır düşer, hücreler " · " ile
    if (/^\s*\|?\s*:?-{2,}/.test(line) && /^[\s|:-]+$/.test(line)) continue;
    const table = /^\s*\|.*\|\s*$/.test(line);
    if (table) {
      line = `- ${line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
        .join(" · ")}`;
    }
    const heading = /^\s{0,3}#{1,6}\s+/.test(line);
    const item = table || /^\s{0,3}(?:[-*•]|\d{1,3}[.)])\s+/.test(line);
    const continuation = !heading && !item && /^\s{2,}\S/.test(line);
    line = line.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
    line = line.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
    // Düşen kod adının eki de düşer ("`x`'in")
    line = line.replace(/`([^`]+)`(['’]\p{Ll}+)?/gu, (_, code: string, suffix?: string) => {
      const kept = inlineCode(code);
      if (kept !== DROP) return kept + (suffix ?? "");
      return suffix && OBLIQUE.test(suffix) ? DROP + OBL : DROP;
    });
    line = line.replace(/__([^_]+)__/g, "$1");
    line = line.replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1$2").replace(/(^|[\s(])_([^_\s][^_]*)_(?=[\s).,;:]|$)/g, "$1$2");
    line = line.replace(/^\s*>\s?/, "");
    line = line.replace(/^\s{0,3}#{1,6}\s+(.*)$/, "$1:");
    line = line.replace(/^\s{0,3}[*•]\s+/, "- ");
    line = line.replace(/[ \t]+/g, " ").replace(/\s+([.,;:])/g, "$1").trim();
    if (!line) continue;
    if (joinable && (continuation || (!heading && !item))) out[out.length - 1] += ` ${line}`;
    else {
      out.push(line);
      headings.push(heading);
    }
    joinable = !heading && !table;
  }
  // Paragraf birleştikten sonra (ayraç ve virgül satır sonunda bölünmüş olabilir): geliştirici ayrıntısı düşer, kalıntısı
  // toparlanır. Çevresinde anlamlı bir şey kalmayan satır (yalnız alan listesi gibi) bütünüyle düşer; başlık düşmez
  const kept: string[] = [];
  out.forEach((l, i) => {
    if (!l) return void (kept.length && kept[kept.length - 1] !== "" && kept.push(""));
    const tidy = tidyDropped(devDetail(l, titles), !headings[i] && !title);
    if (tidy) kept.push(tidy);
  });
  return kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Geliştirici ayrıntısı: kaynak dosyası, belge yolu, uç adresi; yerine DROP (çevresini tidyDropped toparlar) */
function devDetail(line: string, titles?: DocTitles): string {
  // Düşen dosyanın bağlı eki ("x.ts'nin"), bölüm göndermesi ("§10", "› Kurulum") da düşer
  const tail = String.raw`(?:['’]\p{Ll}+)?(?:\s*§\s*\d+(?:\.\d+)?)?`;
  // Ad ve klasör uzunluğu sınırlı: çok uzun tek sözcükte geri izleme karesel büyümesin
  const ref = new RegExp(String.raw`(?:[\w.-]{1,120}/){0,12}[\w.-]{1,120}\.md\b${tail}(?:\s*›\s*[^,;:()]{1,40}?(?=\s*(?:[,;:.()]|$)))?`, "gu");
  const pathTail = (m: string) => m.replace(/^.*?\.md\b/, "");
  return line
    .replace(/\s*\([^()]*\b[\w./-]{1,200}\.(?:tsx?|mjs|sql|json)\b[^()]*\)/g, DROP)
    .replace(ref, (m) => {
      const name = /^(?:docs\/)?([\w.-]+\.md)\b/.exec(m)?.[1];
      if (name && titles?.has(name)) return `"${titles.get(name)}" belgesi${pathTail(m)}`;
      return m.endsWith(".") ? `${DROP}.` : DROP;
    })
    .replace(new RegExp(String.raw`\b(?:[\w.-]{1,120}/){0,12}[\w.-]{1,120}\.(?:tsx?|mjs|sql|json)\b${tail}`, "gu"), DROP)
    .replace(new RegExp(String.raw`(?:\b(?:GET|POST|PUT|PATCH|DELETE)\s+)?/api/[\w\p{L}/.:{}?=&<>-]*${tail}`, "gu"), DROP)
    .replace(ENV_NAME, DROP)
    .replace(WORK_REF, DROP);
}

/**
 * Kod biçimi dışında, düz metinde kalan ortam değişkeni ya da sabit adı ("CSP_ENFORCE", "KARAOKE_SYNC_SECRET'ı",
 * "ADMIN_PASSWORD ile", "ASILPOS_…"): alt çizgiyle bağlı büyük harf parçaları; değer ataması ("=1") ve eki de düşer.
 * Kod biçimindekini inlineCode düşürür; bu, belgenin düz cümlesinde yazılanı yakalar (yazılımcı olmayana anlamsız ad)
 */
const ENV_NAME = /(?<![\p{L}\d_])[A-Z][A-Z\d]*(?:_(?:[A-Z\d]+|…|\*))+(?![\p{L}\d_])(?:=\S*)?(?:['’]\p{Ll}+)?/gu;

/**
 * Geliştirme sürecinin numaraları: PR ve iş numarası ("PR #188", "PR 8, PR 9", "PR 11c", "EX1 PR 8", "TUT-1 PR-7",
 * "laffogato #196", "(#8)") ve
 * denetim maddesi ("denetim 21 Kasım #5", "21 Kasım denetimi #19/#24", "denetim bulgusu 65", "denetim E-52, E-53",
 * "denetim 13 Kasım HM-08"). Sipariş numarası ("#10234": dört hane ve üstü) iş numarası değildir, kalır. Kullanıcıya
 * bir şey anlatmaz; önündeki depo ya da belge etiketi ("laffogato", "site", "kasa deposunun") tidyDropped'ın etiket kuralıyla
 * gider. Panel yolundaki çapa ("/panel/ayarlar#kasa") sayı değildir, dokunulmaz
 */
const WORK_REF =
  /(?:(?:\bdenetim(?:i)?\s+\d{1,2}\s+\p{L}+|\b\d{1,2}\s+\p{L}+\s+denetimi|\b[A-ZÇĞİÖŞÜ]{1,4}-?\d+|\b[A-ZÇĞİÖŞÜ]{3,}\s*§\s*[\d.]+|\b(?:laffogato|site))\s+)?(?:\bPR(?:\s*#?\d+[a-zç]?|-[\p{L}\d]+)(?![\p{L}\d])|(?<![\p{L}\d&/#])#\d{1,3}(?!\d))(?:(?:\s*[/,]\s*|\s+ve\s+)(?:PR(?:\s*#?\d+[a-zç]?|-[\p{L}\d]+)(?![\p{L}\d])|#\d{1,3}(?!\d)))*(?:\s+ve\s+\d+(?=\)))?|\bdenetim(?:i)?\s+(?:\d{1,2}\s+\p{L}+\s+)?(?:bulgusu\s+\d+|[A-ZÇĞİÖŞÜ]{1,3}-\d+(?:\s*,\s*[A-ZÇĞİÖŞÜ]{1,3}-\d+)*)/gu;

/** Metni en çok `max` karaktere, cümle ya da satır sonunda keser */
export function clipText(text: string, max = SECTION_MAX): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"), cut.lastIndexOf("\n"));
  return `${(at > max * 0.6 ? cut.slice(0, at + 1) : cut).trimEnd()} …`;
}

/**
 * Uzun bölüm parçalara ayrılır (her biri en çok SECTION_MAX, paragraf sınırında; tek paragraf uzunsa cümle sonunda):
 * arama her parçayı ayrı bulur, araç yanıtı kısa kalır. Bölüm başına en çok SECTION_CHUNKS parça.
 */
export function chunkText(text: string, max = SECTION_MAX, limit = SECTION_CHUNKS): string[] {
  const out: string[] = [];
  let cur = "";
  for (const para of text.split("\n")) {
    const pieces = para.length <= max ? [para] : (para.match(new RegExp(`[^]{1,${max - 1}}(?:\\.\\s|$)|[^]{1,${max}}`, "g")) ?? [para]);
    for (const piece of pieces) {
      const next = cur ? `${cur}\n${piece}` : piece;
      if (next.length > max && cur) {
        out.push(cur.trim());
        cur = piece;
      } else cur = next;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean).slice(0, limit);
}

/** Metinde geçen ilk panel yolu (önce satır içi kod, sonra bağlantı); kaldırılan ekranın yolu sayılmaz */
function firstPanelPath(text: string): string | null {
  for (const re of [/`(\/panel[\w/#?=&-]*)`/g, /\((\/panel[\w/#-]*)\)/g]) {
    for (const m of text.matchAll(re)) if (!REMOVED.test(fold(m[1]))) return m[1];
  }
  return null;
}

/** Kaldırılan ekranı anan satırlar düşer (madde, tablo satırı ya da paragraf) */
const withoutRemoved = (plain: string) =>
  plain
    .split("\n")
    .filter((line) => !REMOVED.test(fold(line)))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Tek belgenin bölümleri (`limit`: bölüm başına en çok parça; testler sınırsızla karşılaştırıp düşen parçayı bulur) */
export function sectionsOf(doc: string, md: string, titles?: DocTitles, limit = SECTION_CHUNKS): KnowledgeSection[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const docTitle = (/^#\s+(.+)$/m.exec(md)?.[1] ?? doc.replace(/\.md$/, "")).trim();
  // title: kod işaretsiz (geliştirici / kaldırılan bölüm sınaması); display: kod işaretli (gösterilen başlık plainDoc'tan
  // geçer: "Personel bağlantısı: `GET …` ve `workedStaffRefs`" teki işlev adı da düşer)
  const parts: { title: string; display: string; body: string[] }[] = [{ title: docTitle, display: docTitle, body: [] }];
  let inFence = false;
  let h2Title = docTitle;
  let h2Display = docTitle;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence && /^#\s+/.test(line) && parts.length === 1 && !parts[0].body.some((l) => l.trim())) continue;
    // Bölüm: ## ve ### başlıkları (alt bölümün başlığında üst bölümün adı da: "5. Kalemler › 5a. Zam uyarısı")
    const h = !inFence ? /^(#{2,3})\s+(.+?)\s*$/.exec(line) : null;
    if (h) {
      const display = h[2].trim();
      const title = display.replace(/`/g, "");
      if (h[1] === "##") [h2Title, h2Display] = [title, display];
      parts.push({ title: h[1] === "##" ? title : `${h2Title} › ${title}`, display: h[1] === "##" ? display : `${h2Display} › ${display}`, body: [] });
    } else parts[parts.length - 1].body.push(line);
  }
  const docPath = firstPanelPath(parts[0].body.join("\n"));
  const out: KnowledgeSection[] = [];
  for (const p of parts) {
    if (DEV_SECTION.test(p.title) || REMOVED_SECTION.test(fold(p.title))) continue;
    const raw = p.body.join("\n");
    const plain = withoutRemoved(plainDoc(raw, titles));
    if (plain.length < 40) continue;
    // Yalnız sıra numarası kalan başlık ("### 1. `POST /api/…`" → "1.") okunur olsun: "1. adım"
    const title = plainDoc(p.display, titles, true).replace(/(^|› )(\d{1,3})\.$/, "$1$2. adım");
    chunkText(plain, SECTION_MAX, limit).forEach((text, i) =>
      out.push({ doc, docTitle: plainDoc(docTitle, titles, true), title: i ? `${title} (devam ${i + 1})` : title, path: firstPanelPath(raw) ?? docPath, text }),
    );
  }
  return out;
}

/** Bütün belgelerin bölümleri (dosya adına göre sıralı; dışarıda bırakılanlar hariç) */
export function compileKnowledge(files: readonly { name: string; text: string }[]): KnowledgeSection[] {
  const skip = new Set<string>(EXCLUDED_DOCS);
  const included = [...files].filter((f) => f.name.endsWith(".md") && !skip.has(f.name)).sort((a, b) => a.name.localeCompare(b.name, "en"));
  // Belgeden belgeye göndermeler ("KASA-RAPORU.md › Yönetici") dosya adıyla değil belgenin başlığıyla okunur
  // Gönderme kısa adla: başlığın sondaki ayracı ve iki noktadan sonrası düşer ("Komisyon ve hakediş (yemek kartları ve
  // sipariş platformları)" → "Komisyon ve hakediş", "Roller: Yönetici, Müdür, Personel" → "Roller"). Uzun ad bölümü
  // uzatır, bölüm başına parça sınırında (SECTION_CHUNKS) sondaki bilgiyi düşürüyordu
  const short = (t: string) => t.replace(/\s*\([^()]*\)$/, "").replace(/:\s.*$/, "").trim() || t;
  const titles = new Map(
    included.map((f) => [f.name, short(plainDoc((/^#\s+(.+)$/m.exec(f.text)?.[1] ?? f.name.replace(/\.md$/, "")).trim(), undefined, true))]),
  );
  return included.flatMap((f) => sectionsOf(f.name, f.text, titles));
}

/** Gömülen modülün kaynağı (scripts/asistan-bilgi.ts yazar) */
export function knowledgeModule(sections: readonly KnowledgeSection[]): string {
  return [
    "// Bu dosya üretilir, elle değiştirmeyin: npm run asistan:bilgi (scripts/asistan-bilgi.ts, src/lib/assistant/knowledge-build.ts).",
    "// Kaynak: docs/*.md (geliştirici belgeleri hariç). Panel asistanının panel_rehberi aracı bunda arar.",
    "",
    'import type { KnowledgeSection } from "./knowledge-build";',
    "",
    // Satır başına bir bölüm: belge değişince fark yalnız o bölümlerin satırında görünür
    `export const KNOWLEDGE: readonly KnowledgeSection[] = [\n${sections.map((s) => `  ${JSON.stringify(s)},`).join("\n")}\n];`,
    "",
  ].join("\n");
}
