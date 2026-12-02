"use strict";

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("en-CA");
const signed = (value, digits = 0) => {
  if (value === null || !Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(digits));
  return (rounded > 0 ? "+" : rounded < 0 ? "−" : "") + Math.abs(rounded).toFixed(digits);
};

const conditions = [
  { key: "Excellent", label: "Excellent", color: "#1a8752" },
  { key: "Bon", label: "Good", color: "#69a531" },
  { key: "Moyen", label: "Fair", color: "#c78e0b" },
  { key: "Mauvais", label: "Poor", color: "#e46b2a" },
  { key: "Très mauvais", label: "Very poor", color: "#a72938" }
];
const conditionByKey = new Map(conditions.map((item, index) => [item.key, { ...item, index }]));
const truckStyles = [
  { key: "1", label: "Always permitted", color: "#26715b" },
  { key: "2", label: "Daytime only", color: "#a05a14", dash: true },
  { key: "3", label: "Local delivery only", color: "#614a97" },
  { key: "unmatched", label: "No matching regulation", color: "#45525b", weight: 2.5, dash: true },
  { key: "conflict", label: "Conflicting records", color: "#863a53", dash: true }
];
const flaggedStyle = { label: "Flagged segment", color: "#08796a", weight: 4 };
const roadDashLength = 4;

const modeButtons = [...document.querySelectorAll("[data-mode]")];
const truckFilter = $("truck-filter");
const boroughFilter = $("borough-filter");
const changeFilter = $("change-filter");
const excludeFilter = $("exclude-filter");
const searchInput = $("search-input");
const conditionInputs = [];
let mode = "change";
let features = [];
let featuresById = new Map();
let metadata;
let plot;
let selectedRoad;

for (const button of document.querySelectorAll("[data-dialog]")) {
  button.addEventListener("click", () => $(button.dataset.dialog).showModal());
}
for (const drawer of document.querySelectorAll("dialog")) {
  drawer.querySelector("[data-close]").addEventListener("click", () => drawer.close());
  drawer.addEventListener("click", (event) => {
    if (event.target !== drawer) return;
    const bounds = drawer.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) drawer.close();
  });
}

function createConditionFilters() {
  for (const condition of conditions) {
    const field = document.createElement("label");
    field.className = "check-field";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = true;
    input.value = condition.key;
    input.addEventListener("change", updateMap);
    field.append(input, condition.label);
    $("condition-filters").append(field);
    conditionInputs.push(input);
  }
}
createConditionFilters();

const historyPanel = createRecentRoadHistory($("history-content"), (item) => {
  $("history").close();
  goToRoad(item);
});

function showMessage(message) {
  $("map-message").textContent = message;
  $("map-message").hidden = !message;
}

function truckKey(road) {
  return road.truck_class === null ? road.truck_status : String(road.truck_class);
}

function changeKey(value) {
  const band = metadata.stable_band;
  if (value <= -20) return 0;
  if (value < -band) return 1;
  if (value <= band) return 2;
  return value < 20 ? 3 : 4;
}

function median(values) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return (values[middle] + values[Math.floor((values.length - 1) / 2)]) / 2;
}

function setMode(value) {
  mode = value;
  for (const button of modeButtons) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  const flaggedView = mode === "improvements";
  changeFilter.disabled = flaggedView;
  excludeFilter.disabled = flaggedView;
  $("improvements-filter-note").hidden = !flaggedView;
}

function filtersForView(view) {
  const selectedConditions = new Set(conditionInputs.filter((input) => input.checked).map((input) => input.value));
  const truck = truckFilter.value;
  const borough = boroughFilter.value;
  const change = changeFilter.value;
  return (road) =>
    (truck === "all" || truckKey(road) === truck) &&
    (borough === "all" || road.borough === borough) &&
    selectedConditions.has(road.condition_2024) &&
    (view === "improvements" || (
      (change === "all" || road.change_category === change) &&
      (!excludeFilter.checked || road.likely_intervention !== true)
    ));
}

function belongsInMode(road) {
  if (mode === "improvements") return road.likely_intervention === true;
  if (mode === "change") return road.pci_change !== null;
  return true;
}

