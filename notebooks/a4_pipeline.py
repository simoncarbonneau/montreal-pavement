"""Generate the A4 map data and statistical results from the three source files."""

import json
from collections import defaultdict
from itertools import combinations
from pathlib import Path

import geopandas as gpd
import pandas as pd
import shapely
from scipy.stats import kruskal, mannwhitneyu


DATA = Path(__file__).resolve().parents[1] / "data"
STABLE_BAND = 5
ALPHA = 0.05
TRUCK_LABELS = {
    1: "Permitted at all times",
    2: "Daytime only (07:00–19:00)",
    3: "Prohibited except local delivery",
}
TRUCK_STATUS = {
    "unmatched": "No matching truck regulation",
    "conflict": "Conflicting truck-regulation records",
}
CONDITIONS = {"Excellent", "Bon", "Moyen", "Mauvais", "Très mauvais"}


def read_geojson(path):
    raw = path.read_bytes()
    try:
        return json.loads(raw)
    except UnicodeDecodeError:
        # The municipal 2020 download contains Windows-1252 street names.
        return json.loads(raw.decode("cp1252"))


def normalize_ids(values):
    ids = pd.to_numeric(values, errors="raise")
    valid = ids.dropna()
    if not valid.mod(1).eq(0).all() or not valid.gt(0).all():
        raise ValueError("Expected positive integer segment IDs")
    return ids.astype("Int64")


def clean_pavement(source):
    clean = source.drop_duplicates().copy()
    clean["ID_TRC"] = normalize_ids(clean["ID_TRC"])
    clean["Indice_PCI"] = pd.to_numeric(clean["Indice_PCI"], errors="raise")
    if clean["ID_TRC"].isna().any() or not clean["ID_TRC"].is_unique:
        raise ValueError("Pavement source has missing IDs or non-identical duplicate IDs")
    if not clean["Indice_PCI"].between(0, 100).fillna(False).all():
        raise ValueError("Pavement source has missing or out-of-range PCI")
    if not clean["Etat_PCI"].isin(CONDITIONS).all():
        raise ValueError("Pavement source has missing or unknown condition labels")
    if not clean.geom_type.isin(["LineString", "MultiLineString"]).all() or not (
        clean.geometry.is_valid & ~clean.geometry.is_empty
    ).all():
        raise ValueError("Pavement source has invalid or missing line geometry")
    return clean


def truck_lookup():
    rows = read_geojson(DATA / "bdgeo_camion.geojson")["features"]
    records = pd.DataFrame(feature["properties"] for feature in rows)
    records["id_trc"] = normalize_ids(records["id_trc"])
    usable = records.dropna(subset=["id_trc", "cam_class"])
    if not usable["cam_class"].isin(TRUCK_LABELS).all():
        raise ValueError("Unexpected truck-regulation class")
    classes = defaultdict(set)
    for road_id, truck_class in usable[["id_trc", "cam_class"]].itertuples(index=False):
        classes[road_id].add(int(truck_class))
    return classes, {
        "source_rows": len(records),
        "rows_without_id": int(records["id_trc"].isna().sum()),
        "unique_ids": len(classes),
        "conflicting_ids": sum(len(values) > 1 for values in classes.values()),
    }


