/**
 * Adresteki parça ([id], [cari]) düz metin olarak. Next sayfaya parçayı kodlanmış verir ("marina%20s%C3%BCt"); sayfanın kendi
 * adresi kurulurken önce burada çözülür, sonra `encodeURIComponent` ile kodlanır. Çözülmeden kodlanınca parça iki kez
 * kodlanır ("%2520") ve düğme "Sayfa bulunamadı"ya götürür. Bozuk % dizisi olduğu gibi kalır (hata atmaz).
 */
export function adresParcasi(ham: string): string {
  try {
    return decodeURIComponent(ham);
  } catch {
    return ham;
  }
}