function clearFilters() {
  truckFilter.value = boroughFilter.value = changeFilter.value = "all";
  excludeFilter.checked = false;
  for (const input of conditionInputs) input.checked = true;
}

function updateFilterChips() {
  const container = $("active-filters");
  const chips = [];
  function add(label, clear, paused = false) {
    const index = chips.length;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.textContent = label + (paused ? " (paused)" : "");
    chip.setAttribute("aria-label", "Clear filter: " + chip.textContent);
    if (paused) chip.classList.add("paused");
    const mark = document.createElement("span");
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "×";
    chip.append(mark);
    chip.addEventListener("click", () => {
      clear();
      updateMap();
      const next = container.children[Math.min(index, container.children.length - 1)];
      (next || document.querySelector('[data-dialog="filters"]')).focus();
    });
    chips.push(chip);
  }
  if (truckFilter.value !== "all") {
    add(truckFilter.selectedOptions[0].textContent, () => { truckFilter.value = "all"; });
  }
  if (boroughFilter.value !== "all") {
    add(boroughFilter.value, () => { boroughFilter.value = "all"; });
  }
  if (changeFilter.value !== "all") {
    add(changeFilter.value, () => { changeFilter.value = "all"; }, changeFilter.disabled);
  }
  if (excludeFilter.checked) {
    add("Large improvements excluded", () => { excludeFilter.checked = false; }, excludeFilter.disabled);
  }
  const hiddenConditions = conditionInputs.filter((input) => !input.checked);
  if (hiddenConditions.length) {
    const labels = hiddenConditions.map((input) => conditionByKey.get(input.value).label);
    add("Hidden: " + labels.join(", "), () => {
      for (const input of hiddenConditions) input.checked = true;
    });
  }
  container.replaceChildren(...chips);
  container.hidden = !chips.length;
}

function roadWidthIncrease(zoom) {
  if (zoom >= 16) return 2;
  if (zoom >= 13) return 1;
  return 0;
}

function updateLegend() {
  const topics = {
    change: ["PCI change", plot.changeStyles, "2024 minus 2020, in PCI points"],
    snapshot: ["2024 pavement condition", conditions, ""],
    improvements: ["Large improvements", [flaggedStyle], "Above +" + metadata.intervention.fence + " PCI points"],
    truck: ["Truck regulations", truckStyles.filter((item) => item.key !== "conflict" ||
      !$("truck-filter").querySelector('[value="conflict"]').hidden), ""]
  };
  const [title, legend, note] = topics[mode];
  $("legend-title").textContent = title;
  $("legend-note").textContent = note;
  $("legend-note").hidden = !note;
  const extraWidth = roadWidthIncrease(plot.map.getZoom());
  $("legend-items").replaceChildren(...legend.map((item) => {
    const li = document.createElement("li");
    const mark = document.createElement("span");
    mark.className = item.dash ? "line-key dashed" : "line-key";
    mark.style.setProperty("--swatch", item.color);
    mark.style.setProperty("--weight", ((item.weight || 3.5) + extraWidth) + "px");
    if (item.dash) mark.style.setProperty("--dash", roadDashLength + "px");
    li.append(mark, item.label);
    return li;
  }));
}

