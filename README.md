# TreeTrace: Plot & Survival QC

**TreeTrace checks the field data of tree-planting carbon projects (ARR: afforestation, reforestation, revegetation) before an audit.**
It compares the plot list, the plot map (KML) and the survival survey, and lists every problem a verifier (VVB) is likely to find, with a fix for each one.

**Live demo:** https://muramkar17.github.io/treetrace/ (click "Load sample data")

Everything runs in your browser. Your files are not uploaded anywhere.

## Why
I read the public audit documents of 7 Indian ARR projects (about 130 auditor findings). The same problems came up again and again:

1. **The map does not match the list.** Plot areas in the plot list, the KML and the project documents do not agree; plots are missing from the map or mapped twice.
2. **Survival is not measured properly.** Many projects have no clear survival rate per plot, species or village, even though carbon credits depend on trees staying alive.

These are found late, by the auditor. TreeTrace finds them early, in a few seconds.

## Case study
**The problem:** *“The map does not match, and nobody measures survival.”*
**TreeTrace catches both before the audit.**

4-page case study (what I studied, the gaps, what I built, results on real files): [docs/TreeTrace-case-study.pdf](docs/TreeTrace-case-study.pdf)

## What you give it
| Input | Format | Needed? |
|---|---|---|
| Plot list | CSV or Excel | optional |
| Plot boundaries | KML or KMZ | optional |
| Survival survey | CSV or Excel (for example a KoBo export) | optional |

Give any one, two or all three. Column names are detected automatically (for example "Plot Code", "uid", "Kisan Naam", "Area (acres)"). Acres are converted to hectares. If the engine is unsure about a column, a small popup asks you.

## What it checks
- **Records:** missing or duplicate plot IDs, plot bigger than the farmer's land, more than 2,000 trees per ha, hidden characters in names, similar farmer names in one village, species spelling variants, impossible dates, GPS outside India or swapped.
- **Map vs list:** plot not on the map, polygon not in the list, plot mapped twice, self-crossing boundary, area difference over 20%, GPS point outside its own plot, overlapping plots.
- **Survival:** plots never surveyed, survival under 85% (red under 50%), more trees alive than checked, survey before planting, survey older than 12 months, survey GPS far from the plot; survival by species and village, and an estimate of trees to replant.

Output: a readiness score, a map coloured by problem, a flag table you can filter, a plot detail panel, and an Excel report.

## Tested on real data
- **Public Verra KMLs:** VCS 4043, 3572 and 4892 (7,594 plots in total). Totals only: [docs/real-verra-results.md](docs/real-verra-results.md). The raw files are not in this repo because they contain farmer names and phone numbers.
- **Kaggle:** a real, anonymised list of 55 Indian agroforestry farmer plots ([data/kaggle-real-plus-synthetic](data/kaggle-real-plus-synthetic)). The plot list is real; the KML and survival survey for it are **synthetic** (made up so the full demo runs). Real findings in the list: 3 plots larger than the farmer's land, 2 impossible tree densities, 26 names with hidden characters.
- **Scale:** 20,000 synthetic plots checked in about 2 to 12 seconds.

## Run it yourself
Open `index.html` through any local web server:

```
python3 -m http.server 8000
# then open http://localhost:8000
```

Run the checks from the command line (Node.js):

```
npm install
npm run demo                              # Kaggle demo
node scripts/runkml.js your_plots.kml     # any KML
node scripts/scale.js 5000                # speed test with 5,000 synthetic plots
```

## Files
| Path | What |
|---|---|
| `index.html` | The app |
| `qc.js` | The check engine (plain JavaScript, runs in the browser and in Node) |
| `sample.js` | Made-up sample data used by "Load sample data" |
| `data/sample/` | The same sample as CSV and KML (made up) |
| `data/kaggle-real-plus-synthetic/` | Real Kaggle plot list + synthetic KML and survival |
| `data/test-files/` | Small files with unusual column names |
| `scripts/` | Make the sample data, run the demo, run on a KML, scale test |
| `docs/` | Results on real Verra KMLs, and the case study PDF |

## AI agent
In the Claude-hosted version, an "Ask the agent" box and a "Write action list" button send a summary of the flags (never your files, never farmer names) to Claude. These two buttons are switched off in the GitHub Pages version. All rule-based checks work everywhere.

## Limits (v1)
- No per-tree census, no satellite imagery, no farmer payment ledger yet.
- A KML alone cannot show pre-existing trees or structures inside a plot.

## Credits
- Kaggle dataset [agroforestry-farmer](https://www.kaggle.com/datasets/sarty077/agroforestry-farmer) by sarty077 (MIT license).
- Turf.js, SheetJS and JSZip: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License
MIT. See [LICENSE](LICENSE).
