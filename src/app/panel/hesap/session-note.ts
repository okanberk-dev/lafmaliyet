import { hesapMetin } from "@/app/panel/hesap/hesap-metin";
import type { Dil } from "@/lib/dil";

/*
 * Hesabım'da oturum sürümünü artıran işlemlerin uyarısı (parola değiştirme, iki adımlı doğrulamayı açma ve kapatma,
 * diğer cihazlardaki oturumları kapatma): öteki cihazların oturumları kapanır, yöneticinin Claude bağlantısı da düşer
 * (bağlantı oturum sürümüne bağlı; docs/CLAUDE-BAGLANTISI.md). Ekran bunu işlemden önce söyler (denetim YO-08). Saf modül.
 */

export const CLAUDE_NOTE = hesapMetin.tr.oturumNotu.claude;

/** Cümlenin başı: hangi işlemden sonra (dil-sabit: metnin adı; ekrana katalogdaki cümle çıkar) */
const NE_ZAMAN = { Açılınca: "acilinca", Değişince: "degisince" } as const;

/** Uyarı kişinin dilinde. `when`: cümlenin başı; `claude`: kişinin etkin bir Claude bağlantısı var (yalnız yönetici) */
export const oturumNotuOf =
  (dil: Dil) =>
  (claude: boolean, when?: keyof typeof NE_ZAMAN): string => {
    const m = hesapMetin(dil).oturumNotu;
    const base = when ? m[NE_ZAMAN[when]] : m.kapanir;
    return claude ? `${base} ${m.claude}` : base;
  };

export const sessionsNote = oturumNotuOf("tr");
