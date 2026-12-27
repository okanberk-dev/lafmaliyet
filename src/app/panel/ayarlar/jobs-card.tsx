import { Timer } from "lucide-react";
import Link from "next/link";

import { Badge, type Tone } from "@/components/ui/badge";
import { CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { bilinenCalismaIletisi } from "@/lib/calisma-iletisi";
import type { Dil } from "@/lib/dil";
import { anBicimi, anSaati } from "@/lib/dil/an";
import { JOB_KEYS, JOBS, jobsSummary, stepTexts, trClock, todaysKontrolRun, type JobHealth, type JobRunLite, type JobState } from "@/lib/job-health";
import { isSagligiMetin } from "@/lib/job-health-metin";
import { addDays } from "@/lib/reminders";
import { loadJobsOverview } from "@/server/jobs/alerts";

import { islerMetin } from "./isler-metin";
import { SectionCard } from "./section-card";
import { TurkceKayit } from "./turkce-kayit";

const STATE_TONE: Record<JobState, Tone> = {
  ok: "green",
  skipped: "gray",
  running: "amber",
  waiting: "gray",
  late: "red",
  failed: "red",
  stuck: "red",
  partial: "amber",
};

/** "bugün 07:31 (12 sn)" / "dün 08:04" / "20 Eki 08:12" */
function runWhen(run: JobRunLite, state: JobState, now: Date, dil: Dil): string {
  const m = islerMetin(dil);
  const started = new Date(run.startedAt);
  const today = trClock(now).day;
  const day = trClock(started).day;
  const dayText = day === today ? m.bugun : day === addDays(today, -1) ? m.dun : anBicimi(dil).gunAyKisa(started);
  const time = anSaati(started);
  let took = "";
  if (run.finishedAt) {
    const sec = Math.max(0, Math.round((Date.parse(run.finishedAt) - started.getTime()) / 1000));
    took = sec < 60 ? m.saniye(sec) : m.dakika(Math.floor(sec / 60), sec % 60);
  } else if (state === "running") {
    took = m.suruyor;
  }
  return `${dayText} ${time}${took}`;
}

/** Satırda gösterilen ileti: hatanın ve atlananın nedeni, tamam biten işin adım notu; gösterilmeyecekse null */
const gorunenIleti = (h: JobHealth): string | null => (["failed", "stuck", "partial", "skipped", "ok"].includes(h.state) && (h.run ?? h.last)?.message) || null;

/** Personel e-postalarının gösterilen çalışması: bugün bir şey gönderen ya da gidemeyen (zilin uyarısıyla aynı), yoksa son çalışma ("Gönderilecek yok") */
const kontrolCalismasi = (runs: JobRunLite[], now: Date): JobRunLite | null => todaysKontrolRun(runs, now) ?? runs.find((r) => r.job === "kontrol") ?? null;
const kontrolIletisi = (run: JobRunLite | null): string | null => (run && (run.status === "error" || run.status === "partial") ? run.message : null);

/** İşin kayda Türkçe yazdığı ileti: bilineni zildeki ve e-postadaki sözle okuyanın dilinde, tanınmayanı yazıldığı gibi */
function IsIletisi({ ileti, dil }: { ileti: string; dil: Dil }) {
  return bilinenCalismaIletisi(ileti, dil) ?? <TurkceKayit dil={dil}>{ileti}</TurkceKayit>;
}

function JobRow({ health: h, job, now, dil }: { health: JobHealth; job: (typeof JOB_KEYS)[number]; now: Date; dil: Dil }) {
  const m = islerMetin(dil);
  const meta = JOBS[job];
  // Saat satırı: değerlendirilen günün çalışması, yoksa (çalışmadı) en son çalışma; adımlar yalnız o günün çalışmasından
  // ("Çalışmadı"nın altında dünkü adımlar görünmesin)
  const run = h.run ?? h.last;
  const steps = stepTexts(h.run?.steps ?? null, dil);
  const ileti = gorunenIleti(h);
  return (
    <li className="px-4 py-3 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <Link href={meta.href} className="font-medium text-ink underline decoration-transparent underline-offset-2 hover:decoration-ink">
          {isSagligiMetin(dil).is[job]}
        </Link>
        <Badge tone={STATE_TONE[h.state]} dot>
          {m.rozet[h.state]}
        </Badge>
      </p>
      <p className="mt-0.5 text-[13px] text-ink-mute">
        {m.herSabah(meta.window, run ? m.sonCalisma(runWhen(run, h.state, now, dil)) : m.henuzCalismadi)}
      </p>
      {steps.length ? <p className="mt-0.5 text-[13px] text-pretty text-ink-mute">{steps.join(" · ")}</p> : null}
      {/* Atlanan işin nedeni ve tamam biten işte adımların notu (ör. stok defteri: hangi şubede ne yapıldı, mühür neden bekliyor) düz satır */}
      {!ileti ? null : h.state === "skipped" || h.state === "ok" ? (
        <p className="mt-0.5 text-[13px] text-pretty text-ink-mute">
          <IsIletisi ileti={ileti} dil={dil} />
        </p>
      ) : (
        <Notice tone="bad" size="sm" title={<IsIletisi ileti={ileti} dil={dil} />} className="mt-1" />
      )}
    </li>
  );
}

const KONTROL_TONE: Record<JobRunLite["status"], Tone> = { ok: "green", skipped: "gray", running: "amber", partial: "amber", error: "red" };

/**
 * Personelin kontrol listesi ve karaoke e-postaları (job_runs `kontrol`): son çalışma, adımları, gidemediyse nedeni. Bu iş
 * "çalışmadı" uyarısı vermez (asıl tetik açık sekme, GitHub yedek); yalnız gidemeyen e-posta uyarır
 */
function KontrolRow({ runs, now, dil }: { runs: JobRunLite[]; now: Date; dil: Dil }) {
  const m = islerMetin(dil);
  const run = kontrolCalismasi(runs, now);
  const ileti = kontrolIletisi(run);
  const steps = stepTexts(run?.steps ?? null, dil);
  return (
    <li className="px-4 py-3 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-ink">{m.personelEpostalari}</span>
        {run ? (
          <Badge tone={KONTROL_TONE[run.status]} dot>
            {m.epostaRozeti[run.status]}
          </Badge>
        ) : null}
      </p>
      <p className="mt-0.5 text-[13px] text-pretty text-ink-mute">
        {m.kontrolVeKaraoke("10:00, 14:00, 18:00, 22:00", run ? m.sonCalisma(runWhen(run, run.status === "running" ? "running" : "ok", now, dil)) : m.kayitYok)}
      </p>
      {steps.length ? <p className="mt-0.5 text-[13px] text-pretty text-ink-mute">{steps.join(" · ")}</p> : null}
      {ileti ? <Notice tone="bad" size="sm" title={<IsIletisi ileti={ileti} dil={dil} />} className="mt-1" /> : null}
    </li>
  );
}

/**
 * Ayarlar › Günlük işler: iki zamanlanmış işin (Paraşüt eşitlemesi, sabah işi) son çalışması, adımları ve hatası.
 * Çalışmayan ya da hata veren iş zil, Genel bakış ve e-postayla da bildirilir (src/lib/job-health.ts); uyarılar
 * buraya getirir. Durum job_runs'tan okunur, sayfa hiçbir şey yazmaz.
 */
export async function JobsCard({ dil = "tr" }: { dil?: Dil }) {
  const m = islerMetin(dil);
  const o = await loadJobsOverview(new Date(), dil).catch((e) => {
    console.error("Günlük işler okunamadı", e);
    return null;
  });
  const now = new Date();
  // İngilizcede tanınmayan ileti Türkçe durur: kart bunu bir satırla söyler
  const turkceKalan = o ? [...JOB_KEYS.map((job) => gorunenIleti(o.health[job])), kontrolIletisi(kontrolCalismasi(o.runs, now))].some((x) => x && bilinenCalismaIletisi(x, dil) === null) : false;
  return (
    <SectionCard
      id="isler"
      icon={<Timer />}
      title={m.baslik}
      summary={jobsSummary(o, now, dil)}
      description={m.aciklama}
    >
      <CardContent className="space-y-3">
        {o?.production && !o.cronSecret ? (
          <Notice
            tone="bad"
            size="sm"
            risk="veri"
            title={m.anahtarYok}
            tech={m.anahtarYokTeknik}
          />
        ) : null}
        {o && !o.production ? (
          <Notice tone="neutral" size="sm" title={m.yalnizCanli} tech={m.yalnizCanliTeknik} />
        ) : null}
        {o ? (
          <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
            {JOB_KEYS.map((job) => (
              <JobRow key={job} job={job} health={o.health[job]} now={now} dil={dil} />
            ))}
            <KontrolRow runs={o.runs} now={now} dil={dil} />
          </ul>
        ) : (
          <Notice tone="bad" size="sm" title={m.okunamadi} />
        )}
        {turkceKalan ? <p className="text-[13px] text-pretty text-ink-mute">{m.iletiTurkce}</p> : null}
        <p className="text-[13px] leading-5 text-pretty text-ink-mute">
          {m.elle.bas}{" "}
          <Link href="/panel/parasut" className="font-medium text-ink underline underline-offset-2">
            {m.elle.parasut}
          </Link>{" "}
          {m.elle.orta}{" "}
          <Link href="/panel/hatirlaticilar" className="font-medium text-ink underline underline-offset-2">
            {m.elle.odemeler}
          </Link>{" "}
          {m.elle.son}
        </p>
      </CardContent>
    </SectionCard>
  );
}
