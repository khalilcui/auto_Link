// Location helpers for the browser: "Use my location" and a list of nearby areas.
// navigator.geolocation only works on localhost or HTTPS, so the area list and a draggable map pin are the fallback.
// Also: rough road distance and arrival time, the same formulas as the server (src/lib/geo.js).

window.Geo = (function () { // one global object for the dashboards
  // Approximate centres of nearby areas, used when the user types an address instead
  const AREAS = [ // area list
    { name: 'Wah Cantt', lat: 33.7715, lng: 72.751 }, // default area
    { name: 'Taxila', lat: 33.7463, lng: 72.8397 }, // nearby city
    { name: 'Hasan Abdal', lat: 33.8195, lng: 72.689 }, // nearby town
    { name: 'Rawalpindi', lat: 33.5651, lng: 73.0169 }, // city
    { name: 'Islamabad', lat: 33.6844, lng: 73.0479 }, // capital
  ];

  // Ask the browser for the current position; resolves { lat, lng } or rejects with a clear message
  function current() { // current position
    return new Promise((resolve, reject) => { // wrap the callback API in a Promise
      if (!navigator.geolocation) return reject(new Error('Your browser cannot share location. Choose your area instead.')); // very old browser
      navigator.geolocation.getCurrentPosition( // ask the browser
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }), // success
        () => reject(new Error('Location permission was denied. Choose your area instead.')), // user said no
        { enableHighAccuracy: true, timeout: 10000 } // wait at most 10 seconds
      );
    });
  }

  // Follow the device position; calls onMove({ lat, lng }) on each change, onError(message) on failure. Returns a stop function.
  function watch(onMove, onError) { // used by the mechanic while "On my way"
    if (!navigator.geolocation) { onError('Your browser cannot share location. Drag your pin on the map instead.'); return () => {}; } // no GPS at all
    const id = navigator.geolocation.watchPosition( // keeps calling while the position changes
      (pos) => onMove({ lat: pos.coords.latitude, lng: pos.coords.longitude }), // new position
      () => onError('Location is off or was denied. Drag your pin on the map instead.'), // permission denied or no signal
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 } // fresh, accurate positions
    );
    return () => navigator.geolocation.clearWatch(id); // call this to stop watching
  }

  // Straight-line distance x 1.3 = rough road distance in km
  function roadKm(a, b) { // a and b are { lat, lng }
    const rad = (d) => (d * Math.PI) / 180; // degrees to radians
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng); // differences
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2; // haversine formula
    return 2 * 6371 * Math.asin(Math.sqrt(h)) * 1.3; // Earth radius 6371 km, +30% for roads
  }

  // Minutes at 25 km/h city speed, at least 3
  const etaMinutes = (km) => Math.max(3, Math.round((km / 25) * 60)); // km / speed x 60

  // "about 3.2 km away, about 8 min"
  const aboutText = (km) => `about ${(Math.round(km * 10) / 10).toFixed(1)} km away, about ${etaMinutes(km)} min`; // always "about"

  // Fill a <select> with the area list
  function fillAreas(select) { // used by the location dropdowns
    for (const a of AREAS) select.append(new Option(a.name, a.name)); // value = name
  }

  // Find an area by name
  const area = (name) => AREAS.find((a) => a.name === name) || AREAS[0]; // default Wah Cantt

  return { current, watch, fillAreas, area, AREAS, roadKm, etaMinutes, aboutText }; // public functions
})(); // run the function once
