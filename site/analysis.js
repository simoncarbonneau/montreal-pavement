"use strict";

const shortClassLabels = {
  1: "Always permitted",
  2: "Daytime only",
  3: "Local delivery only",
  unmatched: "No matching rule",
  conflict: "Conflicting rules"
};

function renderChangeChart(container, roads) {
  container.replaceChildren();
  if (!roads.length) {
    container.textContent = "No matched survey pairs under these filters.";
    return;
  }

  const categories = ["Deteriorated", "Stable", "Improved"];
  const groups = new Map();
  for (const road of roads) {
    const key = truckKey(road);
    if (!groups.has(key)) groups.set(key, { changes: [], counts: [0, 0, 0] });
    const group = groups.get(key);
    group.changes.push(road.pci_change);
    group.counts[categories.indexOf(road.change_category)] += 1;
  }

  const legend = document.createElement("ul");
  legend.className = "chart-legend";
  for (const label of categories) {
    const item = document.createElement("li");
    const mark = document.createElement("span");
    mark.className = "chart-swatch " + label.toLowerCase();
    item.append(mark, label);
    legend.append(item);
  }

  // The labels below each stacked bar expose the same values to keyboard and screen-reader users.
  const rows = document.createElement("ul");
  rows.className = "chart-rows";
  for (const [key, label] of Object.entries(shortClassLabels)) {
    const group = groups.get(key);
    if (!group) continue;
    const n = group.changes.length;
    const row = document.createElement("li");
    const heading = document.createElement("div");
    heading.className = "bar-label";
    const title = document.createElement("strong");
    title.textContent = label;
    const sample = document.createElement("span");
    const med = median(group.changes);
    sample.textContent = number.format(n) + " segments · median " + signed(med, Number.isInteger(med) ? 0 : 1) + " PCI";
    heading.append(title, sample);

    const bar = document.createElement("div");
    bar.className = "chart-bar";
    bar.setAttribute("aria-hidden", "true");
    const values = document.createElement("div");
    values.className = "chart-values";
    categories.forEach((category, index) => {
      const fraction = 100 * group.counts[index] / n;
      const part = document.createElement("span");
      part.className = category.toLowerCase();
      part.style.flexBasis = fraction + "%";
      bar.append(part);
      const value = document.createElement("span");
      value.textContent = category + " " + fraction.toFixed(1) + "%";
      values.append(value);
    });
    row.append(heading, bar, values);
    rows.append(row);
  }
  container.append(legend, rows);
}

function pValue(p) {
  return p < 0.001 ? p.toExponential(2).replace("e-", "e−") : p.toFixed(4);
}

function renderStudyResults(results) {
  const { matching, intervention, scenarios } = results;
  const all = scenarios.all.groups;
  const excluded = scenarios.excluded.groups;
  const classIds = Object.keys(scenarios.all.test.n_by_class);
  const lowest = classIds.reduce((a, b) => all[a].median_change <= all[b].median_change ? a : b);
  const span = (groups) => {
    const values = classIds.map((key) => groups[key].median_change);
    return Math.max(...values) - Math.min(...values);
  };

  const overview = document.createElement("p");
  overview.textContent = number.format(matching.matched) + " matched roads had a median change of " +
    signed(all.all.median_change) + " PCI points. " + all.all.pct_deteriorated.toFixed(1) + "% deteriorated.";
  const interpretation = document.createElement("p");
  const allSpan = span(all);
  const excludedSpan = span(excluded);
  const spanText = allSpan === excludedSpan ?
    allSpan + " PCI points apart both before and after excluding " :
    allSpan + " PCI points apart before exclusion and " + excludedSpan + " after excluding ";
  interpretation.textContent = shortClassLabels[lowest] + " had the largest median decline in the full comparison. " +
    "The class medians were " + spanText + number.format(intervention.flagged) + " substantially improved roads.";
  $("comparison-summary").replaceChildren(overview, interpretation);

  const table = document.createElement("table");
  table.className = "results-table";
  const tableHead = table.createTHead().insertRow();
  for (const label of ["Truck rule", "All paired roads", "Improvements excluded"]) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    tableHead.append(cell);
  }
  const body = table.createTBody();
  for (const key of classIds) {
    const row = body.insertRow();
    const label = document.createElement("th");
    label.scope = "row";
    label.textContent = shortClassLabels[key];
    row.append(label);
    for (const groups of [all, excluded]) {
      const cell = row.insertCell();
      const estimate = document.createElement("strong");
      estimate.textContent = signed(groups[key].median_change) + " PCI";
      const n = document.createElement("div");
      n.textContent = "n = " + number.format(groups[key].n);
      cell.append(estimate, n);
    }
  }

  const details = document.createElement("details");
  details.className = "test-details";
  const heading = document.createElement("summary");
  heading.textContent = "Statistical tests";
  details.append(heading);
  for (const [label, { test }] of [["All paired roads", scenarios.all], ["Improvements excluded", scenarios.excluded]]) {
    const result = document.createElement("p");
    result.textContent = label + " · Kruskal–Wallis H(" + test.df + ") = " + test.h.toFixed(2) +
      ", p = " + pValue(test.p) + ", rank η² = " + test.eta_squared_h.toFixed(4);
    details.append(result);
    if (!test.pairs.length) continue;
    const pairs = document.createElement("p");
    pairs.textContent = "Holm-adjusted pairwise p-values · " + test.pairs.map((pair) =>
      pair.class_a + " vs " + pair.class_b + " " + pValue(pair.p_holm)).join(" · ");
    details.append(pairs);
  }
  const caveat = document.createElement("p");
  caveat.textContent = "The rank effects are small. Nearby segments can share pavement conditions, so treat p-values as exploratory.";
  details.append(caveat);
  $("citywide-results").replaceChildren(table, details);
  $("method-intervention").textContent = "The upper outlier fence is the third quartile plus 1.5 times the interquartile range. " +
    "It flags increases above +" + intervention.fence + " PCI points in these data. " +
    "We compare results with all matched roads and with the " + number.format(intervention.flagged) + " flagged roads excluded.";
  $("method-matching").textContent = number.format(matching.segments_2020) + " distinct segments in 2020 and " +
    number.format(matching.segments_2024) + " in 2024 yielded " + number.format(matching.matched) + " survey pairs. " +
    number.format(matching.only_2020) + " appear only in 2020 and " + number.format(matching.only_2024) +
    " only in 2024. The snapshot includes every 2024 segment. The rank tests use the published categories and omit " +
    number.format(matching.matched - matching.matched_truck_status.matched) + " survey pairs without an unambiguous truck rule.";
}
