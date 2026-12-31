#!/usr/bin/env bash
set -euo pipefail
mkdir -p _site/data/v03
cp index.html sw.js manifest.webmanifest _site/
cp data/v03/history.json _site/data/v03/
if [ -f data/v07/context.json ]; then
  mkdir -p _site/data/v07
  cp data/v07/context.json _site/data/v07/
fi
if [ -f data/v08/risk.json ]; then
  mkdir -p _site/data/v08
  cp data/v08/risk.json _site/data/v08/
fi
if [ -f data/v09/resonance.json ]; then
  mkdir -p _site/data/v09
  cp data/v09/resonance.json _site/data/v09/
fi
if [ -f data/v10/backtest.json ]; then
  mkdir -p _site/data/v10
  cp data/v10/backtest.json _site/data/v10/
fi
if [ -d data/v11 ]; then
  mkdir -p _site/data/v11
  for f in progress.json backtest.json; do
    if [ -f "data/v11/$f" ]; then cp "data/v11/$f" _site/data/v11/; fi
  done
fi
if [ -d data/v12 ]; then
  mkdir -p _site/data/v12
  for f in progress.json backtest.json live.json; do
    if [ -f "data/v12/$f" ]; then cp "data/v12/$f" _site/data/v12/; fi
  done
fi
if [ -d data/v26 ]; then
  mkdir -p _site/data/v26
  for f in live.json backtest.json; do
    if [ -f "data/v26/$f" ]; then cp "data/v26/$f" _site/data/v26/; fi
  done
fi
if [ -d data/v27 ]; then
  mkdir -p _site/data/v27
  for f in live.json backtest.json; do
    if [ -f "data/v27/$f" ]; then cp "data/v27/$f" _site/data/v27/; fi
  done
fi
if [ -d data/v28 ]; then
  mkdir -p _site/data/v28
  for f in live.json backtest.json; do
    if [ -f "data/v28/$f" ]; then cp "data/v28/$f" _site/data/v28/; fi
  done
fi
if [ -d data/v29 ]; then
  mkdir -p _site/data/v29
  for f in live.json backtest.json; do
    if [ -f "data/v29/$f" ]; then cp "data/v29/$f" _site/data/v29/; fi
  done
fi
if [ -d data/v30 ]; then
  mkdir -p _site/data/v30
  for f in live.json backtest.json events.json revenue.json; do
    if [ -f "data/v30/$f" ]; then cp "data/v30/$f" _site/data/v30/; fi
  done
fi
if [ -d data/v31 ]; then
  mkdir -p _site/data/v31
  for f in live.json backtest.json progress.json price-progress.json; do
    if [ -f "data/v31/$f" ]; then cp "data/v31/$f" _site/data/v31/; fi
  done
fi
if [ -d data/v32 ]; then
  mkdir -p _site/data/v32
  for f in live.json backtest.json paper.json; do
    if [ -f "data/v32/$f" ]; then cp "data/v32/$f" _site/data/v32/; fi
  done
fi
if [ -d data/v33 ]; then
  mkdir -p _site/data/v33
  for f in live.json backtest.json; do
    if [ -f "data/v33/$f" ]; then cp "data/v33/$f" _site/data/v33/; fi
  done
fi
if [ -d data/v34 ]; then
  mkdir -p _site/data/v34
  for f in live.json backtest.json; do
    if [ -f "data/v34/$f" ]; then cp "data/v34/$f" _site/data/v34/; fi
  done
fi
if [ -d data/v35 ]; then
  mkdir -p _site/data/v35
  for f in live.json backtest.json; do
    if [ -f "data/v35/$f" ]; then cp "data/v35/$f" _site/data/v35/; fi
  done
fi
if [ -d data/v36 ]; then
  mkdir -p _site/data/v36
  for f in live.json backtest.json; do
    if [ -f "data/v36/$f" ]; then cp "data/v36/$f" _site/data/v36/; fi
  done
fi
if [ -d data/v37 ]; then
  mkdir -p _site/data/v37
  for f in live.json backtest.json; do
    if [ -f "data/v37/$f" ]; then cp "data/v37/$f" _site/data/v37/; fi
  done
fi
if [ -d data/v37m ]; then
  mkdir -p _site/data/v37m
  for f in live.json backtest.json; do
    if [ -f "data/v37m/$f" ]; then cp "data/v37m/$f" _site/data/v37m/; fi
  done
fi
if [ -d data/v38 ]; then
  mkdir -p _site/data/v38
  for f in live.json backtest.json; do
    if [ -f "data/v38/$f" ]; then cp "data/v38/$f" _site/data/v38/; fi
  done
fi
if [ -d data/v39 ]; then
  mkdir -p _site/data/v39
  for f in live.json backtest.json; do
    if [ -f "data/v39/$f" ]; then cp "data/v39/$f" _site/data/v39/; fi
  done
fi
if [ -d data/v40 ]; then
  mkdir -p _site/data/v40
  for f in live.json backtest.json comparison.csv; do
    if [ -f "data/v40/$f" ]; then cp "data/v40/$f" _site/data/v40/; fi
  done
fi
cp research.html research-web.js market-diagnosis.js v62.html v62-ui.js v62-archive.html v40-d5.html v40-d5-ui.js v40-resonance.html v40-resonance.js _site/
mkdir -p _site/data/resonance-adaptive
cp data/resonance-adaptive/backtest.json _site/data/resonance-adaptive/
mkdir -p _site/data/v62
cp data/v62/latest.json data/v62/status.json _site/data/v62/
mkdir -p _site/data/v40-d5
cp data/v40-d5/latest.json data/v40-d5/status.json data/v40-d5/backtest-one-lot.json _site/data/v40-d5/
mkdir -p _site/data/research-web
cp data/research-web/latest.json data/research-web/status.json data/research-web/market.json _site/data/research-web/
# Publish only the current strategy-driven holdings, never the retired fixed-ten sheet.
node -e 'const fs=require("fs"),v=require("./data/v40-d5/latest.json");if(v.lotPaper.start!=="2026-12-21")throw Error("D5 rebase incomplete");const codes=v.lotPaper.positions.map(p=>p.id.slice(3));if(codes.length>10||new Set(codes).size!==codes.length||!codes.every(c=>/^\d{4}$/.test(c)))throw Error("invalid holdings");fs.writeFileSync("_site/data/v40-d5/holdings-baseline.json",JSON.stringify({schema:1,date:v.date,codes})+"\n");'
# Independent live observation: never modify the official D5 source snapshot.
node --test intraday-d5/intraday.test.cjs
mkdir -p _site/intraday-d5
cp intraday-d5/model.js intraday-d5/ui.js _site/intraday-d5/
node intraday-d5/baseline.cjs . _site/data/v40-d5/intraday-baseline.json
if [ -f data/v40-d5/intraday-endpoint.json ]; then
  cp data/v40-d5/intraday-endpoint.json _site/data/v40-d5/
fi
touch _site/.nojekyll
node research-web/verify-d5-page.cjs _site


