// Sihirbazda çift dokunuş (7 Aralık 2026): sondan bir önceki adımda "İleri"ye basınca "İleri" kalkar, telefonda
// altbilgi düğmeleri satırı eşit paylaştığı için yeniden dizilir; çift dokunuşun ikincisi bitirme düğmesine düşer.
// Kullanıcı ekle'de şifre hazır olduğundan son adımı (şifre ya da davet bağlantısı, etkin anahtarı) görmeden kullanıcı
// oluşurdu; tedarikçide "Diğer adlar"ı görmeden kaydederdi. Kural: adım değiştikten sonra 400 ms içinde gelen bitirme
// gönderimi yok sayılır (`settling`), basılı tutulan Enter'in tekrarı formu göndermez (çok satırlı alan hariç).
// Çalıştırma: npx tsx --test tests/sihirbaz-cift-dokunus.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

const FORMS = [
  "src/app/panel/kullanicilar/users-client.tsx",
  "src/app/panel/urunler/new-product.tsx",
  "src/app/panel/tedarikciler/card-dialog.tsx",
  "src/components/sube-sihirbazi/sube-sihirbazi.tsx",
];

test("sihirbaz adım değişiminin zamanını tutar ve bitirmeyi 400 ms bekletir", () => {
  const src = read("src/components/ui/wizard.tsx");
  assert.match(src, /const SETTLE_MS = 400;/);
  // Adım değişimi (İleri, Geri, şerit) zamanı yazar
  assert.match(src, /const go = useCallback\(\s*\(n: number\) => \{\s*movedAt\.current = performance\.now\(\);/);
  assert.match(src, /settling: \(\) => performance\.now\(\) - movedAt\.current < SETTLE_MS/);
});

test("basılı tutulan Enter'in tekrarı formu göndermez, çok satırlı alanda serbest", () => {
  const src = read("src/components/ui/wizard.tsx");
  assert.match(src, /e\.key === "Enter" && e\.repeat && !\(e\.target instanceof HTMLTextAreaElement\)\) e\.preventDefault\(\)/);
  assert.match(src, /data-wizard-root=\{wizard\.rootId\} onKeyDown=\{holdEnter\}/);
});

for (const file of FORMS) {
  test(`${file.split("/").slice(-2).join("/")}: "İleri"den sonra, bitirmeden önce settling denetimi`, () => {
    const src = read(file);
    const next = src.indexOf("isNextSubmit(e)");
    const guard = src.indexOf("wizard.settling()", next);
    assert.ok(next > 0, "İleri gönderimi var");
    assert.ok(guard > next, "settling denetimi İleri dalından sonra");
    // Denetim bitirmenin (kaydet / oluştur) işinden önce: ilk kayıt çağrısı denetimden sonra gelir
    const save = Math.min(
      ...["void save()", "submitSite()", "createUser(", "createProduct(", "createAction("].map((s) => src.indexOf(s, next)).filter((i) => i > 0),
    );
    assert.ok(guard < save, "settling kayıttan önce");
  });
}
