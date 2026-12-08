# Test on real public Verra KMLs (December 2026)

TreeTrace was run in KML-only mode on three public plot-boundary KML files from the Verra registry.
The KML files and the per-plot flag lists are **not** in this repository: they contain farmer names (and in one case phone numbers). Only totals are shown here.

| | VCS 4043 | VCS 3572 | VCS 4892 |
|---|---|---|---|
| Plots | 1,717 | 2,507 | 3,370 |
| Area declared / on map | 1,387 / 1,395 ha | 1,946 / 1,954 ha | 1,011 / 1,015 ha |
| Readiness | 100% | 99% | 100% |
| High flags | 1 (overlap 0.02 ha) | 30 (area mismatch > 50%) | 0 |
| Check (medium) flags | 23 | 48 | 17 |
| Low flags | 0 | 492 (mostly low GPS precision) | - |
| Run time (node) | 2.1 s | 0.3 s | 0.3 s |

## What the real files taught the engine
1. **Data on separate points (VCS 3572).** Polygons had no attributes; farmer, area and species were on separate points. The engine now joins each point to the polygon it sits in (or the nearest one within 50 m) and flags points with no plot, plots with no point, and plots with several points.
2. **Multi-part plots and holes (VCS 4043).** 96 of 102 "broken shape" flags were false. Self-crossing is now checked per ring. 6 real broken shapes remain.
3. **Odd date formats.** A planting year stored as "2021_Oil Palm" is now read.
4. **Mixed scripts.** Farmer names in Hindi (Devanagari) and English in the same file no longer produce false "similar name" flags.

## Found by hand, not yet automatic checks (VCS 4892)
- Names in two scripts in the same column.
- 9 plots where the acres column and the hectares column disagree by more than 10%.
- The public KML has a phone-number column filled for most plots. This is a privacy risk in a public file.

## What a KML alone cannot catch
Issues raised by auditors such as pre-existing trees, ponds or sheds inside plots, and high mortality need satellite imagery or field survival data. That is why TreeTrace also takes a survival survey.

## Scale test (synthetic plots)
| Plots | 200 villages | 10 villages (worst case) |
|---|---|---|
| 1,000 | 0.15 s | - |
| 5,000 | 0.7 s | 1.2 s |
| 20,000 | 2.3 s | 11.6 s |

Script: `node scripts/scale.js 5000`. `scripts/runkml.js <file.kml>` runs the checks on any KML you download yourself.
