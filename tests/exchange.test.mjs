import assert from "node:assert/strict";
import test from "node:test";
import { eligibleRecipients, pickRecipient } from "../lib/matching.mjs";

const person = (id, ready = true) => ({ id, wish_item: ready ? "A gift" : null });

test("with three participants, a reciprocal draw cannot strand the last person", () => {
  const roster = [person("A"), person("B"), person("C")];
  assert.deepEqual(eligibleRecipients("B", roster, []).map(({ id }) => id), ["A", "C"]);
  const assignments = [{ giver_id: "B", recipient_id: "A" }];
  assert.deepEqual(eligibleRecipients("A", roster, assignments).map(({ id }) => id), ["C"]);
  assert.deepEqual(eligibleRecipients("B", roster, assignments), []);
  assignments.push({ giver_id: "A", recipient_id: "C" });
  assert.deepEqual(eligibleRecipients("C", roster, assignments).map(({ id }) => id), ["B"]);
});

test("only sealed wishlists can be revealed, including when names are identical", () => {
  const roster = [person("SS-001"), person("SS-002", false), person("SS-003")]
    .map((entry) => ({ ...entry, full_name: "Same Name" }));
  assert.deepEqual(eligibleRecipients("SS-001", roster, []).map(({ id }) => id), ["SS-003"]);
});

test("a reopened draw avoids its previous recipient when another draw is possible", () => {
  const previous = person("A");
  const alternative = person("B");
  assert.equal(pickRecipient([previous, alternative], "A"), alternative);
  assert.equal(pickRecipient([previous], "A"), previous);
  assert.equal(pickRecipient([], "A"), null);
});
