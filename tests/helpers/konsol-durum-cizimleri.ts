/**
 * Yönetim konsolunun Genel durum ve Lisans ve güncelleme sayfalarının bütün parçaları uydurma şube ve kasalarla, tek tek
 * çizilmiş ve dokunulmuş (tests/dil-konsol-durum.test.ts). Veri okuyan işlevler, eylemler ve bildirim balonu taklit; saat
 * sabit. Kasadan ve Merkez'den gelen metinler kasa deposunun sözleriyle birebir (shared/lisans.ts, api/_merkez.ts).
 */

import { createElement, Fragment, type FunctionComponent, type ReactElement, type ReactNode } from "react";

import type { KasaSatiri } from "../../src/app/yonetim/(konsol)/lisans/kasa-guncelleme";
import type { KasaDurumu } from "../../src/lib/asilpos/kasa-durumu";
import type { KanalSurumu, KasaKurulumu, KasaListesi } from "../../src/lib/asilpos/kasa-guncelleme";
import type { Dil } from "../../src/lib/dil";
import type { GenelDurum, GenelDurumGirdisi } from "../../src/lib/konsol-durum";
import { WRONG_PASSWORD } from "../../src/lib/step-up";

import { sahne } from "./kanca-sahnesi";
import { dildeCiz } from "./kullanici-cizimleri";
import { coz } from "./sunucu-cizimi";
import { adi, bildirimTaklidi, eylemTaklidi, koy, SIMDI, TAMAM, type Olay, type Parca } from "./sube-cizimleri";

const NOW = Date.parse(SIMDI);
const SAAT = 3_600_000;
const YOL = "/yonetim";

// ---------------------------------------------------------------- Sunucunun yerine sahteler

let istekDil: Dil = "tr";
/** Sayfaların okuduğu veri: çizimden önce konur */
let veri: Sayfa = {};
/** Sayfa veriyi oturumdan önce okumasın diye sıra: "oturum" ilk olmalı */
export const okumalar: string[] = [];

interface Sayfa {
  girdi?: GenelDurumGirdisi;
  subeler?: readonly Record<string, unknown>[];
  kasa?: Record<string, KasaDurumu>;
  uzaktan?: { ok: true; liste: KasaListesi } | { ok: false; error: string };
}

/** Sayfa ve bileşen modüllerinden önce çağrılır */
export function konsolDurumTaklitleri(): void {
  koy("server-only", {});
  eylemTaklidi("../../src/server/actions/kasa-guncelleme", ["kasaSimdiGuncelle", "kasaSurumuSabitle", "kasaSabitlemeyiKaldir"]);
  bildirimTaklidi();
  const oku =
    <T>(ad: string, f: () => T) =>
    async () => (okumalar.push(ad), f());
  koy("../../src/server/dil", { istekDili: async () => istekDil, sayfaBasligi: async (baslik: (dil: Dil) => string, alan = "panel") => ({ title: baslik(istekDil), alan }) });
  koy("../../src/server/auth/dal", { requireYonetim: oku("oturum", () => ({ id: 1, name: "Person One", email: "person1@ornek.com" })) });
  koy("../../src/server/db", { getDb: () => ({}), schema: {} });
  koy("../../src/server/asilpos/kasa-guncelleme", {
    kasaListesi: oku("kasalar", () => veri.uzaktan ?? (veri.girdi!.uzaktan.ok ? { ok: true, liste: { ...veri.girdi!.uzaktan, surumler: [] } } : veri.girdi!.uzaktan)),
  });
  koy("../../src/server/asilpos/kasa-durumu", { loadKasaDurumlari: oku("durumlar", () => veri.kasa ?? {}) });
  koy("../../src/server/branches", { listBranches: oku("şubeler", () => veri.subeler ?? []) });
  koy("../../src/server/sube-ekleme", {
    subeEklemeVerisi: oku("şube verisi", () => ({ rows: veri.girdi!.subeler, durum: veri.girdi!.kasa, gecisGunleri: veri.girdi!.gecisGunleri ?? {}, personel: veri.girdi!.personel })),
  });
  koy("../../src/server/yonetici-hesaplari", { yoneticiHesaplariVerisi: oku("yöneticiler", () => ({ yoneticiler: veri.girdi!.yoneticiler, benim: veri.girdi!.benim, emailConfigured: veri.girdi!.eposta ?? true })) });
}

