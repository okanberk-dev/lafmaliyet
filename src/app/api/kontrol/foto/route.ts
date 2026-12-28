import { after, connection, type NextRequest } from "next/server";
import { z } from "zod";

import { zFormBranch } from "@/lib/branches";
import { listeMetin } from "@/lib/checklists-metin";
import { cozHata } from "@/lib/dil/hata";
import { MAX_PHOTO_BYTES, PHOTO_MIMES, UPLOADS_PER_HOUR, type PhotoMime } from "@/lib/photo-rules";
import { can, READ_ONLY_TEXT } from "@/lib/roles";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { ChecklistError, checkPhotoTarget, logAnswerActivity, writeChecklistAnswer, type WriteResult } from "@/server/data/checklists";
import { istekDili, tasiniyorHataYaniti } from "@/server/dil";
import { sameOrigin } from "@/server/same-origin";
import { deletePhoto, PhotoError, recentUploads, savePhoto } from "@/server/storage/photos";
import { userErrorMetni } from "@/server/user-error";

/**
 * Kontrol listesinin fotoğrafı (POST /api/kontrol/foto; form: foto, templateId, date, itemId): fotoğraf saklanır ve
 * yanıt aynı istekte yazılır. Sunucu eylemleri istemcide sırayla gider; yavaş bağlantıda bir fotoğraf her işareti
 * bekletmesin diye fotoğraf bu yoldan, ayrı istekle gelir. Fotoğraf telefonda JPEG'e küçültülmüş gelir
 * (photo-compress PHOTO_COMPRESS); boyut, tür ve ölçü savePhoto'da denetlenir. Fotoğraf bağlanmamış (2 günlük)
 * saklanır, yanıt yazılırken aynı işlemde 60 gün için bağlanır; yanıt yazılamazsa fotoğraf hemen silinir, yerine
 * çekilen eski fotoğraf yanıttan sonra silinir. Yanıtta fotoğraf adresi yok: panel /api/foto/{id}'den gösterir.
 */
export const maxDuration = 30;

const fields = z.object({
  templateId: z.coerce.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  itemId: z.coerce.number().int().positive(),
  // Doldurma ekranının şubesi: bütün şubelerin listesinde kaydın şubesi (şube ayrımı; şubeli listede yok sayılır)
  branch: zFormBranch,
});

const log = (what: string, id: number) => (e: unknown) => console.error(`[kontrol] ${what}`, id, e instanceof Error ? e.message : e);

export const POST = kapsamliRota(async function POST(request: NextRequest) {
  const dil = await istekDili();
  const m = listeMetin(dil);
  await connection();
  // Yol işleyicileri sunucu eylemlerinin köken denetimini almaz
  if (!sameOrigin(request)) return Response.json({ error: m.gecersizIstek }, { status: 403 });
  // Proxy /api/kontrol'ü kapsamaz: giriş burada
  const me = await getCurrentUser();
  // yönetici-kapsamı: sube liste ve kaydın şubesi yazımda denetlenir (checkPhotoTarget)
  const kapsamKapali = kapsamKapisi(me, "sube");
  if (kapsamKapali) return kapsamKapali;
  if (!me) return Response.json({ error: m.oturumKapanmisSayfayiYenileyip }, { status: 401 });
  // Yazamayan rol (`kayit.yaz` yok) fotoğraf yükleyemez
  if (!can(me.role, "kayit.yaz")) return Response.json({ error: cozHata(READ_ONLY_TEXT, dil) }, { status: 403 });
  // Gövde okunmadan: 2 MB'tan çok büyük istek belleğe alınmasın (form alanlarına pay bırakılır)
  if (Number(request.headers.get("content-length") ?? 0) > MAX_PHOTO_BYTES + 64 * 1024) return Response.json({ error: m.fotograf2MbTan }, { status: 413 });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: m.fotografOkunamadiYenidenCekin }, { status: 400 });
  }
  const parsed = fields.safeParse({ templateId: form.get("templateId"), date: form.get("date"), itemId: form.get("itemId"), branch: form.get("branch") || null });
  if (!parsed.success) return Response.json({ error: m.listeDegistiSayfayiYenileyin }, { status: 400 });
  const target = parsed.data;
  const file = form.get("foto");
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: m.fotografSecin }, { status: 400 });

  const now = new Date();
  try {
    // Olmayacak bir yanıt için fotoğraf depoya girmesin (liste kapalı, gün kapandı, madde değişti…)
    await checkPhotoTarget(me, target, now);
  } catch (e) {
    if (e instanceof ChecklistError) return Response.json({ error: userErrorMetni(e, dil) }, { status: e.status });
    console.error("[kontrol] fotoğrafın maddesi okunamadı", e);
    return (await tasiniyorHataYaniti(e)) ?? Response.json({ error: m.fotografKaydedilemediTekrarDeneyin }, { status: 500 });
  }
  if ((await recentUploads(me.id)) >= UPLOADS_PER_HOUR) {
    return Response.json({ error: m.kisaSuredeCokFotograf }, { status: 429 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  // Tür içerikten denetlenir (savePhoto); tarayıcının söylediği yalnız karşılaştırma için
  const contentType: PhotoMime = (PHOTO_MIMES as readonly string[]).includes(file.type) ? (file.type as PhotoMime) : "image/jpeg";
  let photoId: number;
  try {
    ({ id: photoId } = await savePhoto({ kind: "kontrol", bytes, contentType, userId: me.id }));
  } catch (e) {
    if (e instanceof PhotoError) return Response.json({ error: cozHata(e.message, dil) }, { status: e.status });
    console.error("[kontrol] fotoğraf kaydedilemedi", e);
    return (await tasiniyorHataYaniti(e)) ?? Response.json({ error: m.fotografKaydedilemediTekrarDeneyin }, { status: 500 });
  }

  let r: WriteResult;
  try {
    r = await writeChecklistAnswer(me, { op: "photo", photoId, ...target }, now);
  } catch (e) {
    await deletePhoto(photoId).catch(log("yazılamayan yanıtın fotoğrafı silinemedi", photoId)); // dil-sabit: sunucu günlüğü
    if (e instanceof ChecklistError) return Response.json({ error: userErrorMetni(e, dil) }, { status: e.status });
    console.error("[kontrol] yanıt yazılamadı", e);
    return (await tasiniyorHataYaniti(e)) ?? Response.json({ error: m.fotografKaydedilemediTekrarDeneyin }, { status: 500 });
  }
  // Yeniden çekilen fotoğrafın eskisi yanıttan sonra
  const old = r.previousPhotoId;
  // yönetici-kapsamı: kapali fırsatçı iş değil: yalnız bu yanıtın değişen fotoğrafı silinir
  if (old) after(() => deletePhoto(old).catch(log("eski fotoğraf silinemedi", old))); // dil-sabit: sunucu günlüğü
  await logAnswerActivity(me, r);
  return Response.json({ ok: true, answer: r.answer, summary: r.summary, completedNow: r.completedNow });
});
