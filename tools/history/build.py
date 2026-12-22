#!/usr/bin/env python3
"""Builds js/history.js: monthly prices used by the investment page.

A small ETL pipeline, standard library only:
  extract    gold price, dollar-rupee rate, price index (public CSV files), Nifty 50 (nifty_rbi.csv)
  check      stop if a month is missing, a yearly average does not match, or a known result is off
  transform  gold to rupees per gram; yearly price index to months
  load       write js/history.js

Run:  python3 tools/history/build.py            downloads the public files
      python3 tools/history/build.py <folder>   reads gold.csv, fx.csv and cpi.csv from a folder
Sources and licences: see README.md in this folder.
"""
import csv, io, pathlib, sys, urllib.request

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent.parent / "js" / "history.js"
RAW = "https://raw.githubusercontent.com/datasets/"
URLS = {"gold": RAW + "gold-prices/main/data/monthly.csv", "fx": RAW + "exchange-rates/main/data/monthly.csv", "cpi": RAW + "cpi/main/data/cpi.csv"}
OUNCE = 31.1034768                     # grams in a troy ounce
GOLD_FROM, NIFTY_FROM = "1978-01", "1995-11"   # Nifty 50 base date: 3 November 1995
CPI_THIS_YEAR = 4.5                    # % for the year the yearly file does not cover yet (MoSPI monthly releases, 2026)


def extract(name):
    text = (pathlib.Path(sys.argv[1]) / f"{name}.csv").read_text() if len(sys.argv) > 1 else urllib.request.urlopen(URLS[name], timeout=60).read().decode()
    return list(csv.DictReader(io.StringIO(text)))


def months(a, b):
    y, m = map(int, a.split("-"))
    while f"{y}-{m:02}" <= b:
        yield f"{y}-{m:02}"
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def check(ok, message):
    if not ok:
        sys.exit("STOPPED: " + message)


# ---- extract
gold = {r["Date"][:7]: float(r["Price"]) for r in extract("gold")}
fx = {r["Date"][:7]: float(r["Exchange rate"]) for r in extract("fx") if r["Country"] == "India"}
cpi = {int(r["Year"]): float(r["CPI"]) for r in extract("cpi") if r["Country Code"] == "IND"}
nifty = {}
for r in csv.DictReader((HERE / "nifty_rbi.csv").open()):
    y, row = int(r["Year"][:4]), []
    for i, m in enumerate("Apr May Jun Jul Aug Sep Oct Nov Dec Jan Feb Mar".split()):
        if r[m]:
            nifty[f"{y + (i > 8)}-{(i + 3) % 12 + 1:02}"] = float(r[m]); row.append(float(r[m]))
    if r["Average"]:                   # RBI prints a yearly average (of days, so it differs a little from the average of months)
        check(len(row) == 12 and abs(sum(row) / 12 / float(r["Average"]) - 1) < .005, f"Nifty {r['Year']} does not match its yearly average")

# ---- transform
end = min(max(gold), max(fx))
gold_months = list(months(GOLD_FROM, end))
nifty_months = list(months(NIFTY_FROM, max(nifty)))
for name, have, want in (("gold", gold, gold_months), ("exchange rate", fx, gold_months), ("Nifty", nifty, nifty_months)):
    check(all(m in have for m in want), f"a month is missing in {name}")
G = [gold[m] * fx[m] / OUNCE for m in gold_months]
N = [nifty[m] for m in nifty_months]
last = max(cpi)
for y in range(last + 1, int(end[:4]) + 2):
    cpi[y] = cpi[y - 1] * (1 + CPI_THIS_YEAR / 100)


def price_level(m):                    # a yearly average belongs to the middle of the year; months in between are filled in
    y, k = int(m[:4]), int(m[5:]) - 6.5
    a, b, t = (cpi[y], cpi[y + 1], k / 12) if k >= 0 else (cpi[y - 1], cpi[y], 1 + k / 12)
    return a * (b / a) ** t


C = [price_level(m) for m in gold_months]

# ---- check the result against published figures
ten = sorted(((G[i + 120] / G[i]) ** .1 - 1) * 100 for i in range(len(G) - 120))
check(1.5 < ten[0] < 3 and 8.5 < ten[len(ten) // 2] < 10 and 19.5 < ten[-1] < 21.5, "10-year gold results are far from the published ones (2%, 9.03%, 20.52%)")
check(all(.55 < b / a < 1.9 for s in (G, N) for a, b in zip(s, s[1:])), "a monthly jump looks like a typing mistake")

# ---- load
js = lambda v, d: "[" + ",".join(f"{x:.{d}f}".rstrip("0").rstrip(".") for x in v) + "]"
OUT.write_text(f"""// Made by tools/history/build.py. Do not edit by hand.
// GOLD: rupees per gram, 24 carat, monthly average (London price x dollar-rupee rate, no import duty or GST).
// NIFTY: Nifty 50, monthly average of daily closing (RBI), without dividends.  CPI: consumer prices, same months as GOLD.
export const GOLD_FROM = '{GOLD_FROM}', NIFTY_FROM = '{NIFTY_FROM}', GOLD_TO = '{gold_months[-1]}', NIFTY_TO = '{nifty_months[-1]}';
export const GOLD = {js(G, 1)};
export const NIFTY = {js(N, 1)};
export const CPI = {js(C, 2)};
""")
print(f"{len(G)} months of gold to {gold_months[-1]}, {len(N)} of Nifty to {nifty_months[-1]}, prices to {last} (then {CPI_THIS_YEAR}% a year): {OUT.stat().st_size // 1024} KB")
