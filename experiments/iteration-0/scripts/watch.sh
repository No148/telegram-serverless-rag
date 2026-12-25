#!/bin/sh
# Ждёт, пока цепочка отбора дойдёт до последней задачи: scripts/watch.sh <последняя>. Выходит, если 60 с нет движения.
prev=-1; same=0
while :; do
  o=$(npx tgcloud run tasks/step2_read '{"prefix":"s7at:a"}' 2>/dev/null | grep -oE "'s7at:a',[0-9]+" | cut -d, -f2)
  echo "$(date +%T) $o"
  [ "$o" = "$1" ] && break
  if [ "$o" = "$prev" ]; then same=$((same+1)); [ $same -ge 3 ] && { echo stalled; break; }; else same=0; fi
  prev=$o; sleep 20
done
sleep 4
