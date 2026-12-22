# Price history for the investment page

`build.py` makes `js/history.js`. Run it about once a year, or when you want newer months.

| Data | Source | Notes |
|---|---|---|
| Gold, US dollars per ounce, monthly | [datasets/gold-prices](https://github.com/datasets/gold-prices) | Open data. London price, monthly average |
| Rupees per dollar, monthly | [datasets/exchange-rates](https://github.com/datasets/exchange-rates) | Open data. From the US Federal Reserve |
| Consumer prices, India, yearly | [datasets/cpi](https://github.com/datasets/cpi) | Open data. From the World Bank. The newest year is filled in from MoSPI's monthly figures |
| Nifty 50, monthly average of daily closing | Reserve Bank of India, Handbook of Statistics and Bulletin | Copied into `nifty_rbi.csv`. Every full year is checked against RBI's own yearly average |

## What the script checks before it writes anything

1. No month is missing.
2. Each Nifty year matches RBI's printed yearly average within 0.5%.
3. No month jumps so much that it looks like a typing mistake.
4. Ten-year gold results are close to a published study of 1978 to 2025 (lowest 2%, middle 9.03%, highest 20.52% a year).

If a check fails, the script stops and the old file stays.