// ---------------------------------------------------------------- Kasadan gelen metinler (kasa deposunun Türkçesi)

const engel = (neyi: string, neden: string) => `Son sürüm 0.60.0 ${neyi} bilmiyor; ${neden} diye o sürüm gönderilmez. Daha yeni bir sürüm çıkınca gönderilebilir`;
const MENU_BOZULMASIN = "bu dükkânın menüsü bozulmasın";
export const KIP_ENGELLERI = {
  panel: engel("menünün Asil yönetim panelinden alınmasını", MENU_BOZULMASIN),
  kip: engel("bu kasanın menü kaynağını (karma, yeni)", MENU_BOZULMASIN),
  profil: engel("bu dükkânın şube profilini (ülke, para birimi, vergi)", "tutarlar ve vergi yanlış görünmesin"),
  tanınmayan: "Bu sürüm bugün gönderilmez",
} as const;

export const LISANS_ILETILERI = {
  etkin: "Lisans etkin",
  bitiyor: "Lisans 12 Aralık 2026 tarihinde bitiyor: 3 gün kaldı",
  "bir gün": "Lisans 1 Mayıs 2027 tarihinde bitiyor: 1 gün kaldı",
  tarihli: "Lisans 30 Haziran 2027 tarihine kadar etkin",
  deneme: "Deneme süresi: 9 gün kaldı",
  "deneme, bir gün": "Deneme süresi: 1 gün kaldı",
  "süre, uyarı": "Lisansın süresi doldu: 5 gün sonra yeni satış kapanacak",
  "pasif, uyarı": "Lisans pasif: 1 gün sonra yeni satış kapanacak",
  "deneme, çevrimdışı": "Deneme süresi bitti: kasa Merkez'e ulaşamıyor, satış sürüyor. İnternet gelince lisans denetlenir",
  "süre, kapalı": "Lisansın süresi doldu: yeni satış kapalı. Kayıtlar ve raporlar açık",
  "pasif, kapalı": "Lisans pasif: yeni satış kapalı. Kayıtlar ve raporlar açık",
  tanınmayan: "Lisans askıda",
} as const;

export const GUNCELLEME_ETIKETLERI = [
  "Güncel", "Gün sonunda kurulacak", "Şimdi kuruluyor", "Kasada seçim bekliyor", "Kuruldu", "İndiriliyor", "Gün kapanınca kurulacak",
  "Kuruluyor", "Yeni sürüm deneniyor", "Sorun çıktı, eski sürüme döndü", "Sorun çıktı", "Güncelleme kapalı", "Durum bilinmiyor", "Kasa bugün meşgul",
] as const;

// ---------------------------------------------------------------- Uydurma veri

const ENYENI = { build: 600, version: "0.60.0" };
const SURUMLER = [
  { build: 600, surum: "0.60.0", tarih: "2026-11-20", not: null },
  { build: 580, surum: "0.58.0", tarih: null, not: null },
  { build: 500, surum: "0.50.0", tarih: "2026-10-01", not: null },
] as unknown as KanalSurumu[];
const AKTIF = { durum: "aktif", state: "aktif", message: LISANS_ILETILERI.etkin };

let sira = 0;
const kurulum = (x: Partial<KasaKurulumu> = {}): KasaKurulumu =>
  ({
    id: `kurulum${String(++sira).padStart(20, "0")}`, ad: "Counter", surum: "0.60.0", build: 600, lastSeen: NOW - 60_000, online: true, gunAcik: true, mod: "otomatik", kod: "NORTH", sube: "north",
    lisans: AKTIF, hedef: null, istekBekliyor: false, bekleyen: false, kipEngeli: null, guncelleme: null, sabit: null, ...x,
  }) as KasaKurulumu;
