import { connection, type NextRequest } from "next/server";

import { DEFAULT_PARASUT_ACCOUNT } from "@/lib/parasut/accounts";
import { logActivity } from "@/server/actions/log";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { isParasutAccount } from "@/server/parasut/accounts";
import { startParasutConnect } from "@/server/parasut/connect";
import { sameOrigin } from "@/server/same-origin";

/*
 * "Paraşüt hesabını bağla": yöneticiyi Paraşüt'ün (id.parasut.com) giriş ve onay ekranına gönderir. Yalnız Paraşüt
 * ekranındaki düğmeyle başlar: aynı kökenden POST (form). Adres çubuğundan, bir bağlantıdan ya da başka bir siteden
 * gelen istek bağlanmayı başlatmaz (GET yalnız ekrana döner; köken tutmayan POST 403). PKCE doğrulayıcısı, state, hesap
 * ve başlatan yönetici burada üretilip state'e bağlı tek kullanımlık kayıtta saklanır (connect.ts); dönüş
 * /panel/parasut/baglan/geri adresine olur ve hesabı yalnız o kayıttan alır. Formdaki `hesap` sunucuda doğrulanır
 * (açık şubelerin kullandığı hesaplardan biri); verilmezse varsayılan hesap. docs/PARASUT.md
 */

const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

/** 303: form gönderiminin ardından tarayıcı hedefe GET ile gider */
const redirect = (to: string) => new Response(null, { status: 303, headers: { Location: to, ...NO_STORE } });

/** Hata metni panele taşınır (orada toast olarak gösterilir); uzunluk sınırlanır */
const back = (params: Record<string, string>) => redirect(`/panel/parasut?${new URLSearchParams(params)}`);

/** Eski bağlantı ya da adres çubuğu: hiçbir şey başlatmadan Paraşüt ekranına */
export const GET = kapsamliRota(async function GET() {
  return redirect("/panel/parasut");
});

export const POST = kapsamliRota(async function POST(request: NextRequest) {
  await connection();
  // Başka bir siteden (alt alan adları dahil) gönderilen form bağlanmayı başlatamaz
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403, headers: NO_STORE });
  const user = await getCurrentUser();
  // yönetici-kapsamı: isletme Paraşüt hesabı bütün Türk lirası şubelerinin
  const kapsamKapali = kapsamKapisi(user, "isletme");
  if (kapsamKapali) return kapsamKapali;
  // Yalnız yönetici; personel ya da oturumsuz istek panele/girişe döner (bu adreste bilgi verilmez)
  if (!user) return redirect("/giris?next=%2Fpanel%2Fparasut");
  // yönetici-kapsamı: isletme kapsam yukarıdaki kapıda
  if (user.role !== "admin") return redirect("/");
  let raw: FormDataEntryValue | null = null;
  try {
    raw = (await request.formData()).get("hesap");
  } catch {
    raw = null;
  }
  const account = (typeof raw === "string" && raw.trim()) || DEFAULT_PARASUT_ACCOUNT;
  try {
    if (!(await isParasutAccount(account))) return back({ baglanti: "hata", neden: "hesap" });
    return redirect(await startParasutConnect(account, user.name, user.id));
  } catch (e) {
    // Adrese metin yazılmaz (G2): sabit neden kodu, ayrıntı işlem geçmişine
    await logActivity(user, "Paraşüt hesabı bağlanmadı", String((e as Error)?.message ?? e).slice(0, 300));
    return back({ baglanti: "hata", neden: "hata" });
  }
});
