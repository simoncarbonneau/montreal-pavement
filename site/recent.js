// MEMORY: keep a short personal history of road segments viewed by this reader.
// Stored in localStorage, so it survives reloads in the same browser only.

function createRecentRoadHistory(map) {
  const storageKey = 'geog464-recent-roads:' + location.pathname.replace(/[^/]*$/, '');
  const maxItems = 10;
  let items = load();

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(saved) ? saved.slice(0, maxItems) : [];
    } catch (err) {
      return [];
    }
  }

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(items));
      return true;
    } catch (err) {
      return false;
    }
  }

  const RecentControl = L.Control.extend({
    options: { position: 'topright' },

    onAdd: function () {
      const container = L.DomUtil.create('div', 'recent-roads-control leaflet-bar');
      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.disableScrollPropagation(container);
      return container;
    }
  });

  const panel = new RecentControl().addTo(map).getContainer();

  function render() {
    panel.replaceChildren();

    const title = document.createElement('strong');
    title.textContent = 'Recently viewed roads';
    panel.appendChild(title);

    const help = document.createElement('div');
    help.className = 'recent-help';
    help.textContent = items.length
      ? 'Saved in this browser'
      : 'Click a road to build a short history';
    panel.appendChild(help);

    if (items.length) {
      const list = document.createElement('ol');
      list.className = 'recent-road-list';

      items.forEach(function (item) {
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'recent-road-link';
        button.textContent = item.street + ' — ' + item.condition + ' (PCI ' + item.pci + ')';
        button.title = item.borough + ' · ' + item.truck;
        button.addEventListener('click', function () {
          map.setView([item.lat, item.lng], Math.max(map.getZoom(), 15));
        });
        li.appendChild(button);
        list.appendChild(li);
      });

      panel.appendChild(list);

      const clearButton = document.createElement('button');
      clearButton.type = 'button';
      clearButton.className = 'recent-clear';
      clearButton.textContent = 'Clear history';
      clearButton.addEventListener('click', function () {
        items = [];
        save();
        render();
      });
      panel.appendChild(clearButton);
    }
  }

  function add(feature, layer) {
    const p = feature.properties || {};
    const id = String(p.ID_TRC);
    const center = layer.getBounds ? layer.getBounds().getCenter() : layer.getLatLng();

    const entry = {
      id: id,
      street: p.Rue || 'Unnamed road',
      borough: p.Arrondissement || 'Unknown borough',
      pci: p.Indice_PCI,
      condition: p.Etat_PCI || 'Unknown',
      truck: p.truck_regulation || 'No matching regulation',
      lat: Math.round(center.lat * 1e5) / 1e5,
      lng: Math.round(center.lng * 1e5) / 1e5
    };

    items = items.filter(function (item) {
      return item.id !== id;
    });
    items.unshift(entry);
    items = items.slice(0, maxItems);

    if (save()) {
      render();
    }
  }

  render();

  return {
    add: add
  };
}
