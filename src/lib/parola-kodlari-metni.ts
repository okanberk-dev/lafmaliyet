// Parola kurtarma kodlarının indirilen, kopyalanan ve yazdırılan metni (Yönetim konsolu › Yöneticiler › Parola kurtarma
// kodları; src/app/yonetim/(konsol)/yoneticiler/parola-kartlari.tsx). Saf: istemcide çalışır, kod sunucuya geri gitmez.

/** Bir kez gösterilen kodların indirilen ve yazdırılan metni (kod sunucuya geri gitmez) */
export function parolaKodlariMetni(codes: readonly string[], email: string): string {
  return [
    "Asil yönetim paneli: parola kurtarma kodları",
    `Hesap: ${email}`,
    "",
    "Parolanızı unutursanız Yönetim konsolunun giriş sayfasındaki \"Parolamı unuttum\" ile bu kodlardan biriyle yeni parola belirleyin.",
    "Her kod bir kez çalışır. Yeni kodlar oluşturulunca bunlar geçersiz olur. Güvenli bir yerde saklayın.",
    "",
    ...codes,
    "",
  ].join("\n");
}
