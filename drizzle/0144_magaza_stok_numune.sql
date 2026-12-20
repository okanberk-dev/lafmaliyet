-- Stok çıkışının ayrı "numune" nedeni (S-14, KP-49; sözleşme seviyesi 2, docs/MAGAZA-STOK-SOZLESME.md › Sürüm uyumu). Yalnız
-- genişletme: nedenin denetimi aynı listeye `numune` eklenerek yeniden kurulur; hiçbir kayda dokunulmaz, eski `ic_kullanim`
-- belgeleri olduğu gibi kalır. Geri dönüş: eski kod `numune` yazmaz; `numune` belgesi varken eski denetim geri kurulamaz,
-- bu yüzden denetim yerinde bırakılır.
ALTER TABLE "magaza_stok_belgeleri" DROP CONSTRAINT "magaza_stok_belgeleri_neden_ck";--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_neden_ck" CHECK ("magaza_stok_belgeleri"."neden" is null or ("magaza_stok_belgeleri"."tur" = 'cikis' and "magaza_stok_belgeleri"."neden" in ('hasar', 'kayip', 'tedarikciye_iade', 'ic_kullanim', 'numune', 'diger')));
