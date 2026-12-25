#!/bin/sh
# Заполняет набор: scripts/build.sh <ver> <size> <частей> <формат-размерность ...>. "text" строит лексический индекс.
ver=$1; size=$2; parts=$3; shift 3
for c in "$@"; do
  if [ "$c" = text ]; then a="{\"what\":\"text\",\"ver\":$ver,\"size\":$size,\"step\":2000}"; p=$(( (size+1999)/2000 ))
  else a="{\"what\":\"vec\",\"ver\":$ver,\"size\":$size,\"cfg\":[\"${c%-*}\",${c#*-},\"blk\"]}"; p=$parts; fi
  RETRY=1 node scripts/run.mjs step7-build tasks/x7_build "$a" $p 2 | node -e 'let k=0,s=0,m=0;const bad=[];for(const l of require("fs").readFileSync(0,"utf8").trim().split("\n")){const r=JSON.parse(l);if(r.kb!==undefined){k+=r.kb;s+=r.to-r.from+1;m+=r.ms}else if(!r.skip)bad.push((r.error||l).slice(0,160))}console.log(process.argv[1],"фрагментов",s,"КБ",k,"мс",m,...new Set(bad))' "$ver/$c" &
done; wait
