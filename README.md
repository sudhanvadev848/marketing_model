# Web Navigation Profiling for Marketing

`marketing_model.ipynb` is the main submission. It walks through contiguous path mining, navigation profiles, and chi-square tests for geography, then summarizes visitor details by region. The notebook includes the completed run and the `outputs` folder contains its tables and charts.

## Run in VS Code

Open this folder in VS Code and select the project's `.venv\Scripts\python.exe` as the notebook kernel. Select **Run All**. The first section lets you change minimum support (default 0.5%) and the significance level (default 0.05).

If you need to set up the environment again, run these commands from this folder using PowerShell and Python 3.13.

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe download_data.py
.\.venv\Scripts\python.exe -m unittest -v
.\.venv\Scripts\python.exe -m nbconvert --to notebook --execute --inplace --ExecutePreprocessor.timeout=180 marketing_model.ipynb
```

## Datasets

The downloader retrieves the official archives. For offline setup, extract the files listed below into `data/raw`. Keep the MSNBC file compressed.

| Source | File in `data/raw` | Use |
| --- | --- | --- |
| [UCI MSNBC.com Anonymous Web Data](https://doi.org/10.24432/C5390X) | `msnbc990928.seq.gz` | Common news browsing paths and navigation profiles |
| [UCI Clickstream Data for Online Shopping](https://doi.org/10.24432/C5QK7X) | `e-shop clothing 2008.csv` and `e-shop clothing 2008 data description.txt` | Retail navigation profiles and country codes recorded with the clicks |
| [UCI Online Shoppers Purchasing Intention Dataset](https://doi.org/10.24432/C5F88Q) | `online_shoppers_intention.csv` | Visitor type and page counts by region |

UCI lists each dataset under the [Creative Commons Attribution 4.0 license](https://creativecommons.org/licenses/by/4.0/). See [LLD.md](LLD.md) for the session and profile structures, the test design, and the output columns.