function updateSummary(shown, eligible) {
  const count = shown.length;
  const percent = (n, total = count) => total ? (100 * n / total).toFixed(1) + "%" : "—";
  const mean = (value) => count ? (value / count).toFixed(1) : "—";
  $("road-count").textContent = number.format(count);
  $("label-count").textContent = {
    change: "Matched segments shown",
    snapshot: "Segments shown",
    improvements: "Flagged segments shown",
    truck: "Segments shown"
  }[mode];
  if (mode === "change" || mode === "improvements") {
    const flaggedView = mode === "improvements";
    const values = shown.map(({ properties }) => properties.pci_change);
    $("label-one").textContent = flaggedView ? "Median PCI improvement" : "Median PCI change";
    const med = median(values);
    $("metric-one").textContent = signed(med, Number.isInteger(med) ? 0 : 1);
    $("label-two").textContent = flaggedView ? "Share of matched segments flagged" : "Share deteriorated";
    $("metric-two").textContent = flaggedView ?
      percent(count, eligible.filter(({ properties }) => properties.pci_change !== null).length) :
      percent(shown.filter(({ properties }) => properties.change_category === "Deteriorated").length);
  } else if (mode === "truck") {
    const classified = shown.filter(({ properties }) => properties.truck_class !== null).length;
    $("label-one").textContent = "With a truck class";
    $("metric-one").textContent = number.format(classified);
    $("label-two").textContent = "Without a truck class";
    $("metric-two").textContent = number.format(count - classified);
  } else {
    $("label-one").textContent = "Mean 2024 PCI";
    $("metric-one").textContent = mean(shown.reduce((sum, { properties }) => sum + properties.pci_2024, 0));
    $("label-two").textContent = "Poor / very poor";
    $("metric-two").textContent = percent(shown.filter(({ properties }) => conditionByKey.get(properties.condition_2024).index >= 3).length);
  }
}

function updateMap() {
  if (!plot) return;
  const matches = filtersForView(mode);
  const eligible = features.filter(({ properties }) => matches(properties));
  const shown = eligible.filter(({ properties }) => belongsInMode(properties));
  plot.draw(shown);
  refreshSelectedRoad();
  updateFilterChips();
  updateLegend();
  updateSummary(shown, eligible);
  showMessage(shown.length ? "" : "No roads match these filters.");
  if ($("findings").open) updateChart();
}

function updateChart() {
  if (!metadata) return;
  const matches = filtersForView(mode);
  renderChangeChart($("change-chart"), features.filter(({ properties }) =>
    properties.pci_change !== null && matches(properties)
  ).map(({ properties }) => properties));
}

function normalizeSearch(text) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en-CA");
}

function searchRoads() {
  const query = normalizeSearch(searchInput.value.trim());
  const output = $("search-results");
  output.replaceChildren();
  if (query.length < 2) {
    $("search-note").textContent = "Enter at least two characters.";
    return;
  }
  const matching = /^\d+$/.test(query) ?
    features.filter(({ properties }) => String(properties.ID_TRC).startsWith(query)) :
    features.filter(({ properties }) => normalizeSearch(properties.street).includes(query));
  $("search-note").textContent = matching.length > 8 ? "Showing 8 of " + number.format(matching.length) + " segments. Narrow your search by segment ID." :
    matching.length ? number.format(matching.length) + (matching.length === 1 ? " matching segment." : " matching segments.") :
    "No matching street names or segment IDs.";
  for (const { properties: road } of matching.slice(0, 8)) {
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const title = document.createElement("strong");
    title.textContent = road.street;
    const details = document.createElement("span");
    details.textContent = road.borough + " · ID " + road.ID_TRC;
    button.append(title, details);
    button.addEventListener("click", () => {
      $("filters").close();
      goToRoad({ id: road.ID_TRC });
    });
    row.append(button);
    output.append(row);
  }
}

function popupContent(road) {
  const article = document.createElement("article");
  article.className = "road-popup";
  const heading = document.createElement("h3");
  heading.textContent = road.street;
  const place = document.createElement("div");
  place.className = "popup-place";
  place.textContent = road.borough + " · ID " + road.ID_TRC;
  article.append(heading, place);
  const truck = document.createElement("p");
  truck.className = mode === "truck" ? "popup-primary" : "popup-truck";
  truck.textContent = "Truck regulation · " + road.truck_regulation;
  if (mode === "truck") article.append(truck);

  const change = document.createElement("p");
  const changeFirst = mode === "change" || mode === "improvements";
  if (changeFirst) change.className = "popup-primary";
  const hasChange = road.pci_change !== null;
  if (hasChange) {
    change.textContent = signed(road.pci_change) + " PCI points · " +
      (mode === "improvements" ? "Large improvement" : road.change_category);
  }
  if (hasChange && changeFirst) article.append(change);

  const values = document.createElement("dl");
  for (const year of mode === "snapshot" ? [2024, 2020] : [2020, 2024]) {
    const label = document.createElement("dt");
    label.textContent = year;
    const score = document.createElement("dd");
    const value = road["pci_" + year];
    if (mode === "snapshot" && year === 2024) score.className = "popup-primary";
    score.textContent = value === null ? "No survey match" :
      "PCI " + value + " · " + conditionByKey.get(road["condition_" + year]).label;
    values.append(label, score);
  }
  article.append(values);
  if (hasChange) {
    if (!changeFirst) article.append(change);
    const flag = document.createElement("p");
    flag.textContent = road.likely_intervention ?
      (mode === "improvements" ? "Possible roadwork" : "Large improvement · possible roadwork") :
      "Large improvement · No";
    article.append(flag);
  }
  if (mode !== "truck") article.append(truck);
  return article;
}

