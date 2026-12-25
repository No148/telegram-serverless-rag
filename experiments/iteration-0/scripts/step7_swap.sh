#!/bin/sh
# Раунды: 4 читателя, в это время версия 1 -> 2 -> 1, потом версия 2 заново заполняется под чтением.
# При RATE_LIMITED прерываем всё. Паузы держат частоту вызовов run низкой.
run() { node scripts/run.mjs "$@"; }
check() { if grep -hq 'Too many requests' results/step7-swap.jsonl results/step7-swap-fill.jsonl 2>/dev/null; then echo 'Частота ограничена, прерываю'; exit 2; fi; }
kind=$1; rounds=$2
for r in $(seq 1 $rounds); do
  if [ "$kind" = swap ]; then
    s=$(( $(date +%s%3N) + 2500 ))
    run step7-swap tasks/x7_swap "{\"role\":\"reader\",\"startAt\":$s}" 4 4 > /dev/null &
    run step7-swap tasks/x7_swap "{\"role\":\"writer\",\"startAt\":$s,\"plan\":[[500,2],[1100,1]]}" 1 > /dev/null & wait
  else
    s=$(( $(date +%s%3N) + 1500 ))
    run step7-swap-fill tasks/x7_swap "{\"role\":\"reader\",\"startAt\":$s}" 4 4 > /dev/null &
    (sleep 0.6; run step7-swap-fill tasks/x7_build '{"what":"text","ver":2,"size":2000,"step":2000}' 1 > /dev/null) &
    (sleep 0.6; run step7-swap-fill tasks/x7_build '{"what":"vec","ver":2,"size":2000,"cfg":["f32",1024,"blk"]}' 2 2 > /dev/null) & wait
  fi
  check; sleep 25
done
