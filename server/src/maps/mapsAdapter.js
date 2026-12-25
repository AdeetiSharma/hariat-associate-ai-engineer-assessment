export function assertMapsAdapter(adapter) {
  const methods = ["geocodePlace", "searchNearbyPlaces", "computeRoute", "computeDurationMatrix"];

  for (const method of methods) {
    if (typeof adapter[method] !== "function") {
      throw new TypeError(`Maps adapter is missing ${method}()`);
    }
  }
}