function closeRoad() {
  if (selectedRoad) plot.map.closePopup(selectedRoad.popup);
}

function refreshSelectedRoad() {
  if (!selectedRoad) return;
  const { id, popup, highlight } = selectedRoad;
  if (!plot.visibleLayers.has(id)) {
    closeRoad();
    return;
  }
  highlight.bringToFront();
  if (selectedRoad.mode !== mode) {
    // Keep the same Leaflet popup and anchor without panning the map again.
    popup.options.autoPan = false;
    popup.setContent(popupContent(featuresById.get(id).properties));
    popup.options.autoPan = true;
    selectedRoad.mode = mode;
  }
}

function openRoad(feature, location, focus = false) {
  closeRoad();
  const road = feature.properties;
  const popup = L.popup({
    maxWidth: Math.min(278, plot.map.getSize().x - 54),
    maxHeight: Math.max(120, plot.map.getSize().y - 90),
    autoPanPadding: [18, 18]
  }).setLatLng(location).setContent(popupContent(road)).openOn(plot.map);
  const highlight = L.geoJSON(feature, {
    interactive: false,
    style: {
      renderer: plot.renderer,
      color: "#142e32",
      weight: 6 + roadWidthIncrease(plot.map.getZoom()),
      opacity: 0.95
    }
  }).addTo(plot.map);
  selectedRoad = { id: String(road.ID_TRC), popup, highlight, mode };
  popup.on("remove", () => {
    plot.map.removeLayer(highlight);
    selectedRoad = null;
  });
  historyPanel.add(road, location);
  if (focus) popup.getElement().querySelector(".leaflet-popup-close-button").focus({ preventScroll: true });
}

function goToRoad(item) {
  if (!plot) return;
  const feature = featuresById.get(String(item.id));
  if (!feature) {
    if (Number.isFinite(item.lat) && Number.isFinite(item.lng)) {
      plot.map.setView([item.lat, item.lng], Math.max(plot.map.getZoom(), 15));
      showMessage("This saved location is outside the 2024 dataset.");
    }
    return;
  }
  const id = String(item.id);
  if (!plot.visibleLayers.has(id)) {
    if (!belongsInMode(feature.properties)) setMode(feature.properties.pci_change === null ? "snapshot" : "change");
    if (!filtersForView(mode)(feature.properties)) clearFilters();
    updateMap();
  }
  const location = plot.visibleLayers.get(id).getCenter();
  plot.map.setView(location, Math.max(plot.map.getZoom(), 16), { animate: false });
  openRoad(feature, location, true);
}