const SABIT = { build: 580, surum: "0.58.0", at: NOW - 9 * SAAT, kim: "Asil yönetim paneli", neden: "", donus: false, donuldu: false };

const satir = (x: Partial<KasaKurulumu> = {}, ek: Partial<KasaSatiri> = {}): KasaSatiri => ({ kurulum: kurulum(x), sube: "North", eski: false, ...ek });
const SATIRLAR: Record<string, KasaSatiri> = {
  "güncel": satir(),
  "gün kapalı, çevrimdışı": satir({ online: false, gunAcik: false, mod: "elle", lastSeen: NOW - 30 * SAAT }),
  "geride": satir({ build: 500, surum: "0.50.0", istekBekliyor: true }),
  "sürümü yazılmamış": satir({ surum: null, build: 500, gunAcik: null, mod: null, lastSeen: null, ad: null }),
  "sürümü bilinmiyor": satir({ surum: null, build: null, ad: null, kod: null, mod: "baska" }),
  "sabit, panelden": satir({ build: 580, surum: "0.58.0", sabit: SABIT }),
  "sabit, kişiden": satir({ build: 580, surum: "0.58.0", sabit: { ...SABIT, kim: "Person Two", neden: "printer trouble", donuldu: true } }),
  "sabit, adsız": satir({ build: 500, surum: "0.50.0", sabit: { ...SABIT, surum: "", kim: "" } }),
  "eşleşmeyen": satir({ kod: "FARAWAY", sube: "faraway" }, { sube: null }),
  "eşleşmeyen, adsız": satir({ ad: null, kod: null, sube: null, lastSeen: null }, { sube: null }),
  "eski kurulum": satir({ ad: "Old computer", lastSeen: NOW - 900 * SAAT, online: false }, { eski: true }),
  "lisans bilgisi yok": satir({ lisans: null }),
  "lisans iletisiz": satir({ lisans: { durum: "pasif", state: "kapali", message: "" } }),
  ...Object.fromEntries(Object.entries(LISANS_ILETILERI).map(([ad, message]) => [`lisans, ${ad}`, satir({ lisans: { durum: "pasif", state: "uyari", message } })])),
  ...Object.fromEntries(Object.entries(KIP_ENGELLERI).map(([ad, kipEngeli]) => [`engel, ${ad}`, satir({ build: 500, surum: "0.50.0", kipEngeli })])),
  ...Object.fromEntries(GUNCELLEME_ETIKETLERI.map((etiket) => [`güncelleme, ${etiket}`, satir({ guncelleme: { etiket, mesaj: "" } })])),
};

const sube = (id: string, name: string, x: object = {}) => ({ id, name, kind: "fiziksel", posSource: "asilpos", active: true, country: "TR", businessType: "kafe", deletedAt: null, ...x });
const kur = (x: object = {}) => ({ durum: "kurulu" as const, sonGun: "2026-11-23", bekleyen: null, ...x });
const BEKLIYOR = { durum: "bekliyor" as const, sonGecerlilik: "2026-12-12T00:00:00Z" };
const yonetici = (id: number, x: object = {}) => ({ id, name: `Person ${id}`, active: true, twoFactor: true, anaAdmin: id === 1, ...x });

