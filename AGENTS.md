<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Sürüm ve sürüm notları

- Kullanıcıya dönük her PR sürümü artırır: özellik ikinci hane (`0.2.0` → `0.3.0`), düzeltme üçüncü hane (`0.2.0` → `0.2.1`).
  Birinci hane yalnız sahibin kararıyla. Sürüm tek yerde, `package.json` `version`'dadır (`package-lock.json`'ın ilk iki
  `version` alanı da güncellenir); Ayarlar sayfasının altında "Asil yönetim paneli 0.2.0 (commit)" olarak görünür
  (`src/lib/version.ts`; commit Vercel'de `VERCEL_GIT_COMMIT_SHA`).
- Aynı PR `SURUM-NOTLARI.md`'ye kullanıcının anlayacağı sade Türkçe bir satır ekler (en yeni sürüm üstte; teknik ad, dosya adı
  ve PR numarası yazılmaz; "lafmaliyet" ve "ladmin" yerine "Asil yönetim paneli"). Ana dal sizden önce aynı sürüme çıktıysa
  sürümü yeniden artırın ve satırı yeni başlığa taşıyın; bir sürüm başlığına yalnız o sürümü artıran PR satır yazar.
  Başlığın tarihi sürümün çıktığı gündür.
- Yalnız belge, test ya da betik değişen PR sürümü artırmaz. Ekranda ya da davranışta hiçbir şey değiştirmeyen PR (iç
  düzenleme, yorum, yeniden adlandırma) da artırmaz.
- CI'ın "sürüm uyarısı" işi (zorunlu değil, iş düşmez) yalnız `src/` altında bir dosya değişince bakar ve iki durumda PR'a
  uyarı yazar: sürüm ana daldakinden büyük değilse ya da `SURUM-NOTLARI.md` değişmediyse. `src/` değişmeyen PR'da iki
  denetim de yapılmaz. Davranışı değiştirmeyen `src/` PR'ında bu uyarı beklenir ve göz ardı edilir.

## Kalanlardan devam

Kullanıcı "kalanlardan devam et" derse [KALANLAR.md](KALANLAR.md)'yi oku: güncel durum, açık PR'lar, sıradaki işler ve
sahibin kuralları orada. Oturum bitmeden o dosyayı güncel duruma getir. Mantıksız ya da yapılanla çelişen iş yapılmaz;
[MANTIKSIZLAR.md](MANTIKSIZLAR.md)'ye yazılır.

Commit iletisinde ve PR başlığında yapay zekâ izi olmaz (KALANLAR.md §2). "iz denetimi" işi bu kuralı CI'da denetler;
kırmızıysa commit'i RiosenBeq kimliğiyle yeniden yazın. PR açıklamasının sonundaki araç imzası serbesttir.
