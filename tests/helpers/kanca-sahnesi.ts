// İstemci bileşenini tarayıcısız sınamak için kanca sahnesi (P4: kaynak metnine bakan testlerin davranış testine çevrilmesi).
//
// Bileşen işlevi React'in kanca dağıtıcısı yerine buradaki küçük bir dağıtıcıyla çağrılır: useState, useEffect, useRef…
// gerçekten çalışır, bileşenin döndürdüğü öğe ağacı (sığ: alt bileşenler çizilmez, öğe olarak kalır) okunur, öğelerin
// olay işleyicileri (onClick, onPointerEnter…) çağrılır, durum değişince bileşen yeniden çizilir, etkiler (useEffect)
// bağımlılıklarına göre çalışır ve temizlenir. Tarayıcı yoktur: etkinin dokunduğu `window` ve `document` sahteOrtam ile
// Node'un EventTarget'ı üstüne kurulur (addEventListener / dispatchEvent gerçek). React'in kendi çizimi değildir; yalnız
// bileşenin mantığını (hangi olayda ne yapıldığı, hangi eylemin hangi değerle çağrıldığı) sınamak içindir. Ekrana
// çıkan HTML için renderToStaticMarkup kullanılır.

import { Children, isValidElement, type Context, type ReactElement, type ReactNode } from "react";
import * as React from "react";

type Internals = { H: unknown };
const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: Internals })
  .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

const PORTAL = Symbol.for("react.portal");

/**
 * Geçişin (useTransition'ın start'ı) eşzamanlı bölümünde istenen durum güncellemeleri: React 19'da bunlar geçiş
 * güncellemesidir, eylemin sözü bitene dek ekrana çıkmaz (iyimser gizleme geçişin dışında yapılmalı). `await`'ten
 * sonrakiler hemen uygulanır
 */
let gecisKuyrugu: (() => void)[] | null = null;

type Deps = readonly unknown[] | undefined | null;
const degisti = (a: Deps, b: Deps) => !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]));

interface Etki {
  fn: () => void | (() => void);
  deps: Deps;
  temizle?: void | (() => void);
  bekliyor: boolean;
}

