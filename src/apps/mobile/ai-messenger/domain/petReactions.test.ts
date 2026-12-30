import assert from "node:assert/strict";
import test from "node:test";
import { createPetReplies } from "./petReactions.ts";

const actions = ["pet", "feed", "wave", "play"] as const;
const times = ["morning", "afternoon", "evening", "night"] as const;
const moods = ["idle", "running", "awaiting", "done"] as const;

test("each interaction has short, rotating responses for every time and task state", () => {
  const say = createPetReplies();
  for (const action of actions) {
    const greetings = new Set<string>();
    for (const mood of moods) {
      for (const time of times) {
        const lines = Array.from({ length: 3 }, () => say(action, time, mood));
        assert.equal(new Set(lines).size, 3);
        assert.ok(lines.every(line => line.trim().length > 0 && line.length <= 20));
        assert.equal(say(action, time, mood), lines[0]);
        greetings.add(lines[0]);
      }
    }
    assert.equal(greetings.size, moods.length * times.length);
  }
});

test("changing activity, hour or task leaves each previous turn intact", () => {
  const reply = createPetReplies();
  const reference = createPetReplies();
  const pat = ["pet", "evening", "awaiting"] as const;
  assert.equal(reply(...pat), reference(...pat));
  reply("feed", "evening", "awaiting");
  reply("pet", "night", "awaiting");
  reply("pet", "evening", "done");
  assert.equal(reply(...pat), reference(...pat));
  assert.equal(reply(...pat), reference(...pat));
  assert.equal(reply(...pat), createPetReplies()(...pat));
});

test("sleepy lines rotate without consuming awake replies or restarting on the hour", () => {
  for (const action of actions) {
    const reply = createPetReplies();
    const lines = times.map(time => reply(action, time, "sleeping"));
    assert.equal(new Set(lines).size, 3);
    assert.equal(lines[0], lines[3]);
    assert.equal(reply(action, "morning", "idle"), createPetReplies()(action, "morning", "idle"));
  }
});
