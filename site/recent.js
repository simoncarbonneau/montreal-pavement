"use strict";

// Keep the A3 key and the newest ten entries for this site path.
function createRecentRoadHistory(panel, returnToRoad) {
  const storageKey = "geog464-recent-roads:" + location.pathname.replace(/[^/]*$/, "");
  const maxItems = 10;
  let items = load();
  let roadsById = new Map();

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(saved) ? saved.filter((item) => item && item.id != null).slice(0, maxItems) : [];
    } catch {
      return [];
    }
  }

  function save() {
    try {
      if (items.length) localStorage.setItem(storageKey, JSON.stringify(items));
      else localStorage.removeItem(storageKey);
      return true;
    } catch {
      return false;
    }
  }

  function describe(item) {
    // Looking up the current road also upgrades A3 entries for display after reload.
    const values = roadsById.get(String(item.id))?.properties;
    const pci2020 = values?.pci_2020 ?? item.pci2020;
    const pci2024 = values?.pci_2024 ?? item.pci2024 ?? item.pci;
    const delta = values?.pci_change ?? item.delta;
    const regulation = values?.truck_regulation ?? item.truck;
    const hasPair = Number.isFinite(pci2020) && Number.isFinite(delta);
    const change = hasPair
      ? "PCI " + pci2020 + " (2020) to " + pci2024 + " (2024) · " + signed(delta)
      : "2024 PCI " + (pci2024 ?? "unavailable");
    return [values?.street || item.street || "Saved road segment", change, regulation];
  }

  function render(saved = true, focus = false) {
    panel.replaceChildren();
    const status = document.createElement("p");
    status.className = "field-note";
    status.setAttribute("role", "status");
    status.textContent = !saved ? "Browser storage is unavailable. History will last for this visit." :
      items.length ? "Select a road to reopen its map location. History is saved in this browser." :
      "Select roads on the map to build your history.";
    panel.append(status);

    if (!items.length) {
      if (focus) panel.closest("dialog").querySelector("[data-close]").focus();
      return;
    }

    const list = document.createElement("ol");
    list.className = "road-list";
    for (const item of items) {
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      const [street, change, truck] = describe(item);
      const name = document.createElement("strong");
      name.textContent = street;
      const detail = document.createElement("span");
      detail.textContent = [change, truck].filter(Boolean).join(" · ");
      button.append(name, detail);
      button.addEventListener("click", () => returnToRoad(item));
      row.append(button);
      list.append(row);
    }
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "outline-button";
    clear.textContent = "Clear history";
    clear.addEventListener("click", () => {
      items = [];
      render(save(), true);
    });
    panel.append(list, clear);
  }

  function add(road, center) {
    const id = String(road.ID_TRC);
    const entry = {
      id, street: road.street, borough: road.borough,
      pci2020: road.pci_2020, pci2024: road.pci_2024, delta: road.pci_change,
      truck: road.truck_regulation,
      lat: Math.round(center.lat * 1e5) / 1e5, lng: Math.round(center.lng * 1e5) / 1e5
    };
    items = [entry, ...items.filter((item) => String(item.id) !== id)].slice(0, maxItems);
    render(save());
  }

  render();
  return {
    add,
    updateRoads(lookup) {
      roadsById = lookup;
      render();
    }
  };
}