function createBasemap() {
  const map = L.map("map", { zoomControl: false, preferCanvas: true, fadeAnimation: false })
    .setView([45.53, -73.65], 11);
  L.control.zoom({ position: "topright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  new ResizeObserver(() => map.invalidateSize({ animate: false })).observe(map.getContainer());
  return map;
}

function addRoadLayers(map) {
  // One Canvas renderer keeps every pavement class in the same hit-testing pass.
  const renderer = L.canvas({ tolerance: 8 });
  const band = metadata.stable_band;
  let extraWidth = roadWidthIncrease(map.getZoom());
  const changeStyles = [
    { label: "≤ −20 · Deteriorated", color: "#a43c22", weight: 4 },
    { label: "−19 to −" + (band + 1), color: "#d7824d", weight: 3 },
    { label: "±" + band + " · Stable", color: "#454e56", weight: 2, dash: true },
    { label: "+" + (band + 1) + " to +19", color: "#46a7a0", weight: 3 },
    { label: "≥ +20 · Improved", color: "#006b66", weight: 4 }
  ];
  const truckByKey = new Map(truckStyles.map((item) => [item.key, item]));
  const visibleLayers = new Map();
  const layer = L.geoJSON(null, {
    style: ({ properties: road }) => {
      const item = {
        change: () => changeStyles[changeKey(road.pci_change)],
        snapshot: () => conditionByKey.get(road.condition_2024),
        improvements: () => flaggedStyle,
        truck: () => truckByKey.get(truckKey(road))
      }[mode]();
      return {
        renderer,
        color: item.color,
        weight: (item.weight || 3.5) + extraWidth,
        opacity: 0.88,
        // Square ends keep the dash gaps visible even on the thicker strokes.
        lineCap: item.dash ? "butt" : "round",
        dashArray: item.dash ? roadDashLength + " " + roadDashLength : null
      };
    },
    onEachFeature: (feature, roadLayer) => {
      visibleLayers.set(String(feature.properties.ID_TRC), roadLayer);
      roadLayer.on("click", (event) => openRoad(feature, event.latlng));
    }
  }).addTo(map);

  map.on("zoomend", () => {
    const nextWidth = roadWidthIncrease(map.getZoom());
    const difference = nextWidth - extraWidth;
    if (!difference) return;
    extraWidth = nextWidth;
    // Update existing Canvas paths only when crossing a width threshold.
    for (const road of visibleLayers.values()) {
      road.setStyle({ weight: road.options.weight + difference });
    }
    if (selectedRoad) selectedRoad.highlight.setStyle({ weight: 6 + extraWidth });
    updateLegend();
  });

  const draw = (shown) => {
    const order = ({ properties: road }) => {
      if (mode === "snapshot") return conditionByKey.get(road.condition_2024).index;
      if (mode === "change") return Math.abs(changeKey(road.pci_change) - 2);
      if (mode === "truck") return Number(road.truck_class !== null);
      return 0;
    };
    layer.clearLayers();
    visibleLayers.clear();
    layer.addData(shown.sort((a, b) => order(a) - order(b)));
  };
  return { map, renderer, changeStyles, draw, layer, visibleLayers };
}

async function loadJson(file) {
  const response = await fetch("../data/" + file);
  if (!response.ok) throw Error("HTTP " + response.status + " loading " + file);
  return response.json();
}

async function init() {
  if (typeof L === "undefined") throw Error("Leaflet could not load");
  const map = createBasemap();
  const [data, results] = await Promise.all([loadJson("pavement_change.geojson"), loadJson("pavement_analysis.json")]);
  metadata = results;
  features = data.features;
  featuresById = new Map(features.map((feature) => [String(feature.properties.ID_TRC), feature]));
  historyPanel.updateRoads(featuresById);
  const boroughs = [...new Set(features.map(({ properties }) => properties.borough))]
    .sort((a, b) => a.localeCompare(b, "fr-CA"));
  for (const borough of boroughs) boroughFilter.add(new Option(borough, borough));
  truckFilter.querySelector('[value="conflict"]').hidden =
    !features.some(({ properties }) => properties.truck_status === "conflict");

  renderStudyResults(results);
  plot = addRoadLayers(map);
  updateMap();
  map.invalidateSize({ animate: false });
  map.fitBounds(plot.layer.getBounds(), { padding: [22, 22], animate: false });
}

for (const button of modeButtons) {
  button.addEventListener("click", () => {
    setMode(button.dataset.mode);
    updateMap();
  });
}
for (const filter of [truckFilter, boroughFilter, changeFilter, excludeFilter]) {
  filter.addEventListener("change", updateMap);
}
$("reset-filters").addEventListener("click", () => {
  clearFilters();
  updateMap();
});
for (const button of document.querySelectorAll('[data-dialog="findings"]')) {
  button.addEventListener("click", updateChart);
}
searchInput.addEventListener("input", searchRoads);

init().catch((error) => {
  showMessage("The map could not load. Check your connection and reload.");
  console.error(error);
});
