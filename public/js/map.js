// Small wrapper around Leaflet for the dashboards: one map with a red "car" pin (the client)
// and a blue "mechanic" pin. Used for picking the request location and for live "On my way" tracking.
// Map tiles come from OpenStreetMap, with the attribution shown in the corner as their licence asks.

window.LiveMap = (function () { // one global object
  const TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'; // OpenStreetMap tile address
  const ATTRIBUTION = '&copy; OpenStreetMap contributors'; // required credit (fixed text, not user input)

  // A round pin drawn with CSS (no image files needed)
  const pin = (kind, label) => L.divIcon({ className: `map-pin map-pin-${kind}`, iconSize: [26, 26], iconAnchor: [13, 13], html: `<span>${label}</span>` }); // label is a fixed letter we choose

  // Create a map inside a container element; returns helper functions for that map
  function create(container, center) { // center = { lat, lng }
    if (!window.L) { container.textContent = 'The map could not load. Distance and time are still shown above.'; return null; } // Leaflet missing
    const map = L.map(container, { scrollWheelZoom: false }).setView([center.lat, center.lng], 13); // page scroll stays normal
    L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map); // the street map
    const markers = {}; // the two pins, created when first needed

    // Put a pin at a position (create it the first time); options.draggable + options.onDrag for a movable pin
    function setPin(kind, pos, options = {}) { // kind = 'client' or 'mechanic'
      if (!pos) return; // no position yet
      const label = kind === 'client' ? 'C' : 'M'; // C = car / client, M = mechanic
      if (!markers[kind]) { // first time: create the pin
        markers[kind] = L.marker([pos.lat, pos.lng], { icon: pin(kind, label), draggable: Boolean(options.draggable), keyboard: true, title: options.title || '' }).addTo(map); // add it to the map
        if (options.onDrag) markers[kind].on('dragend', (e) => { const p = e.target.getLatLng(); options.onDrag({ lat: p.lat, lng: p.lng }); }); // report the new place
      } else markers[kind].setLatLng([pos.lat, pos.lng]); // later: just move it
    }

    // Take a pin off the map (for example when the mechanic has arrived)
    function removePin(kind) { // kind = 'client' or 'mechanic'
      if (markers[kind]) { markers[kind].remove(); delete markers[kind]; } // remove it and forget it
    }

    // Zoom so that every pin is visible
    function fit() { // after pins move
      const list = Object.values(markers).map((m) => m.getLatLng()); // all pin positions
      if (list.length === 1) map.setView(list[0], Math.max(map.getZoom(), 14)); // one pin: centre on it
      else if (list.length > 1) map.fitBounds(L.latLngBounds(list), { padding: [40, 40], maxZoom: 16 }); // two pins: show both
    }

    // Move the view to a position without moving pins
    const centre = (pos) => map.setView([pos.lat, pos.lng], 15); // used after "Use my location"

    // Leaflet must re-measure the box after it was hidden or resized, then show every pin again
    const refresh = () => setTimeout(() => { map.invalidateSize(); fit(); }, 50); // after the browser has drawn the box

    return { map, setPin, removePin, fit, centre, refresh }; // what the dashboards use
  }

  return { create }; // public function
})(); // run once
