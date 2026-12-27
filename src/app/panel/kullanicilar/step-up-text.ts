/*
 * Kullanıcılar'daki parola onayı penceresinin metinleri (kural src/lib/step-up.ts'te). Saf modül: testler doğrudan
 * çalıştırır. Her açıklama aynı cümleyle biter; neyin onaylandığı başlıkta ya da açıklamada adıyla yazar.
 */

import { twoFactorResetText } from "@/lib/admin-security";
import type { Dil } from "@/lib/dil";
import type { StepUpChange } from "@/lib/step-up";

import { relinkText } from "./access";
import { erisimMetin } from "./erisim-metin";

/** Onay metinlerinin son cümlesinin Türkçesi (tests/yonetici-onayi.test.ts); ekran kataloğun kendisini okur */
export const STEP_UP_CLOSING = erisimMetin.tr.onay.kendiParolaniz;

export type StepUpText = { title: string; description: string; confirmLabel: string; danger: boolean };

type Target = {
  name: string;
  email: string;
  invite: "none" | "pending" | "expired";
  liveLink: { kind: "invite" | "reset"; until: string } | null;
};

export type StepUpTextCase =
  /** Kullanıcı ekle, rol Yönetici */
  | { kind: "create"; name: string; mode: "password" | "invite" }
  /** Düzenleme penceresinde Kaydet: `name` ve `email` formdaki yeni değerler */
  | { kind: "save"; user: Target; changes: StepUpChange[]; name: string; email: string }
  /** Listedeki aktif / pasif anahtarı (yönetici satırı) */
  | { kind: "toggle"; name: string; active: boolean; invite: Target["invite"] }
  | { kind: "link"; user: Target }
  /** `required`: hedef rolde iki adımlı zorunlu (twoFactorRequiredFor, src/lib/admin-security.ts); kişi girişte kurulum ekranına gider */
  | { kind: "2fa"; required?: boolean }
  | { kind: "delete"; name: string }
  /** Sunucu parola istedi ama istemcinin kuralı beklemiyordu (eski satır, rol başka sekmede değişmiş) */
  | { kind: "fallback" };

type OnayMetni = typeof erisimMetin.tr.onay;

function changeSentence(m: OnayMetni["degisen"], change: StepUpChange, changes: StepUpChange[], name: string, user: Target, email: string): string {
  const password = changes.includes("password");
  switch (change) {
    case "promote": {
      const promote = m.yoneticiOlur(name);
      // Sunucu yönetici yapınca geçerli bağlantıyı iptal eder; parola da belirleniyorsa bağlantı zaten anlamsız
      if (!user.liveLink || password) return promote;
      return `${promote} ${user.liveLink.kind === "invite" ? m.davetIptal : m.sifirlamaIptal}`;
    }
    case "demote":
      return m.yoneticiOlmaz(name);
    case "deactivate":
      return m.pasif(name);
    case "activate":
      // Pasif yapılınca davet bağlantısı da iptal olmuştu; davetliye aynı kayıtta parola verilirse bağlantı gerekmez
      return user.invite === "none" || password ? m.girebilir(name) : m.davetGerekir(name);
    case "email":
      return m.eposta(user.email, email.trim().toLowerCase());
    case "password":
      if (user.invite === "none") return m.parola(name);
      return user.liveLink ? m.parolaDavetli(name) : m.parolaIlk(name);
  }
}

/** Parola onayının metni, okuyanın dilinde */
export function stepUpText(c: StepUpTextCase, dil: Dil = "tr"): StepUpText {
  const m = erisimMetin(dil).onay;
  const close = (...sentences: string[]) => [...sentences, m.kendiParolaniz].join(" ");
  switch (c.kind) {
    case "create":
      return {
        title: m.yoneticiEkle.baslik(c.name.trim()),
        description: close(m.yoneticiEkle.aciklama),
        confirmLabel: c.mode === "password" ? m.yoneticiEkle.parola : m.yoneticiEkle.davet,
        danger: false,
      };
    case "save": {
      const name = c.name.trim() || c.user.name;
      return {
        title: m.kaydet.baslik,
        description: close(...c.changes.map((ch) => changeSentence(m.degisen, ch, c.changes, name, c.user, c.email))),
        confirmLabel: m.kaydet.dugme,
        danger: c.changes.includes("deactivate") || c.changes.includes("demote"),
      };
    }
    case "toggle":
      return c.active
        ? {
            title: m.aktif.baslik(c.name),
            // Davetlinin bağlantısı pasif yapılınca iptal olmuştu, parolası da yok
            description: close(c.invite === "none" ? m.aktif.yonetici : m.aktif.davetli),
            confirmLabel: m.aktif.dugme,
            danger: false,
          }
        : { title: m.pasif.baslik(c.name), description: close(m.pasif.aciklama), confirmLabel: m.pasif.dugme, danger: true };
    case "link": {
      const invite = c.user.invite !== "none";
      const risk = invite ? m.baglanti.davetli : m.baglanti.parolali;
      const relink = relinkText(c.user, dil);
      // Geçerli bağlantı varken "eskisi çalışmaz olur" sorusu da burada: ayrıca bir onay penceresi açılmaz
      if (c.user.liveLink) return { title: relink.title, description: close(relink.description, risk), confirmLabel: m.baglanti.dugme, danger: false };
      return { title: invite ? relink.title : m.baglanti.sifirlamaBaslik(c.user.name), description: close(risk), confirmLabel: m.baglanti.dugme, danger: false };
    }
    case "2fa":
      return { title: m.ikiAdim.baslik, description: close(twoFactorResetText(c.required === true, dil)), confirmLabel: m.ikiAdim.dugme, danger: true };
    case "delete":
      return { title: m.sil.baslik(c.name), description: close(m.sil.aciklama), confirmLabel: m.sil.dugme, danger: true };
    case "fallback":
      return { title: m.yedek.baslik, description: close(m.yedek.aciklama), confirmLabel: m.yedek.dugme, danger: false };
  }
}