const girdi = (x: Partial<GenelDurumGirdisi> = {}): GenelDurumGirdisi => ({
  now: NOW, meId: 1, subeler: [sube("north", "North")], kasa: { north: kur() }, personel: { north: "teslim" }, yoneticiler: [yonetici(1)], benim: { ikiAdim: true, kalanKod: 8 },
  uzaktan: { ok: true, kurulumlar: [kurulum()], enYeni: ENYENI }, ...x,
});
const DOLU: Partial<GenelDurumGirdisi> = {
  subeler: [
    sube("north", "North"), sube("south", "South"), sube("east", "East"), sube("west", "West", { country: "KE", businessType: "perakende" }), sube("hill", "Hill"), sube("lake", "Lake"),
    sube("port", "Port", { posSource: "modpos" }), sube("park", "Park", { posSource: "yok" }), sube("old", "Closed one", { active: false }), sube("web", "example.org", { kind: "online", posSource: "yok" }),
  ],
  kasa: { north: kur(), south: kur({ sonGun: null }), east: kur(), west: kur({ sonGun: null }), hill: BEKLIYOR, lake: { durum: "yok" }, port: { durum: "yok" }, park: { durum: "yok" }, old: { durum: "yok" } },
  gecisGunleri: { west: null },
  personel: { north: "teslim", south: "teslim", east: "teslim", west: "teslim", hill: "yok", lake: "yok" },
  yoneticiler: [yonetici(1, { twoFactor: false }), yonetici(2, { twoFactor: false }), yonetici(3), yonetici(4, { active: false, twoFactor: false })],
  benim: { ikiAdim: false, kalanKod: 0, parolaKodu: 0 },
  eposta: false,
  uzaktan: {
    ok: true,
    enYeni: ENYENI,
    kurulumlar: [
      kurulum(),
      kurulum({ sube: "south", kod: "SOUTH", online: false, lastSeen: NOW - 48 * SAAT, build: 500, surum: "0.50.0" }),
      kurulum({ sube: "east", kod: "EAST", lisans: { durum: "pasif", state: "uyari", message: LISANS_ILETILERI["süre, uyarı"] }, build: 480, surum: null }),
    ],
  },
};
/** Genel durum'un girdileri: her madde, her kart durumu, her sayı */
export const GIRDILER: Record<string, GenelDurumGirdisi> = {
  "sakin": girdi(),
  "dolu": girdi(DOLU),
  "bir kod": girdi({ benim: { ikiAdim: true, kalanKod: 1, parolaKodu: 3 }, eposta: true }),
  "iki kod": girdi({ benim: { ikiAdim: true, kalanKod: 2 } }),
  "kod yok": girdi({ benim: { ikiAdim: true, kalanKod: 0 } }),
  "üç yöneticide iki adımlı yok": girdi({ yoneticiler: [yonetici(1), ...[2, 3, 4].map((id) => yonetici(id, { twoFactor: false }))] }),
  "gerçek gün geliyor": girdi({ subeler: [sube("west", "West", { country: "KE", businessType: "perakende" })], kasa: { west: kur() }, personel: { west: "teslim" }, gecisGunleri: { west: null } }),
  "kısa kesinti": girdi({ uzaktan: { ok: true, kurulumlar: [kurulum({ online: false, lastSeen: NOW - SAAT })], enYeni: ENYENI } }),
  "hiç görülmedi": girdi({ uzaktan: { ok: true, kurulumlar: [kurulum({ online: false, lastSeen: null })], enYeni: null } }),
  "kasa bağlı değil": girdi({ uzaktan: { ok: true, kurulumlar: [], enYeni: ENYENI } }),
  "Uzaktan kapalı": girdi({ uzaktan: { ok: false, error: "AsilPOS Uzaktan'a bağlanılamadı." } }),
  "Uzaktan'ın kendi cümlesi": girdi({ uzaktan: { ok: false, error: "Bugün bakım var" } }),
  "şube yok": girdi({ subeler: [], kasa: {}, personel: {}, uzaktan: { ok: true, kurulumlar: [], enYeni: null } }),
  "bir kapalı şube": girdi({ subeler: [sube("north", "North"), sube("old", "Closed one", { active: false })], kasa: { north: kur(), old: { durum: "yok" } } }),
};
/** Kişinin yazdığı adlar: iki dilde de yazıldığı gibi */
export const YAZILAN = { sube: "Çınaraltı Şubesi", kasa: "Üst kat kasası", kisi: "Gülşen Öz", neden: "yazıcı arızası" } as const;
const ADLI = girdi({
  subeler: [sube("north", YAZILAN.sube)],
  uzaktan: { ok: true, enYeni: ENYENI, kurulumlar: [kurulum({ ad: YAZILAN.kasa, build: 500, surum: "0.50.0", online: false, lastSeen: NOW - 48 * SAAT, sabit: null })] },
});

