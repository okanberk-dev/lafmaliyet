// Bölünmüş kaynak dosyaları (L9-d). Hesap motoru `src/lib/calc/engine.ts` ve veritabanı şeması `src/server/db/schema.ts`
// birer giriş dosyasıdır: kod aynı adlı klasördeki modüllerdedir, giriş dosyası yalnız yeniden dışa aktarır. Kaynağı metin
// olarak okuyan bir test motorun ya da şemanın BÜTÜNÜ için bir şey söylüyorsa (ör. "motor şunu okumaz", "şu ad iki kez
// geçer", "şemada şu sütun böyle tanımlı", "şema dışında kimse şunu yazmaz") buradaki listeyi ya da birleşik metni
// kullanır: yalnız giriş dosyasına bakan iddia boşa geçerdi. Liste giriş dosyasından ve klasörden okunur, yeni modül
// kendiliğinden girer.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const oku = (yol: string) => readFileSync(join(root, yol), "utf8");

/**
 * Giriş dosyası ve aynı adlı klasördeki modüller, köke göre yollar. Modüller giriş dosyasının yeniden dışa aktardığı
 * sırayla (bölünmeden önceki dosyanın sırası); giriş dosyasında geçmeyen modül varsa sonda, ad sırasıyla.
 */
function bolunmus(giris: string): readonly string[] {
  const klasor = giris.replace(/\.ts$/, "");
  const ad = klasor.split("/").pop();
  const sirali = [...oku(giris).matchAll(/^export (?:\*|type \{[^}]*\}|\{[^}]*\}) from "\.\/([\w-]+)\/([\w-]+)";$/gm)]
    .filter((m) => m[1] === ad)
    .map((m) => `${klasor}/${m[2]}.ts`);
  const hepsi = readdirSync(join(root, klasor))
    .filter((f) => /\.tsx?$/.test(f))
    .sort()
    .map((f) => `${klasor}/${f}`);
  return [giris, ...new Set([...sirali.filter((f) => hepsi.includes(f)), ...hepsi])];
}

/** Hesap motorunun kaynak dosyaları: giriş dosyası, sonra modülleri */
export const MOTOR_DOSYALARI = bolunmus("src/lib/calc/engine.ts");

/** Motorun bütün kaynağı tek metin (MOTOR_DOSYALARI sırasıyla) */
export const motorKaynagi = (): string => MOTOR_DOSYALARI.map(oku).join("\n");

/** Veritabanı şemasının kaynak dosyaları: giriş dosyası, sonra modülleri */
export const SEMA_DOSYALARI = bolunmus("src/server/db/schema.ts");

/** Şemanın bütün kaynağı tek metin (SEMA_DOSYALARI sırasıyla: bölünmeden önceki dosyanın sırası) */
export const semaKaynagi = (): string => SEMA_DOSYALARI.map(oku).join("\n");