def match_surveys():
    source20 = read_geojson(DATA / "auscultation-chaussees-2020-arteriel.json")
    if source20["crs"]["properties"]["name"] != "urn:ogc:def:crs:OGC:1.3:CRS84":
        raise ValueError("Unexpected 2020 coordinate reference system")
    raw20 = gpd.GeoDataFrame.from_features(source20["features"], crs="OGC:CRS84")
    raw24 = gpd.read_file(DATA / "auscultation-chaussee-2024.gpkg")
    roads20 = clean_pavement(raw20).set_index("ID_TRC")
    roads24 = clean_pavement(raw24).set_index("ID_TRC").sort_index()
    common = roads24.index.intersection(roads20.index)
    lookup, truck_counts = truck_lookup()

    # Compare unsimplified line positions as a check on the ID join.
    distance = pd.Series(shapely.hausdorff_distance(
        roads20.loc[common].geometry.to_crs(32188).array,
        roads24.loc[common].geometry.to_crs(32188).array,
    ), index=common)
    roads = roads24[["Rue", "Arrondissement", "Indice_PCI", "Etat_PCI", "geometry"]].rename(
        columns={"Rue": "street", "Arrondissement": "borough",
                 "Indice_PCI": "pci_2024", "Etat_PCI": "condition_2024"}
    )
    # The left join preserves 2024-only roads for the snapshot.
    roads = roads.join(roads20[["Indice_PCI", "Etat_PCI"]].rename(
        columns={"Indice_PCI": "pci_2020", "Etat_PCI": "condition_2020"}
    ), validate="one_to_one")
    roads["pci_change"] = roads["pci_2024"] - roads["pci_2020"]
    roads["deterioration_magnitude"] = (-roads["pci_change"]).clip(lower=0)
    roads["change_category"] = pd.Series(pd.NA, index=roads.index, dtype="string")
    delta = roads["pci_change"]
    roads.loc[delta.abs().le(STABLE_BAND), "change_category"] = "Stable"
    roads.loc[delta.lt(-STABLE_BAND), "change_category"] = "Deteriorated"
    roads.loc[delta.gt(STABLE_BAND), "change_category"] = "Improved"

    # The published classes are retained because adjacent classes overlap on the PCI scale.
    class_rank = {name: rank for rank, name in enumerate(
        ["Très mauvais", "Mauvais", "Moyen", "Bon", "Excellent"]
    )}
    class_change = roads["condition_2024"].map(class_rank) - roads["condition_2020"].map(class_rank)
    roads["class_change"] = class_change.astype("Int64")
    classes = [lookup.get(road_id, set()) for road_id in roads.index]
    roads["truck_class"] = pd.array(
        [next(iter(values)) if len(values) == 1 else None for values in classes], dtype="Int64"
    )
    roads["truck_status"] = [
        "matched" if len(values) == 1 else "conflict" if values else "unmatched"
        for values in classes
    ]
    roads["truck_regulation"] = roads["truck_class"].map(TRUCK_LABELS).fillna(
        roads["truck_status"].map(TRUCK_STATUS)
    )
    counts = {
        "rows_2020": len(raw20), "rows_2024": len(raw24),
        "duplicates_2020": len(raw20) - len(roads20), "duplicates_2024": len(raw24) - len(roads24),
        "segments_2020": len(roads20), "segments_2024": len(roads24),
        "matched": len(common), "only_2020": len(roads20) - len(common),
        "only_2024": len(roads24) - len(common),
        "matched_truck_status": roads.loc[common, "truck_status"].value_counts().to_dict(),
    }
    alignment = {
        "median_m": float(distance.median()), "p95_m": float(distance.quantile(0.95)),
        "p99_m": float(distance.quantile(0.99)), "max_m": float(distance.max()),
        "over_20_m": int(distance.gt(20).sum()),
    }
    return roads, counts, truck_counts, alignment, distance


def describe(group):
    delta = group["pci_change"]
    q1, q3 = delta.quantile([0.25, 0.75])
    category = group["change_category"]
    return {
        "n": len(group),
        "mean_pci_2020": float(group["pci_2020"].mean()),
        "mean_pci_2024": float(group["pci_2024"].mean()),
        "mean_change": float(delta.mean()), "median_change": float(delta.median()),
        "sd_change": float(delta.std()), "q1_change": float(q1), "q3_change": float(q3),
        "iqr_change": float(q3 - q1),
        "pct_deteriorated": float(category.eq("Deteriorated").mean() * 100),
        "pct_stable": float(category.eq("Stable").mean() * 100),
        "pct_improved": float(category.eq("Improved").mean() * 100),
        "pct_substantially_improved": float(group["likely_intervention"].mean() * 100),
    }


def compare_classes(roads):
    groups = {key: roads.loc[roads["truck_class"].eq(key), "pci_change"] for key in TRUCK_LABELS}
    h, p = kruskal(*groups.values())
    n = sum(map(len, groups.values()))
    k = len(groups)
    result = {
        "method": "Kruskal–Wallis H", "h": float(h), "df": k - 1, "p": float(p),
        "n_by_class": {key: len(group) for key, group in groups.items()},
        "eta_squared_h": float(max(0, (h - k + 1) / (n - k))), "pairs": [],
    }
    if p >= ALPHA:
        return result

    # Pairwise tests use asymptotic, tie-corrected ranks and Holm adjustment per scenario.
    pairs = []
    for a, b in combinations(groups, 2):
        u, raw_p = mannwhitneyu(groups[a], groups[b], alternative="two-sided", method="asymptotic")
        pairs.append({
            "class_a": a, "class_b": b, "u": float(u), "p_raw": float(raw_p),
            "rank_biserial": float(2 * u / (len(groups[a]) * len(groups[b])) - 1),
        })
    monotonic_p = 0
    for i, pair in enumerate(sorted(pairs, key=lambda row: row["p_raw"])):
        monotonic_p = max(monotonic_p, pair["p_raw"] * (len(pairs) - i))
        pair["p_holm"] = min(1.0, monotonic_p)
    result["pairs"] = pairs
    return result


