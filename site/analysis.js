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

function renderMedianChart(classIds, all, excluded) {
  const series = [
    { key: "all", label: "All matched segments", groups: all },
    { key: "excluded", label: "Large improvements excluded", groups: excluded }
  ];
  const values = series.flatMap(({ groups }) => classIds.map((id) => groups[id].median_change));
  const lower = Math.floor(Math.min(0, ...values) / 5) * 5;
  const upper = Math.ceil(Math.max(0, ...values) / 5) * 5;
  const range = upper - lower || 5;
  const position = (value) => 100 * (value - lower) / range;
  const axisEnd = lower + range;

  const legend = document.createElement("ul");
  legend.className = "chart-legend";
  for (const item of series) {
    const entry = document.createElement("li");
    const mark = document.createElement("span");
    mark.className = "chart-swatch median-" + item.key;
    entry.append(mark, item.label);
    legend.append(entry);
  }

  const rows = document.createElement("ul");
  rows.className = "median-rows";
  rows.style.setProperty("--zero", position(0) + "%");
  for (const id of classIds) {
    const row = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = shortClassLabels[id];
    row.append(title);
    for (const { key, label, groups } of series) {
      const value = groups[id].median_change;
      const item = document.createElement("div");
      item.className = "median-series";
      const track = document.createElement("span");
      track.className = "median-track";
      track.setAttribute("aria-hidden", "true");
      const bar = document.createElement("span");
      bar.className = "median-bar median-" + key;
      bar.style.left = position(Math.min(0, value)) + "%";
      bar.style.width = Math.abs(position(value) - position(0)) + "%";
      track.append(bar);
      const labelText = document.createElement("span");
      labelText.className = "sr-only";
      labelText.textContent = label + " ";
      const score = document.createElement("span");
      score.className = "median-value";
      score.append(labelText, signed(value, Number.isInteger(value) ? 0 : 1));
      item.append(track, score);
      row.append(item);
    }
    rows.append(row);
  }

  const axis = document.createElement("div");
  axis.className = "median-axis";
  axis.setAttribute("aria-hidden", "true");
  const step = 5 * Math.max(1, Math.ceil(range / 25));
  const ticks = new Set([lower, 0, axisEnd]);
  for (let value = lower + step; value < axisEnd; value += step) ticks.add(value);
  for (const value of [...ticks].sort((a, b) => a - b)) {
    const tick = document.createElement("span");
    tick.style.left = position(value) + "%";
    tick.textContent = signed(value);
    axis.append(tick);
  }
  $("median-chart").replaceChildren(legend, rows, axis);
}

function renderStudyResults(results) {
  const { matching, intervention, scenarios } = results;
  const all = scenarios.all.groups;
  const excluded = scenarios.excluded.groups;
  const classIds = Object.keys(scenarios.all.test.n_by_class);
  const lowest = (groups) => classIds.reduce((a, b) => groups[a].median_change <= groups[b].median_change ? a : b);
  const span = (groups) => {
    const values = classIds.map((key) => groups[key].median_change);
    return Math.max(...values) - Math.min(...values);
  };

  const conclusion = document.createElement("p");
  const heading = document.createElement("strong");
  heading.textContent = classIds.every((id) => all[id].median_change < 0) ?
    "Median pavement condition declined in all three truck-regulation classes. " :
    "Median pavement change varied across truck-regulation classes. ";
  const allSpan = span(all);
  const excludedSpan = span(excluded);
  const spanText = allSpan === excludedSpan ?
    allSpan + " PCI points apart in both comparisons" :
    allSpan + " PCI points apart before exclusion and " + excludedSpan + " after";
  conclusion.append(heading, "Roads in the “" + shortClassLabels[lowest(all)] +
    "” class had the largest median decline" + (lowest(all) === lowest(excluded) ?
    " even after excluding " + number.format(intervention.flagged) + " large improvements" : "") +
    ". The class medians were " + spanText + ".");
  const interpretation = document.createElement("p");
  interpretation.textContent = "The unadjusted segment-level comparison shows a small descriptive association between truck-regulation category and pavement deterioration. " +
    "The comparison cannot establish that truck regulations or truck traffic caused the decline.";
  $("comparison-summary").replaceChildren(conclusion, interpretation);
  renderMedianChart(classIds, all, excluded);

  const details = $("citywide-tests");
  const caveat = document.createElement("p");
  caveat.textContent = "The differences were statistically detectable and the rank effect sizes were small. " +
    "Starting pavement condition in 2020 differed somewhat across truck-regulation groups and may contribute to the observed differences in change. " +
    "Nearby segments can share pavement and maintenance conditions, so treat these p-values as exploratory.";
  details.replaceChildren(caveat);
  for (const [label, { test }] of [["All matched segments", scenarios.all], ["Large improvements excluded", scenarios.excluded]]) {
    const section = document.createElement("h4");
    section.textContent = label;
    const result = document.createElement("p");
    result.textContent = "Kruskal–Wallis H(" + test.df + ") = " + test.h.toFixed(2) +
      ", p = " + pValue(test.p) + ", rank η² = " + test.eta_squared_h.toFixed(4);
    const sizes = document.createElement("p");
    const total = Object.values(test.n_by_class).reduce((sum, n) => sum + n, 0);
    sizes.textContent = number.format(total) + " segments tested · " + classIds.map((id) =>
      id + " " + shortClassLabels[id] + " " + number.format(test.n_by_class[id])).join(" · ");
    details.append(section, result, sizes);
    if (!test.pairs.length) continue;
    const pairs = document.createElement("p");
    pairs.textContent = "Holm-adjusted Mann–Whitney p-values by class · " + test.pairs.map((pair) =>
      pair.class_a + " vs " + pair.class_b + " " + pValue(pair.p_holm)).join(" · ");
    details.append(pairs);
  }
  $("method-intervention").textContent = "The upper outlier fence is the third quartile plus 1.5 times the interquartile range. " +
    "It flags gains above +" + intervention.fence + " PCI points. These gains may indicate roadwork. The data cannot confirm renovations. " +
    "We compare results with all matched roads and with the " + number.format(intervention.flagged) + " flagged roads excluded.";
  $("method-matching").textContent = number.format(matching.segments_2020) + " distinct segments in 2020 and " +
    number.format(matching.segments_2024) + " in 2024 yielded " + number.format(matching.matched) + " survey pairs. " +
    number.format(matching.only_2020) + " appear only in 2020 and " + number.format(matching.only_2024) +
    " only in 2024. The snapshot includes every 2024 segment. The rank tests use the published categories and omit " +
    number.format(matching.matched - matching.matched_truck_status.matched) + " survey pairs without an unambiguous truck rule.";
}
