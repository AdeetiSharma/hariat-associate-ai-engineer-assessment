export const DEFAULT_STOP_MINUTES = {
  gas: 5,
  pharmacy: 10,
  coffee: 10,
};

export function checkMultiStopLowerBound({
  now,
  deadline,
  routeDurationMinutes,
  stops = [],
  bufferMinutes = 5,
  stopDurations = DEFAULT_STOP_MINUTES,
}) {
  if (deadline === null || deadline === undefined || deadline === "") {
    return { status: "FEASIBILITY_UNAVAILABLE", reason: "Missing deadline." };
  }
  if (!Number.isFinite(routeDurationMinutes) || routeDurationMinutes <= 0) {
    return { status: "FEASIBILITY_UNAVAILABLE", reason: "Missing or invalid route duration." };
  }
  if (!Number.isFinite(bufferMinutes) || bufferMinutes < 0) {
    return { status: "FEASIBILITY_UNAVAILABLE", reason: "Missing or invalid buffer." };
  }

  const nowTime = toTimestamp(now);
  const deadlineTime = toTimestamp(deadline);
  if (!Number.isFinite(nowTime) || !Number.isFinite(deadlineTime)) {
    return { status: "FEASIBILITY_UNAVAILABLE", reason: "Missing or invalid now/deadline." };
  }
  const unknownStops = [];
  const stopDetails = stops.map((stop) => {
    const type = typeof stop === "string" ? stop : stop.type;
    const priority = typeof stop === "string" ? "must" : (stop.priority ?? "prefer");
    if (!Object.prototype.hasOwnProperty.call(stopDurations, type)) {
      unknownStops.push(type);
      return { type, priority, minutes: null };
    }
    const minutes = stopDurations[type];
    if (!Number.isFinite(minutes) || minutes < 0) {
      unknownStops.push(type);
      return { type, priority, minutes: null };
    }
    return { type, priority, minutes };
  });
  if (unknownStops.length > 0) {
    return {
      status: "FEASIBILITY_UNAVAILABLE",
      reason: "Unknown stop duration.",
      unknownStops: [...new Set(unknownStops)],
    };
  }

  const allStopMinutes = stopDetails.reduce((total, stop) => total + stop.minutes, 0);
  const mandatoryStopMinutes = stopDetails
    .filter((stop) => stop.priority === "must")
    .reduce((total, stop) => total + stop.minutes, 0);
  const mandatoryTotal = routeDurationMinutes + mandatoryStopMinutes + bufferMinutes;
  const allTotal = routeDurationMinutes + allStopMinutes + bufferMinutes;
  const availableMinutes = (deadlineTime - nowTime) / 60000;

  if (!Number.isFinite(availableMinutes)) {
    return { status: "FEASIBILITY_UNAVAILABLE", reason: "Missing or invalid now/deadline." };
  }

  const mandatoryMinutesOver = mandatoryTotal - availableMinutes;
  const allMinutesOver = allTotal - availableMinutes;
  const preferStops = stopDetails.filter((stop) => stop.priority === "prefer");

  if (mandatoryMinutesOver > 0) {
    return {
      status: "DEFINITIVELY_INFEASIBLE",
      mandatoryTotal,
      allStopTotal: allTotal,
      availableMinutes,
      minutesOver: mandatoryMinutesOver,
      explanation: "Even the lower-bound estimate for mandatory stops exceeds the available time.",
      alternatives: [],
      preferredStopsToConsiderDropping: preferStops.map((stop) => stop.type),
    };
  }

  if (allMinutesOver > 0) {
    const adjustedStopMinutes = mandatoryStopMinutes;
    const adjustedTotal = routeDurationMinutes + adjustedStopMinutes + bufferMinutes;
    return {
      status: "REQUESTED_ITINERARY_EXCEEDS_LOWER_BOUND",
      mandatoryTotal,
      allStopTotal: allTotal,
      adjustedLowerBoundTotal: adjustedTotal,
      availableMinutes,
      minutesOver: allMinutesOver,
      adjustedRemainingMinutes: availableMinutes - adjustedTotal,
      alternatives: preferStops.map((stop) => `Drop prefer stop ${stop.type} (${stop.minutes} min)`),
      preferredStopsToConsiderDropping: preferStops.map((stop) => stop.type),
      explanation: "The complete requested itinerary exceeds the lower-bound estimate; dropping preferred stops may help, but the adjusted trip is not confirmed feasible.",
    };
  }

  return {
    status: "FEASIBILITY_UNCONFIRMED",
    mandatoryTotal,
    allStopTotal: allTotal,
    availableMinutes,
    remainingMinutes: availableMinutes - allTotal,
    alternatives: [],
    preferredStopsToConsiderDropping: preferStops.map((stop) => stop.type),
    explanation: "The lower-bound estimate fits, but intermediate detours and multi-leg routing are not included, so feasibility is unconfirmed.",
  };
}

function toTimestamp(value) {
  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return null;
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
  if (!Number.isFinite(nowTime) || !Number.isFinite(deadlineTime)) {
    throw new TypeError("Invalid date");
  }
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
