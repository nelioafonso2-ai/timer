// workout.js — the timer data model and the "planner" that turns
// a timer's settings into a flat list of steps for the engine to play.

// A saved timer looks like this (all durations in seconds):
// {
//   id: "t_abc123", name: "Core 40/20",
//   prepare: 10, work: 40, rest: 20, rounds: 10,
//   cycles: 3, cycleRest: 60, cooldown: 0
// }

const PHASE_LABELS = {
  prepare: "Prepare",
  work: "Work",
  rest: "Rest",
  cycleRest: "Rest between cycles",
  cooldown: "Cool down",
  done: "Done",
};

// Spoken at the start of each phase.
const PHASE_SPEECH = {
  prepare: "Get ready",
  work: "Work",
  rest: "Rest",
  cycleRest: "Long rest",
  cooldown: "Cool down",
};

const DEFAULT_TIMERS = [
  { id: "t_core", name: "Core 40/20", prepare: 10, work: 40, rest: 20, rounds: 10, cycles: 3, cycleRest: 60, cooldown: 0 },
  { id: "t_tabata", name: "Tabata", prepare: 10, work: 20, rest: 10, rounds: 8, cycles: 1, cycleRest: 0, cooldown: 0 },
];

function newTimer() {
  return { id: "t_" + Date.now().toString(36), name: "", prepare: 10, work: 30, rest: 15, rounds: 8, cycles: 1, cycleRest: 60, cooldown: 0 };
}

// 75 -> "1:15", 5 -> "0:05"
function fmt(seconds) {
  seconds = Math.max(0, Math.round(seconds));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m + ":" + String(s).padStart(2, "0");
}

/**
 * Turn a timer into the ordered list of steps the engine plays.
 *
 * Each step must be an object:
 *   { phase: "prepare" | "work" | "rest" | "cycleRest" | "cooldown",
 *     duration: <seconds, > 0>,
 *     round: <1-based round number>,   // use 0 for prepare / cooldown
 *     cycle: <1-based cycle number> }  // use 0 for prepare / cooldown
 *
 * Example: prepare 10, work 40, rest 20, rounds 2, cycles 2, cycleRest 60, cooldown 0
 *   prepare 10 → work 40 (r1 c1) → rest 20 (r1 c1) → work 40 (r2 c1)
 *   → cycleRest 60 (c1) → work 40 (r1 c2) → rest 20 (r1 c2) → work 40 (r2 c2)
 */
function buildSteps(t) {
  const steps = [];

  // adds a step, but skips anything set to 0 seconds
  const add = (phase, duration, round, cycle) => {
    if (duration > 0) steps.push({ phase, duration, round, cycle });
  };

  add("prepare", t.prepare, 0, 0);
  for (let c = 1; c <= t.cycles; c++) {
    for (let r = 1; r <= t.rounds; r++) {
      add("work", t.work, r, c);
      if (r < t.rounds) add("rest", t.rest, r, c);           // no plain rest after a cycle's last round
    }
    if (c < t.cycles) {                                        // nothing between the last cycle and cool down
      if (t.cycleRest > 0) add("cycleRest", t.cycleRest, 0, c);
      else add("rest", t.rest, t.rounds, c);                   // no long rest set? use a normal rest
    }
  }
  add("cooldown", t.cooldown, 0, 0);

  return steps;
}

// Total length of a timer in seconds (used on the home list and editor).
function totalSeconds(t) {
  return buildSteps(t).reduce((sum, s) => sum + s.duration, 0);
}
