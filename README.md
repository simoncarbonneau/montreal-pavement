# Montréal arterial pavement change, 2020–2024

**Concordia University · GEOG 464 · Final project (A4)**

[Open the application on GitHub Pages](https://simoncarbonneau.github.io/montreal-pavement/site/)

## Research question

How did pavement condition change across Montréal’s arterial road network between 2020 and 2024, and how do changes differ across truck-regulation categories when substantially improved segments are set aside?

The application is designed for Montréal borough infrastructure planners and road-maintenance teams. It combines a map for inspecting individual segments with a citywide comparison of where pavement declined and where large gains may reflect roadwork.

## Data sources

| Source | Files used |
| --- | --- |
| Ville de Montréal arterial pavement surveys, CC BY 4.0. [Pavement data catalogue](https://www.donneesquebec.ca/recherche/dataset/vmtl-condition-chaussees-reseau-routier) | `auscultation-chaussees-2020-arteriel.json` and `auscultation-chaussee-2024.gpkg` |
| Ville de Montréal truck-regulation line data, CC BY 4.0. [Truck regulation data catalogue](https://www.donneesquebec.ca/recherche/dataset/vmtl-camionnage-reglements) | `bdgeo_camion.geojson` |
| OpenStreetMap contributors. [Copyright and attribution](https://www.openstreetmap.org/copyright) | Online basemap |

The truck classes describe regulation. Class 1 permits travel at all times, class 2 permits it during the day (07:00–19:00), and class 3 prohibits travel except for local delivery. The two surveys cover Montréal’s arterial network. The truck layer covers the wider agglomeration.

## Processing and matching

The [Python pipeline](notebooks/a4_pipeline.py) reads the three source files, normalizes the identifiers, checks PCI and geometries, and removes exact duplicate records before joining on `ID_TRC`. The 2020 GeoJSON copy contains Windows-1252 street names. A repeated ID with different pavement records stops processing so it can be examined. Duplicate truck rows with the same class collapse into one assignment. Conflicting truck classes stay unresolved.

| Coverage | Segments |
| --- | ---: |
| 2020 source | 13,876 rows |
| 2020 after removing 99 exact duplicates | 13,777 distinct IDs |
| 2024 source | 17,176 distinct IDs |
| Matched in both years | 13,324 |
| 2020 only | 453 |
| 2024 only | 3,852 |

The map uses 2024 street names, boroughs and geometry. To check the ID join, the pipeline compared the original line geometries in a metre-based CRS using Hausdorff distance, which measures the largest separation from either line to the other. The median distance was under 1 cm and the 95th percentile was 2.51 m. Forty-four pairs exceeded 20 m. Excluding those pairs in a sensitivity check gave similar omnibus results (`p = 2.17e−4` with all improvements and `p = 7.83e−10` with substantial improvements excluded). The primary analysis uses the shared IDs. The geometry check and both sensitivity tests are in the [analysis JSON](data/pavement_analysis.json).

The 2024 condition and truck views include all 17,176 surveyed 2024 segments before filtering. Temporal map views and the change analyses use survey pairs. Of those pairs, 724 lack a matching truck regulation. They remain in the overall descriptive statistics and filtered chart, while the rank tests use the 12,600 survey pairs assigned to the three published classes. The source truck file had two IDs with conflicting classes. Neither occurs in the 2024 survey.

## PCI change and substantial improvement

The Pavement Condition Index (PCI) describes pavement surface condition on a 0–100 scale, with higher values indicating better condition. The pipeline calculates `PCI change = PCI 2024 − PCI 2020`. Positive values indicate improvement and negative values indicate deterioration. Deterioration magnitude is `max(0, −PCI change)`. The map and proportion chart use an inclusive −5 to +5 point band for **stable**, a descriptive choice for grouping small changes. Statistical tests use the continuous point differences. The pipeline also records both published condition classes and their ordinal change. Adjacent published classes overlap in numeric PCI.

Changes ranged from −75 to +94. The first quartile was −20, the median was −10 and the third quartile was +3. The 90th percentile was +35 and the 95th was +57. The main cutoff uses the upper boxplot fence, `Q3 + 1.5 × IQR = +37.5`. It flags gains **above +37.5**, or 38 points and higher in these integer-valued data. That identified **1,255 segments (9.4%)**. The fence uses the middle half of the observed distribution to identify the unusually large gains in its positive tail.

The second comparison sets aside these gains because they may reflect roadwork between surveys. Each flag is based on observed PCI change. The source files contain no segment-level work records. Using fences of +31.75 and +43.25 flagged 1,440 and 1,088 segments respectively. The daytime-only class still had the largest median decline at both cutoffs. The corresponding omnibus p-values were `1.08e−10` and `2.07e−8`.

## Statistical analysis and key results

Across all **13,324 survey pairs**, mean change was **−4.1 PCI points** and median change was **−10**. Some **60.8% deteriorated**, **17.2% stayed within the stable band**, and **22.0% improved**. With the 1,255 substantial gains set aside, the **12,069 remaining pairs** had a mean change of **−10.7**, a median change of **−12**, and **67.1%** deteriorated.

| Truck class | All ranked pairs | Mean ΔPCI | Median ΔPCI (IQR) | Deteriorated | Substantially improved | Pairs after exclusion | Median ΔPCI after exclusion |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 · Always permitted | 4,851 | −3.5 | −10 (24) | 61.2% | 10.9% | 4,320 | −12 |
| 2 · Daytime only | 1,589 | −5.1 | −12 (24) | 63.4% | 10.1% | 1,429 | −14 |
| 3 · Local delivery only | 6,160 | −4.1 | −9 (21) | 59.9% | 8.4% | 5,644 | −11 |

The right tail, asymmetric group distributions and categorical truck rules motivated a tie-corrected **Kruskal–Wallis** rank test. The test compares group ranks, and differences in distribution shape or spread can affect it. The workflow uses two-sided asymptotic **Mann–Whitney U** comparisons with **Holm adjustment** across the three pairs in each scenario after an omnibus result below 0.05. The JSON includes test statistics, p-values, and group sizes. [SciPy Kruskal–Wallis documentation](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.kruskal.html) · [SciPy Mann–Whitney documentation](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.mannwhitneyu.html)

| Scenario | Tested pairs | H (2 df) | p-value | Rank η² (H-based) |
| --- | ---: | ---: | ---: | ---: |
| All survey pairs with a truck class | 12,600 | 16.52 | 2.59 × 10⁻⁴ | 0.0012 |
| Substantial improvements excluded | 11,393 | 40.83 | 1.36 × 10⁻⁹ | 0.0034 |

| Class pair | Holm-adjusted p, all | Holm-adjusted p, improvements excluded |
| --- | ---: | ---: |
| 1 and 2 | 0.00556 | 0.00333 |
| 1 and 3 | 0.19015 | 0.0000751 |
| 2 and 3 | 0.000113 | 1.08 × 10⁻⁸ |

Class 2 had the largest unadjusted median decline in both samples. The three medians span **three PCI points** in each comparison, versus within-class IQRs of **21–24 points** for the full sample. The unadjusted segment-level comparison shows a small descriptive association. The omnibus p-values are small under the independent-segment assumption, and the rank effects are small. Adjacent segments can share pavement, traffic and maintenance conditions, so these p-values are exploratory. [Full descriptive results (CSV)](data/truck_change_summary.csv)

## Application and design

- **PCI change** opens first. Rust lines show losses, dashed grey lines show the stable band, and green lines show gains. The legend and popups give signed values and text labels.
- **2024 condition** reports mean 2024 PCI and the share poor or very poor. **Large improvements** reports the flagged count, the median gain and the share flagged among matched segments eligible under the current filters. **Truck regulations** counts segments with and without an assigned class.
- **Filters & search** contains borough, change, improvement-exclusion and 2024 condition. The toolbar keeps truck regulation in view and shows removable chips for selected filters. In **Large improvements**, the change and exclusion chips show when those filters are paused. Search by street name or segment ID to reach a road by keyboard.
- **Findings** leads with the practical conclusion and the citywide median comparison, with a filter-responsive proportion chart and collapsible statistical details. The Findings, History and About drawers become bottom sheets on narrow screens.
- A selected road stays open as the view changes while it remains visible. The popup emphasizes the active view and retains borough, ID, available survey scores and condition labels, PCI change, the improvement flag and truck regulation.

### What the application remembers

The last ten distinct roads viewed are saved in `localStorage` for the current browser and site path. The A3 storage key is retained and the application looks up newer survey details for existing entries. History shows the latest road first, survives reload and can be cleared. Selecting a saved road recentres the map and opens its popup. A saved road absent from the current view switches to an applicable view and clears filters when necessary.

### A3 usability testing

A3 testing found that only the red **Very poor** lines were reliably clickable on the deployed map. The pavement classes had competing Leaflet rendering and interaction layers. A shared Canvas renderer put all classes in the same hit-testing pass. An 8-pixel tolerance made lines easier to select at the existing visual weight. A4 retains both changes and draws poorer conditions above better ones in the 2024 view. [Before the fix](images/A3_BeforeFix_Carbonneau.png) · [After the fix](images/A3_AfterFix_Carbonneau.png)

## Limitations

- Truck rules are a single snapshot. The inputs provide no truck counts, axle loads, historical changes to restrictions or confirmation of compliance. The comparison cannot establish causation.
- Only two pavement observations are available for each pair. Large gains may reflect roadwork, measurement differences or segment changes. Smaller gains can also follow roadwork. The cutoff captures part of the upper tail, and excluding flagged segments changes the composition of each sample.
- Montréal’s pavement documentation warns that segments may be renumbered after reconstruction or geometric adjustments. The 2020–2024 paired analysis includes only segments that match by `ID_TRC`, so some rehabilitated or reconstructed segments may appear among the 2020-only or 2024-only records. The substantially improved flag identifies unusually large PCI gains among matched segments and cannot serve as a complete roadwork inventory. [Ville de Montréal pavement documentation](https://www.donneesquebec.ca/recherche/dataset/vmtl-condition-chaussees-reseau-routier)
- Changes in network coverage can affect which roads enter the analysis. Segment-level summaries give equal weight to each ID regardless of length. Road construction, weather and maintenance can vary by corridor or category.
- Starting pavement condition in 2020 differed somewhat across truck-regulation groups and may contribute to the observed differences in change. The rank tests assume independent observations. Spatial clustering and the 0–100 score bounds can also affect the observed group differences. The study is an exploratory comparison.

## Reproduce and run

From the repository root, use Python 3.10 or newer.

```sh
python -m pip install -r requirements.txt
python notebooks/a4_pipeline.py
python -m http.server 8000
```

Open [the local application](http://localhost:8000/site/). Serve the repository root so the site can load files from `../data/`. Leaflet and basemap tiles require an Internet connection. GitHub Pages serves the same static paths. The pipeline transforms 2024 geometry to WGS84 longitude/latitude after applying a 2 m simplification in projected coordinates, then writes six decimal places for the web.

### A4 verification

The pipeline ran with Python 3.14 and reproduced all three outputs byte for byte. Independent checks compared every mapped survey and truck class against the source files, validated all 17,176 web geometries, and verified change calculations, improvement flags, group totals, omnibus results and pairwise U values. JavaScript syntax checks passed.

Playwright ran headless Edge at desktop width and at a touch-enabled 390 px width. The checks covered live basemap loading, the four map modes, truck and advanced filters, updated map statistics and charts, real pointer clicks on all five pavement conditions, keyboard search, a 2024-only popup, A3 history compatibility, persistence and clearing. The popup stayed within the mobile map after auto-pan, the layout fit at 320 px, and the tested session had no console errors. Physical-device testing remains a submission check.

The final UX pass also checked filter chips and reset, the metrics in each view, popup and camera preservation across view changes, and all six plotted medians against the generated analysis JSON.

## Project structure

| Path | Purpose |
| --- | --- |
| `notebooks/a4_pipeline.py` and `requirements.txt` | Final processing and analysis |
| `data/pavement_change.geojson` | Map data for the full 2024 survey with change fields on matched records |
| `data/pavement_analysis.json` and `data/truck_change_summary.csv` | Join counts, cutoff, group summaries, tests and sensitivity results |
| `site/index.html` and `site/style.css` | Layout, controls, drawers and responsive styling |
| `site/app.js`, `site/analysis.js`, `site/recent.js` | Map and filters, results rendering, and browser memory |
| `images/`, older notebook/script, and earlier map exports | A2/A3 development evidence and reproducible earlier versions |

For an A4 submission archive, include the README, requirements, final pipeline, site, three source datasets, three A4 outputs and the two A3 screenshots linked above. The two earlier A3 ZIPs and Python bytecode caches can stay out of the archive.

## AI disclosure

**Lane** Bring your own agent (Blue)

During A2, A3, and the memory feature work, I used ChatGPT (GPT-5.6 Sol) and Codex in VS Code (model version unrecorded) for analysis planning, coding, debugging and wording. I checked the earlier notebook and map behavior, tested the truck filter and clickability fix, and changed a Pandas grouping approach after it crashed.

For A4, Codex (GPT-6) helped inspect the source files, choose and check the matching and comparison methods, implement the Python pipeline, update the interface and memory behavior, and draft this documentation. The analysis was run on the repository’s source files. The exported features were independently checked against the reported counts, formula, class assignments and group totals. The final results come from those reproducible runs.
