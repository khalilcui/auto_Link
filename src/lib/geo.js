// Distance and arrival-time helpers used by the server.
// Distance = straight-line (haversine) distance x 1.3 as a rough road distance.
// Arrival time assumes 25 km/h city traffic, never less than 3 minutes.

const EARTH_KM = 6371; // average radius of the Earth in km

// Turn degrees into radians, because Math.sin/cos work in radians
function toRad(deg) { // degrees to radians
  return (deg * Math.PI) / 180; // 180 degrees = PI radians
}

// Straight-line distance in km between two points on the Earth (haversine formula)
function haversineKm(lat1, lng1, lat2, lng2) { // distance over the Earth surface
  const dLat = toRad(lat2 - lat1); // difference in latitude
  const dLng = toRad(lng2 - lng1); // difference in longitude
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2; // haversine part
  return 2 * EARTH_KM * Math.asin(Math.sqrt(a)); // central angle x radius = distance
}

// Rough road distance, or null when one of the points is unknown
function roadKm(lat1, lng1, lat2, lng2) { // road estimate
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined)) return null; // missing location
  return haversineKm(lat1, lng1, lat2, lng2) * 1.3; // roads are never straight, so add 30%
}

// Minutes to arrive at 25 km/h, at least 3 minutes
function etaMinutes(km) { // travel time
  if (km === null) return null; // unknown distance means unknown time
  return Math.max(3, Math.round((km / 25) * 60)); // km / speed = hours, x 60 = minutes
}

// Round to 0.5 km so nobody can work out an exact address from the distance
function roundKm(km) { // privacy rounding
  if (km === null) return null; // keep "unknown" as null
  return Math.max(0.5, Math.round(km * 2) / 2); // nearest half km, minimum 0.5
}

module.exports = { haversineKm, roadKm, etaMinutes, roundKm }; // used by the route files