/** `genelDurum`un çıktısı, çevrilmeden önceki alanlarıyla (sonradan gelen alan kaydın biçimini değiştirmez) */
export function durumOzeti(d: GenelDurum): object {
  const kart = ({ id, ad, href, durum, ton, posSource, surum, sonGorulme, sonGun }: GenelDurum["subeKartlari"][number]) => ({ id, ad, href, durum, ton, posSource, surum, sonGorulme, sonGun });
  return { ...d, subeKartlari: d.subeKartlari.map(kart) };
}

export async function genelDurumlar(dil: Dil): Promise<Record<string, GenelDurum>> {
  const { genelDurum } = (await import("../../src/lib/konsol-durum")) as { genelDurum: (g: GenelDurumGirdisi, dil?: Dil) => GenelDurum };
  return Object.fromEntries(Object.entries(GIRDILER).map(([ad, g]) => [ad, genelDurum(g, dil)]));
}

// ---------------------------------------------------------------- Çizimler

export async function konsolParcalari(): Promise<Record<string, Parca>> {
  const g = await import("../../src/app/yonetim/(konsol)/genel-durum");
  const { KasaGuncellemeListesi } = await import("../../src/app/yonetim/(konsol)/lisans/kasa-guncelleme");
  const durumlar = { tr: await genelDurumlar("tr"), en: await genelDurumlar("en") };
  const p = (bilesen: unknown, props: (dil: Dil) => object): Parca => ({ bilesen, props }) as unknown as Parca;
  const out: Record<string, Parca> = {
    sihirbazlar: p(g.Sihirbazlar, (dil) => ({ dil })),
    "iskelet, özet": p(g.OzetIskeleti, () => ({})),
    "iskelet, liste": p(g.ListeIskeleti, () => ({})),
    "iskelet, iki satır": p(g.ListeIskeleti, () => ({ satir: 2 })),
    "kasalar, hepsi": p(KasaGuncellemeListesi, () => ({ satirlar: Object.values(SATIRLAR), enYeni: ENYENI, surumler: SURUMLER })),
  };
  for (const ad of Object.keys(GIRDILER)) {
    out[`özet, ${ad}`] = p(g.Ozet, (dil) => ({ d: durumlar[dil][ad], dil }));
    out[`dikkat, ${ad}`] = p(g.DikkatListesi, (dil) => ({ maddeler: durumlar[dil][ad].dikkat, dil }));
    out[`kartlar, ${ad}`] = p(g.SubeKartlari, (dil) => ({ kartlar: durumlar[dil][ad].subeKartlari, dil }));
  }
  // Bağlantısı panele giden madde (bugün yok; bileşen tanır)
  out["dikkat, panele giden"] = p(g.DikkatListesi, (dil) => ({ maddeler: [{ ...durumlar[dil].dolu.dikkat[0], dis: true, href: "https://ornek.com/panel/hesabim" }], dil }));
  for (const [ad, s] of Object.entries(SATIRLAR)) out[`kasa, ${ad}`] = p(KasaGuncellemeListesi, () => ({ satirlar: [s], enYeni: ENYENI, surumler: SURUMLER }));
  out["kasa, kanal okunmadı"] = p(KasaGuncellemeListesi, () => ({ satirlar: [SATIRLAR["güncel"]], enYeni: null, surumler: [] }));
  // Satırın kendisi (dışarı verilmez): listenin öğesinden; düğmelerine tek başına dokunulur
  const Satir = sahne(KasaGuncellemeListesi as (p: object) => ReactNode, { satirlar: [SATIRLAR["güncel"]], enYeni: ENYENI, surumler: SURUMLER }).tek((e) => adi(e) === "Satir").type;
  const tek = (s: KasaSatiri, ek: object = {}) => p(Satir, () => ({ s, enYeni: ENYENI, surumler: SURUMLER, ...ek }));
  out["satır, geride"] = tek(SATIRLAR.geride);
  out["satır, kanal okunmadı"] = tek(SATIRLAR["sürümü yazılmamış"], { enYeni: null });
  out["satır, sabit"] = tek(SATIRLAR["sabit, panelden"]);
  out["satır, adsız"] = tek(SATIRLAR["sürümü bilinmiyor"]);
  return out;
}

