#!/bin/bash
# Bir PR'ı kurallarıyla ana dala gönderir (KALANLAR.md › "Bir iş nasıl yapılır"): yalnız verilen SHA, yalnız main'e, yalnız ana
# dalın önünde ve bütün denetimler yeşilken; panel İstanbul saatiyle 22:00–03:00 arası birleştirilmez. Sonra yayını bekler.
# Yalnız GitHub'ın REST uçlarını kullanır: bulut oturumunda `gh pr` komutları (GraphQL) çalışmaz.
#
# Kullanım: bash scripts/pr-birlestir.sh <depo> <PR> <SHA> <sürüm | -> "<Türkçe başlık>"
#           YALNIZ_BAK=1 bash scripts/pr-birlestir.sh <depo> <PR> <SHA>     (birleştirmez, denetimleri yazar)
# <depo>: sahip/ad (panelin ve kasanın adı KALANLAR.md'de). Sürümü artırmayan PR'da sürüm yerine "-" yazılır.
# Uzun bekler: arka planda çalıştırın.
set -u
R=${1:-}
case "$R" in
  okanberk-dev/lafmaliyet)
    TUR=panel; YONTEM=merge
    ZORUNLU='Tip · Lint · Test · Derleme|Veritabanı testleri (1/4)|Veritabanı testleri (2/4)|Veritabanı testleri (3/4)|Veritabanı testleri (4/4)|iz denetimi' ;;
  */*)
    # Kasa: başka depoda bu adlar bulunmaz, o yüzden orada hiçbir şey birleşmez
    TUR=kasa; YONTEM=squash
    ZORUNLU='denetim|e2e (mağaza)|e2e (bilgisayar ve akışlar)|e2e (Uzaktan, Kenya ve dil)|e2e (telefon)|e2e (tablet)|iz denetimi' ;;
  *) sed -n 6,9p "$0"; exit 1 ;;
esac
N=${2:?PR}; SHA=${3:?SHA}; V=${4:-}; B=${5:-}
[ -n "${YALNIZ_BAK:-}" ] || { [ -n "$V" ] && [ -n "$B" ]; } || { echo "sürüm (ya da -) ve başlık gerekli"; exit 1; }
[ "$V" = - ] && BASLIK="$B (#$N)" || BASLIK="$B ($V) (#$N)"

pencere() {
  [ "$TUR" = panel ] || return 0
  # Türkiye bütün yıl UTC+3: saat dilimi verisi olmayan makinede de doğru
  local s=$(((10#$(date -u +%H) + 3) % 24))
  [ "$s" -ge 3 ] && [ "$s" -lt 22 ] && return 0
  echo "panel 22:00–03:00 arası birleştirilmez (saat $s)"; exit 2
}
denetimler() { # <SHA>
  gh api "repos/$R/commits/$1/check-runs?per_page=100" --paginate -q '.check_runs[] | [(if .status != "completed" then "bekliyor" elif .conclusion == "success" then "gecti" elif (.conclusion | IN("skipped", "neutral")) then "atlandi" else "dustu" end), .name] | @tsv' &&
    gh api "repos/$R/commits/$1/status" -q '.statuses[] | [(if .state == "success" then "gecti" elif .state == "pending" then "bekliyor" else "dustu" end), .context] | @tsv'
}
say() { echo "$c" | grep -c "^$1	"; }
eksikler() { echo "$ZORUNLU" | tr '|' '\n' | while read -r ad; do echo "$c" | grep -qxF "gecti	$ad" || echo "$ad"; done; }

[ -n "${YALNIZ_BAK:-}" ] || pencere
for i in $(seq 1 120); do
  pr=$(gh api "repos/$R/pulls/$N" -q '[.head.sha, .state, (.draft | tostring), .base.ref] | @tsv') || { echo "PR okunamadı"; exit 3; }
  read -r bas durum taslak hedef <<<"$pr"
  [ "$bas" = "$SHA" ] || { echo "dalın başı farklı: $bas"; exit 3; }
  geride=$(gh api "repos/$R/compare/$hedef...$SHA" -q .behind_by) || { echo "ana dalla karşılaştırılamadı"; exit 3; }
  c=$(denetimler "$SHA") || c=
  if [ -n "${YALNIZ_BAK:-}" ]; then
    echo "$c" | sort
    echo "PR $durum, taslak: $taslak, hedef: $hedef, ana daldan geride: $geride; geçti $(say gecti), bekliyor $(say bekliyor), düştü $(say dustu)"
    echo "zorunlulardan yeşil olmayan: $(eksikler | paste -sd, -)"; exit 0
  fi
  [ "$durum" = open ] || { echo "PR açık değil: $durum"; exit 3; }
  [ "$taslak" = false ] || { echo "PR taslak; REST ile taslaktan çıkarılamaz: GitHub'da 'Ready for review' denir ya da taslak olmayan PR açılır"; exit 3; }
  [ "$hedef" = main ] || { echo "hedef dal main değil: $hedef"; exit 3; }
  [ "$geride" = 0 ] || { echo "dal ana dalın $geride commit gerisinde: main dala birleştirilip yeniden gönderilir"; exit 3; }
  [ "$(say dustu)" = 0 ] || { echo "yeşil değil:"; echo "$c" | grep "^dustu"; exit 4; }
  [ -n "$c" ] && [ "$(say bekliyor)" = 0 ] && [ -z "$(eksikler)" ] && break
  [ "$i" = 120 ] && { echo "denetimler bitmedi: $(eksikler | paste -sd, -)"; exit 7; }
  sleep 30
done
echo "denetimler yeşil"
pencere
m=$(gh api -X PUT "repos/$R/pulls/$N/merge" -f sha="$SHA" -f merge_method=$YONTEM -f commit_title="$BASLIK" -f commit_message="" -q .sha) || {
  echo "birleştirme isteği geri çevrildi: sahibe PR'ın adresi verilir, 'Merge' düğmesine kendisi basar"; exit 5; }
echo "birleşti: $m"
# Panelde yayın Vercel'dir; kasada kurulum dosyasını ana daldaki "windows" işi ayrıca yayınlar
for i in $(seq 1 160); do
  c=$(denetimler "$m") || c=
  v=$(echo "$c" | awk -F'\t' '$2 ~ /^Vercel/ {print $1; exit}'); w=$(echo "$c" | awk -F'\t' '$2 == "windows" {print $1; exit}')
  [ "$TUR" = panel ] && w=gecti
  [ "$v" = dustu ] || [ "$w" = dustu ] && { echo "yayın düştü (Vercel: ${v:-yok}, windows: ${w:-yok})"; exit 6; }
  [ "$v" = gecti ] && [ "$w" = gecti ] && { echo "yayında: $V"; exit 0; }
  sleep 15
done
echo "yayın durumu bilinmiyor (Vercel: ${v:-yok}, windows: ${w:-yok})"; exit 7