def analyze(roads, distance):
    matched = roads.loc[roads["pci_change"].notna()].copy()
    delta = matched["pci_change"]
    q1, q3 = delta.quantile([0.25, 0.75])
    iqr = q3 - q1
    fence = q3 + 1.5 * iqr
    matched["likely_intervention"] = delta.gt(fence)
    roads["likely_intervention"] = matched["likely_intervention"].reindex(roads.index).astype("boolean")

    scenarios = {}
    csv_rows = []
    for name, subset in {
        "all": matched,
        "excluded": matched.loc[~matched["likely_intervention"]],
    }.items():
        groups = {"all": describe(subset)}
        for key in TRUCK_LABELS:
            groups[str(key)] = describe(subset.loc[subset["truck_class"].eq(key)])
        for status in TRUCK_STATUS:
            sample = subset.loc[subset["truck_status"].eq(status)]
            if len(sample):
                groups[status] = describe(sample)
        scenarios[name] = {"groups": groups, "test": compare_classes(subset)}
        csv_rows.extend({"scenario": name, "truck_group": key, **stats} for key, stats in groups.items())

    sensitivity = []
    for multiplier in (1.25, 1.75):
        threshold = q3 + multiplier * iqr
        included = matched.loc[delta.le(threshold)]
        sensitivity.append({
            "iqr_multiplier": multiplier, "fence": float(threshold), "excluded": len(matched) - len(included),
            "median_by_class": {key: float(included.loc[included["truck_class"].eq(key), "pci_change"].median())
                                for key in TRUCK_LABELS},
            "test": compare_classes(included),
        })
    aligned = matched.loc[distance.le(20)]
    aligned_excluded = aligned.loc[~aligned["likely_intervention"]]
    sensitivity_alignment = {
        "all": compare_classes(aligned), "excluded": compare_classes(aligned_excluded),
    }
    return {
        "stable_band": STABLE_BAND, "alpha": ALPHA,
        "distribution": {
            "min": float(delta.min()), "q1": float(q1), "median": float(delta.median()),
            "q3": float(q3), "p90": float(delta.quantile(0.9)),
            "p95": float(delta.quantile(0.95)), "max": float(delta.max()),
        },
        "intervention": {"fence": float(fence), "iqr_multiplier": 1.5, "flagged": int(delta.gt(fence).sum())},
        "scenarios": scenarios, "sensitivity": sensitivity, "sensitivity_alignment": sensitivity_alignment,
    }, csv_rows


def write_outputs(roads, results, csv_rows):
    web = roads.reset_index().to_crs(32188)
    # Simplifying in metres reduces the download while keeping finer detail than A3.
    web.geometry = web.geometry.simplify(2, preserve_topology=True)
    web = web.to_crs(4326)
    web.geometry = shapely.set_precision(web.geometry.array, 0.000001, mode="pointwise")
    if web.geometry.is_empty.any() or not web.geometry.is_valid.all():
        raise ValueError("Coordinate rounding produced an invalid geometry")
    west, south, east, north = web.total_bounds
    if not (-74.1 <= west <= east <= -73.4 and 45.3 <= south <= north <= 45.8):
        raise ValueError("Unexpected Montréal map extent")
    def round_line(line):
        return [[round(lon, 6), round(lat, 6)] for lon, lat in line]

    with (DATA / "pavement_change.geojson").open("w", encoding="utf-8", newline="\n") as out:
        out.write('{"type":"FeatureCollection","features":[\n')
        for index, feature in enumerate(web.iterfeatures(na="null", drop_id=True)):
            geometry = feature["geometry"]
            coordinates = geometry["coordinates"]
            geometry["coordinates"] = (
                round_line(coordinates) if geometry["type"] == "LineString"
                else [round_line(line) for line in coordinates]
            )
            if index:
                out.write(",\n")
            out.write(json.dumps(feature, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
        out.write("\n]}\n")
    (DATA / "pavement_analysis.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )
    pd.DataFrame(csv_rows).to_csv(DATA / "truck_change_summary.csv", index=False, float_format="%.6f", lineterminator="\n")


def main():
    roads, counts, trucks, alignment, distance = match_surveys()
    results, csv_rows = analyze(roads, distance)
    results = {"matching": counts, "truck_source": trucks, "geometry_check": alignment, **results}
    write_outputs(roads, results, csv_rows)
    print(json.dumps({"matching": counts, "intervention": results["intervention"]}, indent=2))


if __name__ == "__main__":
    main()
