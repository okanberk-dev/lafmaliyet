import { connection, type NextRequest } from "next/server";

import { sniffMime } from "@/lib/documents";
import { validDay } from "@/lib/photo-read/common";
import { isPhotoKind, MAX_PHOTO_BYTES, PHOTO_MIMES, photoUrl, UPLOADS_PER_HOUR, type PhotoKind, type PhotoMime } from "@/lib/photo-rules";
import { isScanKind, parseScanInfo } from "@/lib/photo-scan";
import { fotoHata } from "@/lib/foto-hata-metin";
import { can, READ_ONLY_TEXT } from "@/lib/roles";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { hataYaniti, istekDili, tasiniyorHataYaniti } from "@/server/dil";
import { readPhotoFor, type ReadOutcome } from "@/server/photo-read/read";
import { canUploadPhoto } from "@/server/photo-read/rules";
import { sameOrigin } from "@/server/same-origin";
import { PhotoError, recentUploads, savePhoto } from "@/server/storage/photos";

/**
 * Fotoğraf yükleme ve ilk okuma tek istekte (POST /api/foto, form: dosya, tur, gun, oku=1, sube). Okuma başarısız olsa da
 * fotoğraf saklanır (yanıtta readError); personel rakamları elle yazar ya da /api/foto/{id}/oku ile yeniden dener.
 * Fotoğraf telefonda JPEG'e küçültülmüş gelir (photo-compress PHOTO_COMPRESS); boyut, tür ve ölçü savePhoto'da
 * denetlenir. Okuma en çok 45 sn (yazarkasa Z'si 50 sn). `sube` (isteğe bağlı): yüklemenin yapıldığı ekranın şubesi; yalnız
 * yöneticinin fiş okumasının para birimini seçer (Panel asistanı gönderir; src/server/photo-read/read.ts fotografParasi),
 * yetki vermez, tanınmayan değer yok sayılır.
 *
 * Belge tarama (docs/FOTOGRAF.md › Belge tarama): telefonda taranan belgede `dosya` taranmış hâldir (okunan ve
 * gösterilen), `asil` küçültülmüş asıl fotoğraf (ayrı dosya, "Orijinal" düğmesi), `tarama` taramanın bilgisi (JSON;
 * tutmazsa yok sayılır). İkisi de aynı denetimden geçer (boyut, içerikten tür, ölçü); kontrol listesinin fotoğrafı
 * taranmaz.
 *
 * Geçiş (docs/planlar/okc-z.md D2): eski sayfaların `tur=kasa-pos` yüklemesi reddedilmez; fotoğraf `kasa-okc` (yazarkasa
 * Z'si) olarak saklanır ve okunur, yanıt eski biçimde döner (tür "kasa-pos", değerde yalnız banka gün sonu fişinin
 * neti). Kaldırılması ayrı bir sonraki PR'da.
 */
export const maxDuration = 60;

const yol = fotoHata.tr.yol;

const TOO_BIG = yol.cokBuyuk;
const BAD_FORM = yol.acilamadi;
const BAD_TYPE = yol.tur;

const NO_READING: ReadOutcome = { reading: null, readError: null, readCode: null, canRetry: false };

/** İçerikten tür (tarayıcının söylediğine güvenilmez); fotoğraf türü değilse null */
const photoMime = (bytes: Uint8Array): PhotoMime | null => {
  const mime = sniffMime(bytes);
  return mime && (PHOTO_MIMES as readonly string[]).includes(mime) ? (mime as PhotoMime) : null;
};

export const POST = kapsamliRota(async function POST(request: NextRequest) {
  await connection();
  if (!sameOrigin(request)) return await hataYaniti(yol.gecersizIstek, 403);
  const me = await getCurrentUser();
  // yönetici-kapsamı: kendi fotoğraf bağlanana kadar yükleyenindir
  const kapsamKapali = kapsamKapisi(me, "kendi");
  if (kapsamKapali) return kapsamKapali;
  if (!me) return await hataYaniti(yol.oturumKapanmis, 401);
  // Yazamayan rol (`kayit.yaz` yok) fotoğraf yükleyemez
  // dil-sabit: hataYaniti kişinin diline çevirir
  if (!can(me.role, "kayit.yaz")) return await hataYaniti(READ_ONLY_TEXT, 403);
  // Gövde okunmadan: taranmış hâl ve asıl fotoğraf (ikisi de en çok 2 MB) için çok büyük istek belleğe alınmasın
  // (form alanlarına pay bırakılır)
  if (Number(request.headers.get("content-length") ?? 0) > 2 * MAX_PHOTO_BYTES + 64 * 1024) return await hataYaniti(TOO_BIG, 413);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return await hataYaniti(BAD_FORM, 400);
  }
  const file = form.get("dosya");
  const asil = form.get("asil");
  const kind = form.get("tur");
  const gun = form.get("gun");
  const day = typeof gun === "string" && validDay(gun) ? gun : null;
  if (!(file instanceof File) || file.size === 0) return await hataYaniti(BAD_FORM, 400);
  if (!isPhotoKind(kind) || kind === "kontrol") return await hataYaniti(yol.gecersizTur, 400);
  if (asil !== null && (!(asil instanceof File) || asil.size === 0 || !isScanKind(kind))) return await hataYaniti(BAD_FORM, 400);
  if (!(await canUploadPhoto(me, kind, day))) return await hataYaniti(yol.gunKapali, 403);
  if ((await recentUploads(me.id)) >= UPLOADS_PER_HOUR) {
    return await hataYaniti(yol.cokFotograf, 429);
  }
  if (file.size > MAX_PHOTO_BYTES || (asil instanceof File && asil.size > MAX_PHOTO_BYTES)) return await hataYaniti(TOO_BIG, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = photoMime(bytes);
  if (!mime) return await hataYaniti(BAD_TYPE, 415);
  let original: { bytes: Uint8Array; contentType: PhotoMime } | null = null;
  if (asil instanceof File) {
    const ob = new Uint8Array(await asil.arrayBuffer());
    const om = photoMime(ob);
    if (!om) return await hataYaniti(BAD_TYPE, 415);
    original = { bytes: ob, contentType: om };
  }
  const tarama = form.get("tarama");
  const scan = original && typeof tarama === "string" ? parseScanInfo(tarama) : null;
  let id: number;
  try {
    // Geçiş: eski sayfanın banka POS bölümü artık yazarkasa Z bölümüdür
    const stored: PhotoKind = kind === "kasa-pos" ? "kasa-okc" : kind;
    ({ id } = await savePhoto({ kind: stored, bytes, contentType: mime, userId: me.id, original, scan }));
  } catch (e) {
    if (e instanceof PhotoError) return await hataYaniti(e.message, e.status);
    console.error("[foto] kaydedilemedi", e);
    return (await tasiniyorHataYaniti(e)) ?? (await hataYaniti(yol.kaydedilemedi, 500));
  }
  let out = NO_READING;
  if (form.get("oku") === "1") {
    try {
      const sube = form.get("sube");
      out = await readPhotoFor(kind, { photoId: id, bytes, contentType: mime, day: day!, me, dil: await istekDili(), ...(typeof sube === "string" && sube ? { ekranSubesi: sube } : {}) });
    } catch (e) {
      console.error("[foto] okuma", e instanceof Error ? e.message : e);
      out = { reading: null, readError: yol.okunamadi, readCode: null, canRetry: true };
    }
  }
  // Eski sayfaya bildiği tür döner (fotoğraf veritabanında kasa-okc)
  return Response.json({ ok: true, photo: { id, kind, url: photoUrl(id), original: original !== null }, ...out });
});
