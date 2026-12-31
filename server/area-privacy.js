// Public tutor maps show the middle of a map cell about 3 km wide, never the tutor's own pin. Every pin in
// a cell gives the same point, so nothing in the answer (or in this public source) leads back to the address.
// A shift computed from the tutor's id would not do: the id is public, so anyone could subtract it again.
const CELL = 0.03; // degrees
const cellCenter = (value) => Number(((Math.floor(value / CELL) + 0.5) * CELL).toFixed(6));

export function publicAreaFields(tutor) {
  if (tutor.mode === "online" || tutor.area_lat == null || tutor.area_lng == null || tutor.area_km == null) return {};
  return { area_lat: cellCenter(tutor.area_lat), area_lng: cellCenter(tutor.area_lng), area_blurred: 1 };
}
