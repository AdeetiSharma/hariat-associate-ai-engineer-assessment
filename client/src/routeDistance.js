const EARTH_RADIUS_METERS = 6371000;

export function toRadians(degrees) {
  return degrees * (Math.PI / 180);
}

export function haversineMeters([latitudeA, longitudeA], [latitudeB, longitudeB]) {
  const latitudeDelta = toRadians(latitudeB - latitudeA);
  const longitudeDelta = toRadians(longitudeB - longitudeA);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(latitudeA)) *
      Math.cos(toRadians(latitudeB)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

export function pointToSegmentDistanceMeters(point, segmentStart, segmentEnd) {
  const latitude = point[0];
  const longitudeScale = Math.cos(toRadians(latitude));
  const toXY = ([segmentLatitude, segmentLongitude]) => [
    segmentLongitude * longitudeScale * 111320,
    segmentLatitude * 111320,
  ];
  const [pointX, pointY] = toXY(point);
  const [startX, startY] = toXY(segmentStart);
  const [endX, endY] = toXY(segmentEnd);
  const segmentX = endX - startX;
  const segmentY = endY - startY;
  const segmentLengthSquared = segmentX ** 2 + segmentY ** 2;
  if (segmentLengthSquared === 0) return haversineMeters(point, segmentStart);

  const projection = Math.max(
    0,
    Math.min(
      1,
      ((pointX - startX) * segmentX + (pointY - startY) * segmentY) /
        segmentLengthSquared,
    ),
  );
  const projectedPoint = [
    (startY + projection * segmentY) / 111320,
    (startX + projection * segmentX) / (111320 * longitudeScale),
  ];
  return haversineMeters(point, projectedPoint);
}

export function distanceFromRouteMeters(point, routeCoordinates) {
  if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2) return null;

  let closestDistance = Infinity;
  for (let index = 1; index < routeCoordinates.length; index += 1) {
    const segmentStart = [routeCoordinates[index - 1][1], routeCoordinates[index - 1][0]];
    const segmentEnd = [routeCoordinates[index][1], routeCoordinates[index][0]];
    closestDistance = Math.min(
      closestDistance,
      pointToSegmentDistanceMeters(point, segmentStart, segmentEnd),
    );
  }
  return closestDistance;
}
