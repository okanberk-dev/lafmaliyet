#!/bin/bash
# Bir PR'ı kurallarıyla ana dala gönderir (KALANLAR.md › "Bir iş nasıl yapılır"): yalnız verilen SHA, yalnız bütün denetimler
# yeşilken; panel İstanbul saatiyle 22:00–03:00 arası birleştirilmez. Sonra yayının çıkmasını bekler.
# Yalnız GitHub'ın REST uçlarını kullanır: bulut oturumunda `gh pr` komutları (GraphQL) çalışmaz.
#
# Kullanım: bash scripts/pr-birlestir.sh <panel|kasa> <PR> <SHA> <sürüm> "<Türkçe başlık>"
#           YALNIZ_BAK=1 bash scripts/pr-birlestir.sh <panel|kasa> <PR> <SHA>     (birleştirmez, denetimleri yazar)
# Uzun bekler: arka planda çalıştırın.
set -u
case "${1:-}" in
  panel) R=okanberk-dev/lafmaliyet; YONTEM=merge ;;
  kasa) R=okanberk-dev/lafpos; YONTEM=squash ;;
  *) sed -n 5,8p "$0"; exit 1 ;;
esac
N=${2:?PR}; SHA=${3:?SHA}; V=${4:-}; B=${5:-}
[ -n "${YALNIZ_BAK:-}" ] || { [ -n "$V" ] && [ -n "$B" ]; } || { echo "sürüm ve başlık gerekli"; exit 1; }

pencere() {
  [ "$1" = panel ] || return 0
  s=$((10#$(TZ=Europe/Istanbul date +%H))); [ "$s" -ge 3 ] && [ "$s" -lt 22 ] && return 0
  echo "panel 22:00–03:00 arası birleştirilmez (saat $s)"; exit 2
}
denetimler() {
  gh api "repos/$R/commits/$SHA/check-runs?per_page=100" --paginate -q '.check_runs[] | [(if .status != "completed" then "bekliyor" elif (.conclusion | IN("success", "skipped", "neutral")) then (if .conclusion == "success" then "gecti" else "atlandi" end) else "dustu" end), .name] | @tsv' &&
  gh api "repos/$R/commits/$SHA/status" -q '.statuses[] | [(if .state == "success" then "gecti" elif .state == "pending" then "bekliyor" else "dustu" end), .context] | @tsv'
}
say() { echo "$c" | grep -c "^$1	"; }

[ -n "${YALNIZ_BAK:-}" ] || pencere "$1"
for i in $(seq 1 120); do
  pr=$(gh api "repos/$R/pulls/$N" -q '[.head.sha, .state, (.draft | tostring)] | @tsv') || { echo "PR okunamadı"; exit 3; }
  read -r bas durum taslak <<<"$pr"
  [ "$bas" = "$SHA" ] || { echo "dalın başı farklı: $bas"; exit 3; }
  c=$(denetimler) || c=
  if [ -n "${YALNIZ_BAK:-}" ]; then echo "$c" | sort; echo "PR $durum, taslak: $taslak; geçti $(say gecti), bekliyor $(say bekliyor), düştü $(say dustu)"; exit 0; fi
  [ "$durum" = open ] || { echo "PR açık değil: $durum"; exit 3; }
  [ "$taslak" = false ] || { echo "PR taslak; REST ile taslaktan çıkarılamaz: GitHub'da 'Ready for review' denir ya da taslak olmayan PR açılır"; exit 3; }
  [ "$(say dustu)" = 0 ] || { echo "yeşil değil:"; echo "$c" | grep "^dustu"; exit 4; }
  [ "$(say bekliyor)" = 0 ] && [ "$(say gecti)" -ge 10 ] && break
  [ "$i" = 120 ] && { echo "denetimler bitmedi"; exit 7; }
  sleep 30
done
echo "denetimler yeşil"
pencere "$1"
m=$(gh api -X PUT "repos/$R/pulls/$N/merge" -f sha="$SHA" -f merge_method=$YONTEM -f commit_title="$B ($V) (#$N)" -f commit_message="" -q .sha) || {
  echo "birleştirme isteği geri çevrildi: sahibe PR'ın adresi verilir, 'Merge' düğmesine kendisi basar"; exit 5; }
echo "birleşti: $m"
for i in $(seq 1 60); do
  d=$(gh api "repos/$R/commits/$m/status" -q '[.statuses[] | select(.context | test("Vercel")) | .state][0] // "yok"')
  case "$d" in
    success) echo "yayında: $V"; exit 0 ;;
    failure | error) echo "yayın düştü"; exit 6 ;;
  esac
  sleep 15
done
echo "yayın durumu bilinmiyor: $d"; exit 7
