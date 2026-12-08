# Kaggle demo: real plot list + SYNTHETIC map and survival

| File | Real or synthetic | What |
|---|---|---|
| q1_agroforestry_farmer_RAW.csv | **REAL**, untouched | Kaggle sarty077/agroforestry-farmer (MIT license), 55 anonymised farmer plots, Maharashtra-style agroforestry (Fruit Tree / Bamboo, 2021-23) |
| kaggle_plot_list.csv | **REAL values, reshaped** | Same rows; uid -> plot_id, Block -> village, acres -> ha, main species = biggest of the 38 species columns, species_sum added |
| kaggle_boundaries_SYNTHETIC.kml | **SYNTHETIC** | Made-up polygons sized from the real areas. Locations invented (the real data has no GPS) |
| kaggle_survival_SYNTHETIC.csv | **SYNTHETIC** | Made-up survival round Oct-Nov 2026 for the real plot IDs and species |


Rebuild these files: `node scripts/gen_kaggle_demo.js`. Run the checks in node: `npm install && npm run demo`.

Upload in the app: plot list = kaggle_plot_list.csv, boundaries = the KML, survey = the survival CSV.

## What the app finds
Real (from the Kaggle data itself):
- 3 plots: project area bigger than farmer's total land (id_2 12.1 ha on 2.0 ha land, id_21, id_49)
- 2 plots: very high density (id_8 ~3,590 trees/ha, id_35 ~5,490 trees/ha) - area or count error
- 2 plots: planting date "NA" (id_29, id_30)
- 26 plots: farmer name has non-printable characters (id_30-id_55)
- Not in the app but in the data: 29/55 plots trees_planted != sum of species columns; payment date 31-Jun-2023 (impossible); id_1 planted before contract date; "Yws" typo in electricity column
Planted on purpose in the SYNTHETIC files (so map/survival checks have something to show):
- id_6 not on map (this one is real: its kml_uploaded = No)
- id_12 self-crossing polygon, id_40/id_41 overlap, id_56 polygon not in list
- map area = min(project area, total land): so id_2/id_21/id_49 also show area mismatch
- id_29 never surveyed, id_47 alive > checked, id_17 survey GPS ~590 m from plot, id_11/id_44/id_45 low survival (45-65%)
- survival rates in general are invented (fruit ~84%, bamboo ~90%)

The KML and survival numbers are **synthetic**. Only the plot list is real.

Source data: Kaggle dataset [agroforestry-farmer](https://www.kaggle.com/datasets/sarty077/agroforestry-farmer) by sarty077, MIT license. Farmer names in it are already anonymised (farmer_a, farmer_b ...).
