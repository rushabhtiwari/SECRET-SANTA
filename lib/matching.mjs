import { randomInt } from "node:crypto";

export const MIN_SPIN_MS = 950;

// A recipient can only be offered if the other givers can still all draw.
function canFinish(givers, recipients) {
  const owners = new Map();

  function findRecipient(giver, visited) {
    for (const recipient of recipients) {
      if (recipient === giver || visited.has(recipient)) continue;
      visited.add(recipient);
      const owner = owners.get(recipient);
      if (!owner || findRecipient(owner, visited)) {
        owners.set(recipient, giver);
        return true;
      }
    }
    return false;
  }

  return givers.every((giver) => findRecipient(giver, new Set()));
}

export function eligibleRecipients(giver, people, assignments) {
  const hasDrawn = new Set(assignments.map((row) => row.giver_id));
  const hasSanta = new Set(assignments.map((row) => row.recipient_id));
  const remainingGivers = people.filter(({ id }) => id !== giver && !hasDrawn.has(id)).map(({ id }) => id);
  const remainingRecipients = people.filter(({ id }) => !hasSanta.has(id)).map(({ id }) => id);

  if (hasDrawn.has(giver)) return [];

  return people.filter((person) => (
    person.id !== giver && person.wish_item && !hasSanta.has(person.id) &&
    canFinish(remainingGivers, remainingRecipients.filter((id) => id !== person.id))
  ));
}

export function pickRecipient(eligible, previousId) {
  const alternatives = eligible.filter(({ id }) => id !== previousId);
  const pool = alternatives.length ? alternatives : eligible;
  return pool.length ? pool[randomInt(pool.length)] : null;
}