/** Parola penceresinde kalan hata (dokunuşun sonucu olarak okunur) */
export const pencereHatalari: Record<string, string | null> = {};

export function konsolOlaylari(): Record<string, Olay> {
  const sor =
    (ad: string, dugme: number, once?: (d: Parameters<Olay[1]>[0]) => void): Olay[1] =>
    async (d) => {
      d.bas(dugme);
      once?.(d);
      pencereHatalari[ad] = await d.parolayla();
    };
  const RET = { ok: false as const, error: "Refused" };
  const olay = (ad: string, parca: string, dugme: number, y: Olay[2], once?: (d: Parameters<Olay[1]>[0]) => void): [string, Olay] => [ad, [parca, sor(ad, dugme, once), y]];
  const oldu = TAMAM({ metin: "Sent" });
  return Object.fromEntries([
    olay("güncelle", "satır, geride", 0, oldu),
    olay("güncelle, kanal okunmadı", "satır, kanal okunmadı", 0, oldu),
    olay("güncelle, adsız kasa", "satır, adsız", 0, oldu),
    olay("güncelle, ret", "satır, geride", 0, RET),
    olay("güncelle, parola yanlış", "satır, geride", 0, { ok: false, error: WRONG_PASSWORD }),
    olay("sabitlemeyi kaldır", "satır, sabit", 0, oldu),
    olay("sabitle", "satır, geride", 1, oldu),
    olay("sabitle, eski sürüm seçildi", "satır, geride", 1, oldu, (d) => {
      const id = d.s.tek((e) => typeof e.props.id === "string" && e.props.id.startsWith("sabit-")).props.id as string;
      d.yaz(id, "580");
    }),
    olay("sabitle, sürüm kalmadı", "satır, geride", 1, oldu, (d) => d.s.ciz({ surumler: [] })),
  ]);
}

// ---------------------------------------------------------------- Sayfaların tamamı (sunucu ağacı çözülmüş)

