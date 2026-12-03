/**
 * Kullanıcıya olduğu gibi gösterilecek hata (attempt() metnini döndürür; src/server/actions/util.ts buradan dışa
 * açar). Ayrı dosyada ve "server-only" yok: veritabanıyla gidip gelen testlerin doğrudan çalıştırdığı çekirdekler
 * (src/server/staff-requests/core.ts) aynı sınıfı fırlatır, eylemler ayrıca çevirmez.
 */
export class UserError extends Error {}

/**
 * Kalem artık yok (silinmiş, menüden kaldırılmış ya da sitenin listesinden düşmüş): yeniden denemek işe yaramaz. Toplu
 * işler (sabitlemenin geri alması, src/server/prices/pin.ts) bu kalemi yeniden denenecekler listesinde tutmaz
 */
export class GoneError extends UserError {}