export interface Sahne<P> {
  /** Son çizimde bileşenin döndürdüğü ağaç */
  readonly agac: ReactNode;
  /** Bileşen kaç kez çizildi */
  readonly cizim: number;
  /** Prop'ları değiştirip yeniden çizer */
  ciz(props?: Partial<P>): void;
  /** Ağaçta yüklemi tutan öğeler (portallar ve öğe değerli prop'lar dahil; alt bileşenlerin içine girilmez) */
  bul(yuklem: (el: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>>[];
  /** Ağaçtaki portallar (createPortal): çizildikleri kap ve çocukları */
  portallar(): { containerInfo: unknown; children: ReactNode }[];
  /** Tek öğe: yoksa ya da birden çoksa hata */
  tek(yuklem: (el: ReactElement<Record<string, unknown>>) => boolean, ne?: string): ReactElement<Record<string, unknown>>;
  /** Bekleyen söz zincirlerinin (eylem, geçiş) bitmesini bekler; araya giren durum değişiklikleri çizilir */
  bekle(): Promise<void>;
  /** Bileşeni kaldırır: etkilerin temizliği çalışır */
  kaldir(): void;
  /** Sayfadan çıkılır, sayfa gizli saklanır (React Activity): etkiler temizlenir; `geriDon` geri getirir */
  gizle(): void;
  /** Sayfadan çıkılıp geri dönülür (React Activity): etkiler temizlenir ve yeniden çalışır, durum ve ref'ler kalır */
  geriDon(): void;
}

export interface SahneSecenekleri {
  /** useContext'in döndüreceği değerler (verilmeyen bağlam varsayılan değerini verir) */
  baglam?: Map<Context<unknown>, unknown>;
}

/** Bileşeni kanca sahnesinde çizer (ilk çizim ve etkileri hemen çalışır) */
export function sahne<P extends object>(Bilesen: (props: P) => ReactNode, ilk: P, secenek: SahneSecenekleri = {}): Sahne<P> {
  let props = ilk;
  const kancalar: unknown[] = [];
  let sira = 0;
  let agac: ReactNode = null;
  let cizim = 0;
  let islemde = false;
  let kirli = false;
  let kaldirildi = false;
  const etkiler: Etki[] = [];
  const sozler = new Set<Promise<unknown>>();

  const izle = (p: unknown) => {
    if (p && typeof (p as Promise<unknown>).then === "function") {
      const s = Promise.resolve(p as Promise<unknown>).finally(() => sozler.delete(s));
      // Reddedilen söz sahnede yutulmaz: bekle() onu atar
      sozler.add(s);
    }
  };

  const yenile = () => {
    if (kaldirildi) return;
    if (islemde) {
      kirli = true;
      return;
    }
    dongu();
  };

  const kanca = <T>(kur: () => T): T => {
    const i = sira++;
    if (!(i in kancalar)) kancalar[i] = kur();
    return kancalar[i] as T;
  };

  const etkiKancasi = (fn: Etki["fn"], deps: Deps) => {
    const e = kanca<Etki>(() => ({ fn, deps: undefined, bekliyor: true }));
    if (e.bekliyor || degisti(e.deps, deps)) {
      e.fn = fn;
      e.deps = deps;
      e.bekliyor = true;
      if (!etkiler.includes(e)) etkiler.push(e);
    }
  };

  const dagitici = {
    useState<S>(baslangic: S | (() => S)) {
      const h = kanca(() => {
        const kutu: { v: S; set: (u: unknown) => void } = { v: typeof baslangic === "function" ? (baslangic as () => S)() : baslangic, set: () => {} };
        // Geçişte yazılan geçiş bitene kadar görünmez ama sırasını korur: sonra yazılanın üstüne geçmez (React'in güncelleme kuyruğu)
        let taban = kutu.v;
        let sirada: { u: unknown; bekler: boolean }[] = [];
        const isle = () => {
          let yeni = taban;
          for (const x of sirada) if (!x.bekler) yeni = typeof x.u === "function" ? (x.u as (s: S) => S)(yeni) : (x.u as S);
          if (!sirada.some((x) => x.bekler)) {
            taban = yeni;
            sirada = [];
          }
          if (Object.is(yeni, kutu.v)) return;
          kutu.v = yeni;
          yenile();
        };
        kutu.set = (u: unknown) => {
          const x = { u, bekler: gecisKuyrugu !== null };
          sirada.push(x);
          gecisKuyrugu?.push(() => {
            x.bekler = false;
            isle();
          });
          if (!x.bekler) isle();
        };
        return kutu;
      });
      return [h.v, h.set];
    },
    useReducer<S, A>(reducer: (s: S, a: A) => S, arg: S, init?: (a: S) => S) {
      const h = kanca(() => {
        const kutu: { v: S; dispatch: (a: A) => void } = { v: init ? init(arg) : arg, dispatch: () => {} };
        kutu.dispatch = (a: A) => {
          if (gecisKuyrugu) return void gecisKuyrugu.push(() => kutu.dispatch(a));
          const yeni = reducer(kutu.v, a);
          if (Object.is(yeni, kutu.v)) return;
          kutu.v = yeni;
          yenile();
        };
        return kutu;
      });
      return [h.v, h.dispatch];
    },
    useRef<T>(baslangic: T) {
      return kanca(() => ({ current: baslangic }));
    },
    useMemo<T>(fn: () => T, deps: Deps) {
      const h = kanca(() => ({ v: undefined as T, deps: undefined as Deps, ilk: true }));
      if (h.ilk || degisti(h.deps, deps)) {
        h.v = fn();
        h.deps = deps;
        h.ilk = false;
      }
      return h.v;
    },
    useCallback<T>(fn: T, deps: Deps) {
      return dagitici.useMemo(() => fn, deps);
    },
    useEffect: etkiKancasi,
    useLayoutEffect: etkiKancasi,
    useInsertionEffect: etkiKancasi,
    useImperativeHandle() {
      sira++;
    },
    useDebugValue() {},
    useId() {
      const i = sira;
      return kanca(() => `«s${i}»`);
    },
    useContext<T>(ctx: Context<T>) {
      if (secenek.baglam?.has(ctx as Context<unknown>)) return secenek.baglam.get(ctx as Context<unknown>) as T;
      return (ctx as unknown as { _currentValue: T })._currentValue;
    },
    useSyncExternalStore<T>(subscribe: (cb: () => void) => () => void, getSnapshot: () => T) {
      const h = kanca(() => ({ birak: subscribe(() => yenile()) }));
      void h;
      return getSnapshot();
    },
    useTransition() {
      const h = kanca(() => {
        const kutu: { bekliyor: boolean; start: (fn: () => unknown) => void } = { bekliyor: false, start: () => {} };
        kutu.start = (fn: () => unknown) => {
          const dis = gecisKuyrugu;
          const kuyruk: (() => void)[] = [];
          gecisKuyrugu = kuyruk;
          let r: unknown;
          try {
            r = fn();
          } finally {
            gecisKuyrugu = dis;
          }
          const uygula = () => {
            for (const g of kuyruk.splice(0)) g();
          };
          if (r && typeof (r as Promise<unknown>).then === "function") {
            kutu.bekliyor = true;
            yenile();
            izle(
              Promise.resolve(r).finally(() => {
                uygula();
                kutu.bekliyor = false;
                yenile();
              }),
            );
          } else uygula();
        };
        return kutu;
      });
      return [h.bekliyor, h.start];
    },
    useDeferredValue<T>(v: T) {
      return v;
    },
    useOptimistic<S, A>(state: S, update?: (s: S, a: A) => S) {
      const h = kanca<{ v: S | undefined; set: (a: A) => void }>(() => ({ v: undefined, set: () => {} }));
      h.set = (a: A) => {
        h.v = update ? update(h.v ?? state, a) : (a as unknown as S);
        yenile();
      };
      return [h.v ?? state, h.set];
    },
    useActionState<S, P>(action: (s: S, p: P) => S | Promise<S>, baslangic: S) {
      const h = kanca(() => {
        const kutu: { v: S; bekliyor: boolean; dispatch: (p: P) => void } = { v: baslangic, bekliyor: false, dispatch: () => {} };
        kutu.dispatch = (p: P) => {
          const r = action(kutu.v, p);
          kutu.bekliyor = true;
          yenile();
          izle(
            Promise.resolve(r).then((v) => {
              kutu.v = v;
              kutu.bekliyor = false;
              yenile();
            }),
          );
        };
        return kutu;
      });
      return [h.v, h.dispatch, h.bekliyor];
    },
    useEffectEvent<F extends (...a: never[]) => unknown>(fn: F) {
      const h = kanca(() => ({ fn, cagir: ((...a: never[]) => h.fn(...a)) as F }));
      h.fn = fn;
      return h.cagir;
    },
    useHostTransitionStatus() {
      return { pending: false, data: null, method: null, action: null };
    },
    use<T>(x: Context<T> | Promise<T>) {
      if (x && typeof (x as Promise<T>).then === "function") throw new Error("kanca sahnesi: use(söz) desteklenmez");
      return dagitici.useContext(x as Context<T>);
    },
  };

  function birCizim() {
    const onceki = internals.H;
    internals.H = dagitici;
    sira = 0;
    try {
      agac = Bilesen(props);
    } finally {
      internals.H = onceki;
    }
    cizim++;
  }

  function etkileriCalistir() {
    for (const e of etkiler) {
      if (!e.bekliyor) continue;
      if (typeof e.temizle === "function") e.temizle();
      e.temizle = undefined;
    }
    for (const e of etkiler) {
      if (!e.bekliyor) continue;
      e.bekliyor = false;
      e.temizle = e.fn();
    }
  }

  function dongu() {
    islemde = true;
    try {
      for (let tur = 0; ; tur++) {
        if (tur > 50) throw new Error("kanca sahnesi: bileşen durmadan yeniden çiziliyor");
        kirli = false;
        birCizim();
        etkileriCalistir();
        if (!kirli) break;
      }
    } finally {
      islemde = false;
    }
  }

  dongu();

  const portallar: { containerInfo: unknown; children: ReactNode }[] = [];
  const bul: Sahne<P>["bul"] = (yuklem) => {
    const out: ReactElement<Record<string, unknown>>[] = [];
    portallar.length = 0;
    const gez = (n: unknown) => {
      if (n == null || typeof n === "boolean" || typeof n === "string" || typeof n === "number") return;
      if (Array.isArray(n)) return n.forEach(gez);
      if ((n as { $$typeof?: symbol }).$$typeof === PORTAL) {
        portallar.push(n as { containerInfo: unknown; children: ReactNode });
        return gez((n as { children: unknown }).children);
      }
      if (!isValidElement(n)) return;
      const el = n as ReactElement<Record<string, unknown>>;
      if (yuklem(el)) out.push(el);
      for (const [k, v] of Object.entries(el.props ?? {})) {
        if (k === "children") Children.forEach(v as ReactNode, gez);
        else if (isValidElement(v) || Array.isArray(v) || (v as { $$typeof?: symbol } | null)?.$$typeof === PORTAL) gez(v);
      }
    };
    gez(agac);
    return out;
  };

  return {
    get agac() {
      return agac;
    },
    get cizim() {
      return cizim;
    },
    ciz(yeni) {
      props = { ...props, ...yeni };
      yenile();
    },
    bul,
    portallar() {
      bul(() => false);
      return [...portallar];
    },
    tek(yuklem, ne = "öğe") {
      const l = bul(yuklem);
      if (l.length !== 1) throw new Error(`kanca sahnesi: ${ne} ${l.length} kez bulundu`);
      return l[0];
    },
    async bekle() {
      for (let i = 0; i < 100 && sozler.size; i++) await Promise.all([...sozler]);
      // Söz zincirinin sonundaki mikro görevler (await sonrası satırlar) de bitsin
      await new Promise((r) => setImmediate(r));
      if (sozler.size) await this.bekle();
    },
    kaldir() {
      for (const e of etkiler) if (typeof e.temizle === "function") e.temizle();
      kaldirildi = true;
    },
    gizle() {
      for (const e of etkiler) {
        if (typeof e.temizle === "function") e.temizle();
        e.temizle = undefined;
        e.bekliyor = true;
      }
    },
    geriDon() {
      this.gizle();
      yenile();
    },
  };
}

/** Öğenin içindeki düz metin (alt bileşenlerin çocukları dahil; çizilmeyen alt bileşenin kendi metni yok) */
export function yazi(n: ReactNode): string {
  if (n == null || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(yazi).join("");
  if ((n as { $$typeof?: symbol }).$$typeof === PORTAL) return yazi((n as unknown as { children: ReactNode }).children);
  if (isValidElement(n)) {
    // Kodlu uyarı satırı (kapali-metni.tsx) metnini prop'ta taşır
    if (turAdi(n) === "KodluSatir") return String((n.props as { metin?: unknown }).metin ?? "");
    return yazi((n.props as { children?: ReactNode }).children);
  }
  return "";
}

/** Öğenin türünün adı (alt bileşen: işlev adı, DOM öğesi: etiket) */
export function turAdi(el: ReactElement): string {
  const t = el.type as unknown;
  if (typeof t === "string") return t;
  if (typeof t === "function") return (t as { displayName?: string; name: string }).displayName ?? (t as { name: string }).name;
  const o = t as { displayName?: string; render?: { name?: string }; type?: { name?: string } } | null;
  return o?.displayName ?? o?.render?.name ?? o?.type?.name ?? "";
}

export interface SahteOrtam {
  window: EventTarget & Record<string, unknown>;
  document: EventTarget & Record<string, unknown>;
  /** addEventListener çağrıları (hedef, olay, seçenek) */
  dinleyiciler: { hedef: "window" | "document"; tur: string; secenek: unknown }[];
  /** Kaldırılmamış dinleyici sayısı */
  acik(): number;
  /** Ortamı eski hâline getirir */
  kaldir(): void;
}

/**
 * Etkilerin dokunduğu tarayıcı nesnelerinin sahtesi: `window` ve `document` Node'un EventTarget'ı (dinleyici ekleme,
 * kaldırma ve olay gönderme gerçek), üstüne verilen alanlar. `matchMedia` verilmezse hiçbir sorgu tutmaz. `navigator`
 * verilirse Node'un kendi navigator'ının yerine o konur (kaldırınca geri gelir).
 */
export function sahteOrtam(
  alanlar: { window?: Record<string, unknown>; document?: Record<string, unknown>; navigator?: Record<string, unknown> } = {},
): SahteOrtam {
  const g = globalThis as Record<string, unknown>;
  const eski = { window: g.window, document: g.document };
  const eskiNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const dinleyiciler: SahteOrtam["dinleyiciler"] = [];
  const acik = new Set<string>();
  const kur = (hedef: "window" | "document", ek: Record<string, unknown>) => {
    const t = new EventTarget() as EventTarget & Record<string, unknown>;
    const ekle = t.addEventListener.bind(t);
    const cikar = t.removeEventListener.bind(t);
    const anahtar = (tur: string, fn: unknown, s: unknown) => {
      const capture = typeof s === "boolean" ? s : Boolean((s as { capture?: boolean } | undefined)?.capture);
      return `${hedef}:${tur}:${capture}:${dinleyiciKimligi(fn)}`;
    };
    t.addEventListener = (tur: string, fn: EventListenerOrEventListenerObject | null, s?: boolean | AddEventListenerOptions) => {
      dinleyiciler.push({ hedef, tur, secenek: s });
      acik.add(anahtar(tur, fn, s));
      ekle(tur, fn, s);
    };
    t.removeEventListener = (tur: string, fn: EventListenerOrEventListenerObject | null, s?: boolean | EventListenerOptions) => {
      acik.delete(anahtar(tur, fn, s));
      cikar(tur, fn, s);
    };
    Object.assign(t, ek);
    return t;
  };
  const window = kur("window", {
    matchMedia: (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    innerWidth: 1280,
    innerHeight: 800,
    ...alanlar.window,
  });
  const document = kur("document", { visibilityState: "visible", body: { nodeType: 1, tagName: "BODY" }, ...alanlar.document });
  window.document = document;
  g.window = window;
  g.document = document;
  if (alanlar.navigator) {
    Object.defineProperty(globalThis, "navigator", { value: alanlar.navigator, configurable: true, writable: true });
    window.navigator = alanlar.navigator;
  }
  return {
    window,
    document,
    dinleyiciler,
    acik: () => acik.size,
    kaldir() {
      g.window = eski.window;
      g.document = eski.document;
      if (alanlar.navigator && eskiNavigator) Object.defineProperty(globalThis, "navigator", eskiNavigator);
    },
  };
}

const kimlikler = new WeakMap<object, number>();
let sonKimlik = 0;
function dinleyiciKimligi(fn: unknown): number {
  if (!fn || (typeof fn !== "object" && typeof fn !== "function")) return 0;
  if (!kimlikler.has(fn)) kimlikler.set(fn, ++sonKimlik);
  return kimlikler.get(fn)!;
}