const LISTE = (kurulumlar: KasaKurulumu[], enYeni: KasaListesi["enYeni"] = ENYENI): KasaListesi => ({ kurulumlar, enYeni, surumler: SURUMLER });
const SUBELER = [
  sube("north", "North"), sube("south", "South"), sube("east", "East"), sube("lake", "Lake"), sube("old", "Closed one", { active: false }), sube("gone", "Gone", { deletedAt: new Date(NOW) }), sube("web", "example.org", { kind: "online" }),
];
const KASA: Record<string, KasaDurumu> = { north: kur(), south: kur({ sonGun: null }), east: BEKLIYOR, lake: { durum: "yok" } };
const SAYFALAR: Record<string, { yol: "genel" | "lisans"; veri: Sayfa }> = {
  ...Object.fromEntries(["sakin", "dolu", "Uzaktan kapalı", "Uzaktan'ın kendi cümlesi", "şube yok"].map((ad) => [`Genel durum, ${ad}`, { yol: "genel" as const, veri: { girdi: GIRDILER[ad] } }])),
  "Genel durum, yazılan adlar": { yol: "genel", veri: { girdi: ADLI } },
  "Lisans, kasalar": {
    yol: "lisans",
    veri: {
      subeler: SUBELER,
      kasa: KASA,
      uzaktan: { ok: true, liste: LISTE([kurulum(), kurulum({ lastSeen: NOW - 900 * SAAT, online: false }), kurulum({ sube: "south", kod: "SOUTH", sabit: SABIT }), kurulum({ sube: "faraway", kod: "FARAWAY" })]) },
    },
  },
  "Lisans, kasa yok": { yol: "lisans", veri: { subeler: SUBELER, kasa: KASA, uzaktan: { ok: true, liste: LISTE([], null) } } },
  "Lisans, şube yok": { yol: "lisans", veri: { subeler: [], uzaktan: { ok: true, liste: LISTE([]) } } },
  "Lisans, liste alınamadı": { yol: "lisans", veri: { subeler: SUBELER, kasa: KASA, uzaktan: { ok: false, error: "AsilPOS Uzaktan'a bağlanılamadı." } } },
  "Lisans, ucun kendi cümlesi": { yol: "lisans", veri: { subeler: SUBELER, kasa: KASA, uzaktan: { ok: false, error: "Bugün bakım var" } } },
  "Lisans, yazılan adlar": {
    yol: "lisans",
    veri: {
      subeler: [sube("north", YAZILAN.sube)],
      kasa: { north: kur() },
      uzaktan: { ok: true, liste: LISTE([kurulum({ ad: YAZILAN.kasa, build: 580, surum: "0.58.0", sabit: { ...SABIT, kim: YAZILAN.kisi, neden: YAZILAN.neden } })]) },
    },
  },
};

const sayfaModulu = (yol: "genel" | "lisans") =>
  (yol === "genel" ? import("../../src/app/yonetim/(konsol)/page") : import("../../src/app/yonetim/(konsol)/lisans/page")) as unknown as Promise<{
    default: FunctionComponent;
    metadata?: { title: string };
    generateMetadata?: () => Promise<{ title: string; alan: string }>;
  }>;

/** Sayfa adı → dilde çizimi ve sekme başlığı */
export async function konsolSayfalari(): Promise<Record<string, (dil: Dil) => Promise<{ html: string; baslik: string; okumalar: string[] }>>> {
  return Object.fromEntries(
    Object.entries(SAYFALAR).map(([ad, x]) => [
      ad,
      async (dil: Dil) => {
        istekDil = dil;
        veri = x.veri;
        okumalar.length = 0;
        const m = await sayfaModulu(x.yol);
        const Sayfa = m.default as () => ReactElement;
        const html = dildeCiz("tr", createElement(Fragment, null, (await coz(Sayfa())) as ReactNode), { yol: YOL });
        return { html, baslik: (m.metadata ?? (await m.generateMetadata!())).title, okumalar: [...okumalar] };
      },
    ]),
  );
}

/** İstekten önce çizilen kabuk: Suspense'lerin içi açılmadan, iskeletleriyle. Dile bağlı metin burada durmaz */
export async function konsolKabugu(yol: "genel" | "lisans"): Promise<string> {
  const Sayfa = (await sayfaModulu(yol)).default as () => ReactElement;
  return dildeCiz("tr", kabuk(Sayfa()), { yol: YOL });
}

const SUSPENSE = Symbol.for("react.suspense");
/** Suspense'in yerine `fallback`'i */
function kabuk(node: ReactNode): ReactNode {
  if (Array.isArray(node)) return node.map((n, i) => createElement(Fragment, { key: i }, kabuk(n as ReactNode)));
  if (!node || typeof node !== "object" || !("props" in node)) return node;
  const el = node as ReactElement<{ children?: ReactNode; fallback?: ReactNode }>;
  if ((el.type as unknown) === SUSPENSE) return el.props.fallback;
  return el.props.children === undefined ? el : createElement(el.type, { ...el.props, key: el.key }, kabuk(el.props.children));
}
