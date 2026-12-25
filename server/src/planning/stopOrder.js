import { DEFAULT_STOP_MINUTES } from "./deadlineFeasibility.js";

export const MAX_REORDERED_STOPS = 3;
export const MIN_REORDER_SAVING_SECONDS = 60;

const STOP_WORDS = "(?:the |a |an )?(?:gas|fuel|petrol|pharmacy|drug ?store|coffee|caf[eé])";
const ORDER_WORDS = new RegExp(
  `\\b(?:then|after|afterwards|first|followed by|in (?:this|that|the given) order)\\b|\\bin order\\b(?! to\\b)|\\bbefore ${STOP_WORDS}`,
  "i",
);

// "before 5pm" is a deadline, not an order, so "before" counts only ahead of a stop.
export function asksForFixedOrder(text) {
  return ORDER_WORDS.test(text);
}

function permutations(items) {
  if (items.length <= 1) return [items];
  return items.flatMap((item, index) =>
    permutations(items.toSpliced(index, 1)).map((rest) => [item, ...rest]));
}

// The matrix is indexed as [origin, ...stops in the user's order, destination].
// `order` holds stop positions (0-based). Unroutable legs make the trip Infinity.
function tripSeconds(matrix, order) {
  const points = [0, ...order.map((stop) => stop + 1), matrix.length - 1];
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += matrix[points[index - 1]][points[index]] ?? Infinity;
  }
  return total;
}

// `order` must be in the user's order, which is kept unless another order saves
// at least the minimum.
function pickOrder(matrix, order, keepOrder) {
  if (keepOrder || order.length < 2 || order.length > MAX_REORDERED_STOPS) return order;
  const fastest = permutations(order).reduce((best, candidate) =>
    (tripSeconds(matrix, candidate) < tripSeconds(matrix, best) ? candidate : best));
  const saving = tripSeconds(matrix, order) - tripSeconds(matrix, fastest);
  return saving >= MIN_REORDER_SAVING_SECONDS ? fastest : order;
}

function stopLabels(stops) {
  return stops.map(({ type, name }) =>
    (stops.filter((other) => other.type === type).length > 1 ? name : type));
}

function describeOrder(stops, order) {
  const labels = stopLabels(stops);
  const swapped = order.flatMap((stop, index) =>
    order.slice(index + 1).filter((later) => later < stop).map((later) => [stop, later]));
  return swapped.length === 1
    ? `${labels[swapped[0][0]]} before ${labels[swapped[0][1]]}`
    : order.map((stop) => labels[stop]).join(", then ");
}

export function chooseStopOrder({ stops, matrix, keepOrder }) {
  const userOrder = stops.map((_stop, index) => index);
  const kept = (reason) => ({ order: userOrder, reordered: false, savedSeconds: 0, reason });

  if (stops.length < 2) return kept(null);
  if (keepOrder) return kept("Kept the order you asked for.");
  if (stops.length > MAX_REORDERED_STOPS) {
    return kept(`Kept your order: only trips with up to ${MAX_REORDERED_STOPS} stops are reordered.`);
  }
  if (!matrix) return kept("Kept your order: travel times for comparing orders were unavailable.");

  const order = pickOrder(matrix, userOrder, false);
  const chosenSeconds = tripSeconds(matrix, order);
  if (!Number.isFinite(chosenSeconds)) {
    return kept("Kept your order: travel times for comparing orders were unavailable.");
  }

  if (order === userOrder) return kept("Your order is already within 1 min of the fastest.");

  const userSeconds = tripSeconds(matrix, userOrder);
  const savedSeconds = Number.isFinite(userSeconds) ? userSeconds - chosenSeconds : null;
  const saving = savedSeconds === null ? "to avoid an unroutable leg" : `to save ${Math.round(savedSeconds / 60)} min`;
  return {
    order,
    reordered: true,
    savedSeconds,
    reason: `Reordered ${saving}: ${describeOrder(stops, order)}.`,
  };
}

function joinWithAnd(items) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function combinations(items, size) {
  if (size === 0) return [[]];
  return items.flatMap((item, index) =>
    combinations(items.slice(index + 1), size - 1).map((rest) => [item, ...rest]));
}

// Finds the fewest 'prefer' stops to drop so the trip fits; among equally small
// sets, the one leaving the most spare time. 'must' stops are never dropped.
export function suggestDrops({ stops, matrix, keepOrder, availableMinutes, bufferMinutes }) {
  const all = stops.map((_stop, index) => index);
  const droppable = all.filter((index) => stops[index].priority === "prefer");
  const labels = stopLabels(stops);

  if (droppable.length === 0) {
    return { drop: [], minutesSpare: null, message: "Every stop is a must, so none can be dropped to make this trip fit." };
  }

  for (let size = 1; size <= droppable.length; size += 1) {
    let best = null;
    for (const drop of combinations(droppable, size)) {
      const remaining = all.filter((index) => !drop.includes(index));
      const driveSeconds = tripSeconds(matrix, pickOrder(matrix, remaining, keepOrder));
      const stopMinutes = remaining.reduce((total, index) => total + DEFAULT_STOP_MINUTES[stops[index].type], 0);
      const spare = availableMinutes - (driveSeconds / 60 + stopMinutes + bufferMinutes);
      if (spare >= 0 && (best === null || spare > best.spare)) best = { drop, spare };
    }
    if (best) {
      const names = best.drop.map((index) => labels[index]);
      const minutesSpare = Math.floor(best.spare);
      return {
        drop: names,
        minutesSpare,
        message: `Drop ${joinWithAnd(names)} to arrive with ${minutesSpare} min to spare.`,
      };
    }
  }

  return {
    drop: [],
    minutesSpare: null,
    message: "Even dropping every preferred stop would not make this trip fit the deadline.",
  };
}
