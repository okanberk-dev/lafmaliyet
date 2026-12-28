# Database move: the day, step by step

For the main session. Tool-neutral: "set", "start", "build" mean the matching action in Coolify or Vercel. Names in <> are placeholders;
nothing in this file is a real address, id or secret. The quoted lines were seen in the rehearsal (`[gizli]` = the job's
filter), except `mühürlenemedi` and `FAILED`, which are known from the code only. Updated after the two reviews: steps 7, 8, 11, 12, 12b,
13, 15, the gate and §6 changed.

## 0. What the owner has to do (one place)

Tell the owner in Turkish, nothing else is needed from him:

1. **Neon'u bir kez açması** (planı yükseltmek; ücretlidir, yalnız kendisi yapabilir). Ancak 7. adıma gelindiğinde istenir, daha önce
   değil. Kapatma: en erken bir ay sonra, yine yalnız onun kararıyla.
2. **Bir alan adı kaydı** (<kapı adı> sunucuya bakar), eğer alan adının ayarlarına ana oturum erişemiyorsa.
3. **Sakin bir an seçmesi:** kopya ve ardından gelen yayın bitene kadar (Vercel'deki olağan yayın süresi artı birkaç dakika) panelde
   kayıt yapılamaz (okunur). Kasalar satışa devam eder. 07.15 ile 08.30 arası ve
   kapanış saatleri olmaz.
4. **Panelin açık sekmelerini iki kez yenilemesi** (söylenince; herkes, bütün cihazlarda): eski sekme eski sürümle konuşmayı sürdürür.
5. **Sonunda bir kez giriş yapıp bakması:** parola ve telefondaki doğrulama kodu değişmez; bir hatırlatıcı ekleyip siler.

Coolify, Vercel, parola, adres: hiçbirine dokunmaz ve hiçbirini göndermez.

## 1. Which value goes where

| Value | Comes from | Goes to |
| --- | --- | --- |
| `acik1.…` (job's public key) | job `anahtar`, line `GOREV_ACIK_ANAHTAR=` | Vercel `TASIMA_ALICI`, Production only |
| `SCRAM-SHA-256$…` (verifier, 133 characters) | job `anahtar`, line `YENI_VERITABANI_DOGRULAYICI=` | Coolify, the **database's** environment variable `POSTGRES_PASSWORD`, `is_literal: true` |
| `--locale-provider=builtin --locale=C.UTF-8` | fixed text | Coolify, the database's environment variable `POSTGRES_INITDB_ARGS`, `is_literal: true` |
| `acik1.…` (panel's public key) | build log, `TAŞIMA panelin açık anahtarı:` | job `PANEL_ACIK_ANAHTAR` |
| `v1.…` (old address, sealed) | build log, `TAŞIMA mühürlü eski adres:` | job `ESKI_ADRES_MUHURLU` |
| container name of the new database (Coolify: its uuid) | Coolify | job `YENI_SUNUCU`; in `compose.kapi.yml` `__VERITABANI_SUNUCUSU__` |
| network of the new project | Coolify | both compose files `__VERITABANI_AGI__` |
| <gate name>:443 | DNS | job `KAPI`; in `compose.kapi.yml` `__ALAN_ADI__` (without port) |
| `v1.…` (new address, sealed) | job `kur`, line `PANEL_DATABASE_URL_SIFRELI=` | Vercel `PANEL_DATABASE_URL_SIFRELI`, Production only, **not before step 10** |

None of these is a plain secret; all may pass through the chat. The two sealed boxes look different after every run, that is normal.
Copy each value as one line without spaces; a cut value is refused with a clear message.

Every start of the job needs a **new** `KOSU`. A start with an old one does nothing (`Bu KOSU daha önce çalıştı`).

## 2. Before the owner opens Neon (Neon still closed, nothing visible changes)

**1. Merge the panel code.** Note commit and SHA-256 of `scripts/tasima/gorev.mjs` at that commit (computed from the raw file on GitHub,
compared with the worktree). The production build that the merge starts fails because Neon is closed: expected, the live version stays.

**2. New Coolify project with its own network.** Coolify connects its proxy to a new destination network by itself (read in the source of
4.7.1, not tried live); if the gate later answers with Traefik's 404 or a wrong certificate, check exactly this.

**2b. Measure the distance first (this decides whether the move is a good idea as it is).** Every page asks the database many times
one after another. Measured: each millisecond of round trip between the panel's functions (Vercel `fra1`) and the server adds about
**53 ms** to a normal page and **137 ms** to the overview (20 ms of distance: median page 129 -> 1195 ms, overview 356 -> 3092 ms;
5 ms: 338 and 968 ms). The gate itself adds little (median page 98 -> 114 ms on the same machine).
- The distance on the real servers is **unknown**. Find out where the server stands, or let a throwaway container on it measure the TCP
  connect time to an AWS address in Frankfurt (`curl -o /dev/null -s -w '%{time_namelookup} %{time_connect}\n' https://ec2.eu-central-1.amazonaws.com/`
  twenty times; the difference of the two numbers is one round trip). This command was NOT tried here (no network calls allowed).
- My proposal: up to about 5 ms go on; 5 to 15 ms tell the owner that pages get slower (a bigger pool helps a little: `DB_POOL_MAX=15`
  brought the 20 ms case from 1183 to 783 ms); above that do not switch before the panel's queries are bundled or the panel moves too.

**3. Job service** from `compose.gorev.yml` (four placeholders filled), start with `KIP=anahtar`, `KOSU=01`.
- Must say: `/tmp/gorev.mjs: OK`, the two values, last line `tamam: anahtar hazır`.
- `FAILED` in the sha256 line: wrong commit or hash, nothing was run.
- The volume `/durum` now holds the job's keys. Never delete the service or its volume before `kapat`.

**4. New database** (`postgres:18-alpine`, user and database `panel`, not public, memory limit 2 GB). Create it **without starting**
(`instant_deploy` off), set the two literal variables of §1, then start.
- The normal password field is not usable: over the API it refuses the verifier (longer than 128 characters, `$` not allowed), typed in
  the interface it is changed silently. The database is "healthy" even then.
- Coolify's own field for initdb arguments does not reach the container. Only the variable does.
- "healthy" is therefore no proof. The proof is step 6.

**5. Vercel:** set `TASIMA_ALICI` (Production), start a production build. It **fails**, that is right.
- Its log must contain `TAŞIMA panelin açık anahtarı: acik1.…` and `TAŞIMA mühürlü eski adres: v1.…` before the error.
- Only one of them or `mühürlenemedi`: read the reason in the same line (usually `DATABASE_URL_UNPOOLED` missing in Production).

**6. Job `kur`** with `YENI_SUNUCU`, `KAPI`, `PANEL_ACIK_ANAHTAR`, `ESKI_ADRES_MUHURLU`; `KOSU=02`.
- Must say: `YENİDEN BAŞLATMA GEREKLİ …`, `PANEL_DATABASE_URL_SIFRELI=v1.…`, `tamam: yeni sunucu hazır`.
- Restart the database once in Coolify, then `KIP=kur KOSU=03`: must say `Yeniden başlatma gerekmiyor: bütün ayarlar geçerli`.
- `YAPILMADI: Yeni veritabanına girilemedi …`: the database was started without the literal verifier. Open a **new** database (step 4),
  the variables are read only on an empty disk. Keep the first one until everything is over.
- Keep the box aside. **Do not put it into Vercel yet:** with the address set and no finished `son` every production build refuses, and
  step 8 could not go live.

**Gate:** DNS record first, then the service from `compose.kapi.yml`. Healthy after about 10 seconds; the certificate comes with the first
connection.
- From outside: `openssl s_client -connect <gate name>:443 -servername <gate name> -alpn postgresql` or a small postgres.js test shows a
  Let's Encrypt certificate for exactly that name. Another user than `panel`, or another database, gets no answer at all.
- The neighbours' sites on the server still answer.
- **Does Traefik see real client addresses?** The gate lets at most 100 connections of one address through (label `panel-veri-sinir`). Look at
  the access log or `X-Forwarded-For` of any neighbour site: different visitors must show different addresses, over IPv4 and IPv6. If all
  show the same private address, remove the two `panel-veri-sinir` lines (the limit would count the whole world as one and could shut
  the panel out).
- A refused connection writes a line into the gate's log: make sure Docker's log rotation is on for the server (Coolify's default
  is not checked here).
- Self-signed "TRAEFIK DEFAULT CERT": DNS not yet visible or HTTP challenge refused; wait, look into the proxy's log, do not continue.

## 3. The owner opens Neon

**7.** As soon as Neon accepts connections the version that is live now works again; the tills deliver by themselves (day closes that
failed once or twice after 2 to 10 minutes, after a long outage later; stock messages within an hour).
- Job `KIP=bak KOSU=04`: last line `ENGEL GÖRÜLMEDİ (<n> tablo). Bu bir kanıt değildir …`. Read its `not:` lines: version, size, foreign schemas,
  **other databases on the same server** (they are not copied). Neon's other *branches* it cannot see: look into Neon's own page once.
- `TAŞINAMAZ …`: stop, read the list, no harm done.
  - `Bu, panelin dolu veritabanı değil …`: `DATABASE_URL_UNPOOLED` in Vercel points somewhere else or the database is empty. Do not go on.
  - `İki sunucuda farklı: … metin sıralaması …`: Neon's database was created with another locale. Rows and counters are not affected, the order
    of lists and letter search may be. Tell the owner; if accepted, set `YEREL_FARKI=kabul` on the job for `bak`, `prova` and `son`.
- `Eski veritabanı kapalı`: Neon is not open yet.

**8. Production build of the new code on the old database** (with `TASIMA_ALICI`, still without `PANEL_DATABASE_URL_SIFRELI`).
- Log: `Veritabanı: eski` **and** `✓ Taşıma günü: panel de havuzsuz adresle bağlanıyor, dondurma onu da durdurur`.
- After it is live: `/api/health` says `"yer":"eski"`.
- **`son` must not be started before this deployment is live.** Without it the panel talks through Neon's pooler; PgBouncer from 1.26 on
  undoes the freeze for its clients (measured: 1.26.2 yes, 1.25.2 and older no; which one Neon runs is unknown). The rehearsal wrote for
  the whole length of a freeze that way.
- **Vercel's Skew Protection: switch it off before this build** (switch it on again after step 15). If it stays on, open tabs keep talking to
  the deployment before this one, through the pooler, and their records could land in the frozen old database only; then wait its maximum
  age between this step and `son`. In both cases everybody reloads the panel's tabs now.
- Previews use the pooled address too: open none until step 15.

**9. Job `KIP=prova KOSU=05`** while the panel is being used normally.
- Last line `EKSİKSİZ: <n> tablo, <m> satır, <k> sayaç birebir aynı`. Note the seconds in front of the lines.
- `EKSİK: …`: do not go on, send the list to the programmer. Nothing was changed on either side for the panel.

**10.** Set `PANEL_DATABASE_URL_SIFRELI` in Vercel, **Production only, without deploying**. From here to step 12 no other deployment: no
merge into main, no "redeploy". (A build started by accident refuses: `bitmiş bir taşıma yok`, the live version stays.)

## 4. The quiet moment

**11. Job `KIP=son KOSU=06`.** Not between 07:15 and 08:30 and not at closing time (Turkish time).
- Must say: `Eski veritabanı donduruldu …`, `Eski veritabanına dondurmadan beri hiçbir şey yazılmadı`, `Bitiş işareti kondu …`, last line
  `EKSİKSİZ: …`. From "donduruldu" on nobody can save; pages stay readable; the tills keep everything.
- `EKSİK: … yazma sayacı ilerledi`: somebody still wrote (step 8 not live, or something else is connected). The job has thawed the old
  database by itself. Find the writer, new `KOSU`, again.
- If Postgres did some housekeeping of its own on the old database during the copy, the job waits 11 s more before the mark: only then a
  write that got past the freeze is certain to be visible in the counters. Normal, no message.
- Never run `son` without an `EKSİKSİZ` of `prova` from the same day. The job does not enforce this (a failed `son` thaws by itself, nothing is lost).
- `Eski veritabanı açılmadı: …`: another run froze or finished in the meantime; this run left everything alone. `KIP=durum`.
- `YARIM KALDI` or no last line (server restarted): `KIP=durum`; if it says `DONUK` without a finished `son`: `KIP=geri`.

**12. At once: production build.**
- Log: `Veritabanı: yeni`, `✓ Panel bu yayınla yeni veritabanına geçiyor`.
- `Yeni veritabanında bitmiş bir taşıma yok`: step 11 did not finish; the old version stays live, still frozen: repeat `son` or `geri`.
- `… kopya boş: içinde kullanıcı yok`: a wrong database was copied. Stop; the live version is untouched.
- `Eski veritabanı salt okunur değil …`: somebody thawed the old database after `son`; records may be missing in the copy. `KIP=geri`, then
  `son` again. Never bypass this one.
- `Eski veritabanının hâlâ salt okunur olduğu görülemedi …`: Neon did not answer. Build again. Only if Neon has closed for good (quota) right
  after `son`: `TASIMA_ESKI_KAPALI=evet` in Vercel (Production), build, delete it afterwards.
- The build fails **after** the line "geçiyor" (rest of the build): nothing is lost. Start it again, or go back (§6, row 3).
- Live: `/api/health` says `"ok":true,"yer":"yeni"`; `ms` there is one round trip to the new database. The pause ends here.
- Length of the pause = about 5 s of `son` after the freeze (up to 11 s more, see step 11; 28 MB; the writer of the job measured about 35 s for 455 MB) **plus the whole
  Vercel build**. In the rehearsal 292 s, of which 284 s were a full `npm run build` on a busy machine. Look up how long the last production
  builds took. Start the build in the same minute in which `son` says EKSİKSİZ.
- This build writes nothing except the mark (changed after the rehearsal found that it blocked the way back). The next build writes again.

**12b. Job `KIP=durum`** (new `KOSU`), as soon as the new version is live, and everybody reloads the tabs.
- It reads every row of the old database again and compares it with what `son` saw (as long as the first part of `son` took). Neon must be open.
- Must say `eski veritabanı DONUK (okunur, yazılamaz), `son`dan beri hiçbir şey yazılmamış`.
- `DİKKAT: ama `son`dan sonra ona YAZILMIŞ …`: something bypassed the freeze. The lines above it name the tables. These records exist only in
  the old database: read them there (it stays readable) and enter them by hand; find the writer (old tab, preview, old deployment).

## 5. Afterwards

**13. Checks:** open the screens Siparişler, Karaoke and Site menüsü once (news of the site that came during the pause is not repeated, the
screens fetch the current state themselves); sign in with the same password and code; add and delete a reminder; Ayarlar › Yedek download; Ayarlar › AsilPOS shows new
contact for every branch; waiting day closes arrive (up to about 10 minutes), stock messages up to one hour.

**14.** In Coolify: daily backup of the new database, run it once by hand, look at its size. Copy outside the server: still missing, decide.

**15. Next morning:** daily job and automatic backup green (Ayarlar › Günlük işler). `KIP=durum` once more: still nothing written to the old
database. Then job `KIP=kapat` with a new `KOSU`; last line
`KAPANDI: …`. Only then remove the job service. Delete `TASIMA_ALICI`. `POSTGRES_PASSWORD` in Coolify may stay: it is a verifier, and the
role it belonged to cannot log in any more.
- Neon stays frozen and untouched. `DATABASE_URL…` stay in Vercel.

## 6. Ways back

| Moment | Do | Seen in the rehearsal |
| --- | --- | --- |
| before `son` | nothing. If a deployment is needed: delete `PANEL_DATABASE_URL_SIFRELI` first | build refuses, live version untouched |
| `son` finished, no build yet | `KIP=geri`, new `KOSU` | `GERİ ALINDI: …`, waiting records arrive |
| just switched, nothing written yet | **first** Vercel rollback to the deployment of **step 8** (not an older one), wait half a minute, **then** `KIP=geri`; then delete `PANEL_DATABASE_URL_SIFRELI`. If `geri` is killed in the middle, `durum` says `panelin oraya yazması KAPALI`: repeat `geri` | first try right after the rollback: `YAPILMADI: … bağlantısı açık`; the next one: `GERİ ALINDI` |
| something was written to the new database | do not go back. `geri` refuses: `… orada bir şeyler değişti …`, both databases stay as they are | refused |

A till or a phone that delivers one record ends the third row; realistically it is open for seconds to a few minutes.

## 7. What may happen by itself and does no harm (all tried)

- The server restarts, all containers start with their old values (`KIP=son` and the old `KOSU`): the job says `Bu KOSU daha önce çalıştı`,
  the panel answers again after about 8 s although the database got another internal address, checksums of all 132 tables identical.
- `son`, `prova`, `kur` with a new `KOSU` after the switch: `YAPILMADI: Panel yeni veritabanını kullanıyor …`.
- Two jobs at once: one works, the other ends with `iki görev aynı anda çalışmaz`; the same `KOSU` twice: one works, the other does nothing.
- The job's volume is lost: `Görevin anahtarı yok: önce KIP=anahtar çalışmalı`, nothing happens.
- `PANEL_DATABASE_URL_SIFRELI` is deleted by mistake after the switch: the next build stops (`Veritabanı salt okunur …`), the live version
  stays on the new database. Do not thaw the old database for that; put the variable back.

## 8. Looks alarming, is normal

- During an outage the till shows "Asil yönetim panelinde ASILPOS_SYNC_SECRET tanımlı değil" for a plain 503. Nothing is wrong with the
  secret, the record waits and goes out later.
- A till may show its waiting records as "bekliyor" for up to an hour after the switch.
- The job installs Node 26 from Alpine, not 24; the job ran on it in every rehearsal step.
- After the switch Ayarlar shows the usage as "… / 10 GB" instead of "/ 512 MB".
