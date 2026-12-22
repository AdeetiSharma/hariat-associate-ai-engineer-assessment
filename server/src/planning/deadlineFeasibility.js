export const DEFAULT_STOP_MINUTES = {
  gas: 5,
  pharmacy: 10,
  coffee: 10,
};

function toTimestamp(value) {
  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(timestamp)) throw new TypeError("Invalid date");
  return timestamp;
}

export function checkDeadlineFeasibility({
  now,
  deadline,
  routeDurationMinutes,
  stops = [],
  bufferMinutes = 5,
  stopDurations = DEFAULT_STOP_MINUTES,
}) {
  if (!Number.isFinite(routeDurationMinutes) || routeDurationMinutes < 0) {
    throw new TypeError("routeDurationMinutes must be a non-negative number");
  }
  if (!Number.isFinite(bufferMinutes) || bufferMinutes < 0) {
    throw new TypeError("bufferMinutes must be a non-negative number");
  }

  const stopDetails = stops.map((stop) => {
    const type = typeof stop === "string" ? stop : stop.type;
    const priority = typeof stop === "string" ? "must" : (stop.priority ?? "prefer");
    const minutes = stopDurations[type] ?? 0;
    return { type, priority, minutes };
  });

  const stopMinutes = stopDetails.reduce((total, stop) => total + stop.minutes, 0);
  const totalMinutes = routeDurationMinutes + stopMinutes + bufferMinutes;
  const nowTime = toTimestamp(now);
  const deadlineTime = toTimestamp(deadline);
  const arrivalTime = nowTime + totalMinutes * 60 * 1000;
  const minutesOver = Math.ceil((arrivalTime - deadlineTime) / 60000);
  const feasible = minutesOver <= 0;
  const preferStops = stopDetails.filter((stop) => stop.priority === "prefer");

  return {
    feasible,
    totalMinutes,
    arrivalTime: new Date(arrivalTime).toISOString(),
    deadlineTime: new Date(deadlineTime).toISOString(),
    minutesOver: feasible ? 0 : minutesOver,
    minutesSpare: feasible ? Math.floor((deadlineTime - arrivalTime) / 60000) : 0,
    stopDetails,
    alternatives: feasible
      ? []
      : preferStops.map((stop) => `Drop prefer stop ${stop.type} (${stop.minutes} min)`),
  };
}
