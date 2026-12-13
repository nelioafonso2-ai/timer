// app.js — screens, storage, editor, timer engine, sound, stopwatch, history.

/* ---------- storage (on this phone only) ---------- */
const KEY_TIMERS = "gymtimer.timers";
const KEY_HISTORY = "gymtimer.history";

function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; }
  catch { return fallback; }
}
function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

let timers = load(KEY_TIMERS, null) || structuredClone(DEFAULT_TIMERS);
save(KEY_TIMERS, timers);

/* ---------- helpers ---------- */
const $ = (sel) => document.querySelector(sel);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function show(id) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === id));
}

/* ---------- home ---------- */
function describe(t) {
  const parts = [t.work + "s work", t.rest + "s rest", t.rounds + " rounds"];
  if (t.cycles > 1) parts[2] += " × " + t.cycles;
  return parts.join(" · ") + " · " + fmt(totalSeconds(t));
}

function renderHome() {
  const list = $("#timer-list");
  list.innerHTML = "";
  if (!timers.length) list.append(el("li", "empty", "No timers yet. Tap “New timer”."));
  for (const t of timers) {
    const li = el("li", "timer-card");
    const info = el("div", "info");
    info.append(el("div", "name", t.name || "Untitled"), el("div", "meta", describe(t)));
    const edit = el("button", "edit", "Edit");
    edit.onclick = () => openEditor(t.id);
    const play = el("button", "play", "▶");
    play.setAttribute("aria-label", "Start " + (t.name || "timer"));
    play.onclick = () => startWorkout(t);
    li.append(info, edit, play);
    list.append(li);
  }
}

/* ---------- editor ---------- */
const FIELDS = [
  { key: "prepare",   label: "Prepare",            color: "var(--prepare)",   type: "time",  min: 0 },
  { key: "work",      label: "Work",               color: "var(--work)",      type: "time",  min: 5 },
  { key: "rest",      label: "Rest",               color: "var(--rest)",      type: "time",  min: 0 },
  { key: "rounds",    label: "Rounds",             color: "var(--muted)",     type: "count", min: 1, max: 99 },
  { key: "cycles",    label: "Cycles",             color: "var(--muted)",     type: "count", min: 1, max: 20, hint: "Repeat all rounds" },
  { key: "cycleRest", label: "Rest between cycles", color: "var(--cycleRest)", type: "time",  min: 0 },
  { key: "cooldown",  label: "Cool down",          color: "var(--cooldown)",  type: "time",  min: 0 },
];

let draft = null;      // timer being edited
let draftIsNew = false;

function openEditor(id) {
  const existing = timers.find((t) => t.id === id);
  draftIsNew = !existing;
  draft = existing ? { ...existing } : newTimer();
  $("#editor-title").textContent = draftIsNew ? "New timer" : "Edit timer";
  $("#f-name").value = draft.name;
  $("#btn-editor-delete").style.display = draftIsNew ? "none" : "block";
  renderEditorFields();
  show("editor");
}

function stepFor(field, value, dir) {
  if (field.type === "count") return 1;
  // finer steps for short times, bigger steps for long ones
  if (value < 10 || (value === 10 && dir < 0)) return 1;
  if (value < 120 || (value === 120 && dir < 0)) return 5;
  return 15;
}

function renderEditorFields() {
  const box = $("#editor-fields");
  box.innerHTML = "";
  for (const f of FIELDS) {
    const row = el("div", "row");
    const label = el("div", "label");
    const dot = el("span", "dot"); dot.style.background = f.color;
    const text = el("div");
    text.append(el("div", null, f.label));
    if (f.hint) text.append(el("div", "hint", f.hint));
    label.append(dot, text);

    const stepper = el("div", "stepper");
    const minus = el("button", null, "−");
    const val = el("span", "val mono");
    const plus = el("button", null, "+");
    const paint = () => { val.textContent = f.type === "time" ? fmt(draft[f.key]) : draft[f.key]; updateSummary(); };
    const change = (dir) => {
      const v = draft[f.key];
      let next = v + dir * stepFor(f, v, dir);
      next = Math.max(f.min, Math.min(f.max ?? 3600, next));
      draft[f.key] = next;
      paint();
    };
    holdToRepeat(minus, () => change(-1));
    holdToRepeat(plus, () => change(+1));
    paint();
    stepper.append(minus, val, plus);
    row.append(label, stepper);
    box.append(row);
  }
}

// tap = one step; press and hold = keeps stepping, faster over time
function holdToRepeat(btn, fn) {
  let timer = null, delay = 0;
  const stop = () => { clearTimeout(timer); timer = null; };
  const loop = () => { fn(); delay = Math.max(60, delay * 0.8); timer = setTimeout(loop, delay); };
  btn.addEventListener("pointerdown", (e) => { e.preventDefault(); fn(); delay = 350; timer = setTimeout(loop, delay); });
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => btn.addEventListener(ev, stop));
}

function updateSummary() {
  const steps = buildSteps(draft);
  const works = steps.filter((s) => s.phase === "work").length;
  $("#editor-summary").textContent = steps.length
    ? "Total " + fmt(totalSeconds(draft)) + " · " + works + " work intervals"
    : "";
}

$("#btn-editor-cancel").onclick = () => show("home");
$("#btn-editor-save").onclick = () => {
  draft.name = $("#f-name").value.trim() || "Untitled";
  if (draftIsNew) timers.push(draft);
  else timers = timers.map((t) => (t.id === draft.id ? draft : t));
  save(KEY_TIMERS, timers);
  renderHome();
  show("home");
};
$("#btn-editor-delete").onclick = () => {
  if (!confirm("Delete “" + draft.name + "”?")) return;
  timers = timers.filter((t) => t.id !== draft.id);
  save(KEY_TIMERS, timers);
  renderHome();
  show("home");
};
$("#btn-new").onclick = () => openEditor(null);

/* ---------- sound & voice ---------- */
let audio = null;

// iOS only allows sound after a tap, so this runs inside the Start tap.
function unlockAudio() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === "suspended") audio.resume();
  if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  startKeepAlive();
}

// iPhone puts the audio output to sleep when nothing plays, then clips the
// first syllable of the next spoken word while it wakes up. A tone far too
// quiet to hear keeps the output awake for the whole workout.
let keepAlive = null;
function startKeepAlive() {
  if (!audio || keepAlive) return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  gain.gain.value = 0.0001;
  osc.frequency.value = 40;
  osc.connect(gain).connect(audio.destination);
  osc.start();
  keepAlive = osc;
}
function stopKeepAlive() {
  if (keepAlive) { try { keepAlive.stop(); } catch {} keepAlive = null; }
}

function beep(freq = 880, ms = 120, volume = 0.5) {
  if (!audio) return;
  const t0 = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + ms / 1000);
  osc.connect(gain).connect(audio.destination);
  osc.start(t0);
  osc.stop(t0 + ms / 1000 + 0.02);
}

// delayMs lets a phase-change beep finish before the voice starts.
let sayTimer = null;
function say(text, delayMs = 0) {
  if (!("speechSynthesis" in window) || !text) return;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => {
    // cancelling when nothing is playing can clip the next word on iPhone
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.0;
    speechSynthesis.speak(u);
  }, delayMs);
}

// White flash on phase change. The layer is fully removed (display: none)
// except during the flash, so it can never get stuck on screen.
let flashTimer = null;
function flash() {
  const f = $("#flash");
  clearTimeout(flashTimer);
  f.style.transition = "none";
  f.style.display = "block";
  f.style.opacity = "0.85";
  void f.offsetWidth; // apply the bright state before fading
  f.style.transition = "";
  f.style.opacity = "0";
  flashTimer = setTimeout(() => { f.style.display = "none"; }, 500);
}

/* ---------- keep the screen awake ---------- */
let wakeLock = null;
async function keepAwake() {
  try { if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen"); }
  catch { /* not allowed right now (e.g. low power mode) — timer still works */ }
}
function releaseAwake() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && run.active && !run.paused) keepAwake();
});

/* ---------- timer engine ---------- */
const run = {
  active: false, paused: false,
  timer: null, steps: [], idx: 0,
  endAt: 0,            // Date.now() value when the current step ends
  pausedLeft: 0,       // ms left in the step when paused
  lastBeep: null, saidHalf: false,
  startedAt: 0, loop: null,
};

function startWorkout(t) {
  const steps = buildSteps(t);
  if (!steps.length) { alert("This timer has no steps yet."); return; }
  unlockAudio();
  keepAwake();
  Object.assign(run, { active: true, paused: false, timer: t, steps, idx: 0, startedAt: Date.now() });
  run.endAt = Date.now() + steps[0].duration * 1000;
  $("#run-name").textContent = t.name;
  $("#btn-run-pause").textContent = "❚❚";
  show("run");
  onStepStart();
  clearInterval(run.loop);
  run.loop = setInterval(tick, 100);
  tick();
}

function onStepStart() {
  const step = run.steps[run.idx];
  run.lastBeep = null;
  run.saidHalf = false;
  $("#run").dataset.phase = step.phase;
  flash();
  beep(1320, 350, 0.6);
  const isLastRound = step.phase === "work" && step.round === run.timer.rounds && run.timer.rounds > 1;
  const isFinalWork = isLastRound && step.cycle === run.timer.cycles;
  say(isFinalWork ? "Last one" : isLastRound ? "Last round" : PHASE_SPEECH[step.phase], 400);
}

function tick() {
  if (!run.active || run.paused) return;
  const now = Date.now();

  // Move on when a step's time is up. The loop also catches up
  // if the phone froze the page for a while.
  let moved = false;
  while (now >= run.endAt) {
    run.idx++;
    if (run.idx >= run.steps.length) { finishWorkout(true); return; }
    run.endAt += run.steps[run.idx].duration * 1000;
    moved = true;
  }
  if (moved) onStepStart();

  const step = run.steps[run.idx];
  const left = Math.ceil((run.endAt - now) / 1000);

  if (left <= 3 && left >= 1 && left !== run.lastBeep) { run.lastBeep = left; beep(880, 120); }
  if (step.phase === "work" && step.duration >= 20 && !run.saidHalf && left <= Math.floor(step.duration / 2)) {
    run.saidHalf = true; say("Halfway");
  }
  renderRun(left);
}

function renderRun(left) {
  const step = run.steps[run.idx];
  const next = run.steps[run.idx + 1];
  const t = run.timer;
  $("#run-phase").textContent = PHASE_LABELS[step.phase].toUpperCase();
  $("#run-time").textContent = fmt(left);
  $("#run-next").textContent = next ? "Up next: " + PHASE_LABELS[next.phase] + " " + fmt(next.duration) : "Last one — finish strong";
  $("#run-round").textContent = (step.round || "–") + "/" + t.rounds;
  $("#run-cycle").textContent = (step.cycle || "–") + "/" + t.cycles;
  const rest = run.steps.slice(run.idx + 1).reduce((s, x) => s + x.duration, 0);
  $("#run-total").textContent = fmt(left + rest);
}

function jumpTo(i) {
  run.idx = Math.max(0, i);
  if (run.idx >= run.steps.length) { finishWorkout(true); return; }
  const ms = run.steps[run.idx].duration * 1000;
  if (run.paused) run.pausedLeft = ms; else run.endAt = Date.now() + ms;
  onStepStart();
  renderRun(run.steps[run.idx].duration);
}

$("#btn-run-skip").onclick = () => jumpTo(run.idx + 1);
$("#btn-run-back").onclick = () => {
  // more than 2s into a step: restart it; otherwise go to the previous step
  const step = run.steps[run.idx];
  const leftMs = run.paused ? run.pausedLeft : run.endAt - Date.now();
  const elapsed = step.duration * 1000 - leftMs;
  jumpTo(elapsed > 2000 ? run.idx : run.idx - 1);
};
$("#btn-run-pause").onclick = () => {
  if (!run.paused) {
    run.paused = true;
    run.pausedLeft = run.endAt - Date.now();
    $("#btn-run-pause").textContent = "▶";
    say("Paused");
  } else {
    unlockAudio();
    run.paused = false;
    run.endAt = Date.now() + run.pausedLeft;
    $("#btn-run-pause").textContent = "❚❚";
    say("Go");
  }
};
$("#btn-run-close").onclick = () => {
  if (confirm("Stop this workout?")) finishWorkout(false);
};

function finishWorkout(completed) {
  clearInterval(run.loop);
  run.active = false;
  releaseAwake();
  const seconds = Math.round((Date.now() - run.startedAt) / 1000);
  const history = load(KEY_HISTORY, []);
  history.unshift({ name: run.timer.name, date: new Date().toISOString(), seconds, completed });
  save(KEY_HISTORY, history.slice(0, 200));
  if (completed) {
    $("#run").dataset.phase = "done";
    $("#run-phase").textContent = "DONE";
    $("#run-time").textContent = fmt(seconds);
    $("#run-next").textContent = "Great work";
    beep(1320, 200); setTimeout(() => beep(1760, 400), 220);
    say("Workout complete. Great work.", 700);
    setTimeout(() => { if (!run.active) { stopKeepAlive(); show("home"); } }, 4500);
  } else {
    clearTimeout(sayTimer);
    speechSynthesis?.cancel();
    stopKeepAlive();
    show("home");
  }
}

/* ---------- stopwatch ---------- */
const sw = { running: false, start: 0, elapsed: 0, laps: [], raf: null };
function swNow() { return sw.elapsed + (sw.running ? Date.now() - sw.start : 0); }
function fmtMs(ms) { return fmt(Math.floor(ms / 1000)) + "." + Math.floor((ms % 1000) / 100); }
function swRender() {
  $("#sw-time").textContent = fmtMs(swNow());
  if (sw.running) sw.raf = requestAnimationFrame(swRender);
}
function swRenderLaps() {
  const ol = $("#sw-laps"); ol.innerHTML = "";
  sw.laps.forEach((lap, i) => {
    const li = el("li");
    li.append(el("span", null, "Lap " + (sw.laps.length - i)), el("span", "mono", fmtMs(lap)));
    ol.append(li);
  });
}
$("#btn-sw-start").onclick = () => {
  if (sw.running) { sw.elapsed = swNow(); sw.running = false; cancelAnimationFrame(sw.raf); releaseAwake(); }
  else { sw.start = Date.now(); sw.running = true; keepAwake(); swRender(); }
  $("#btn-sw-start").textContent = sw.running ? "Stop" : "Start";
  $("#btn-sw-lap").textContent = sw.running ? "Lap" : "Reset";
};
$("#btn-sw-lap").onclick = () => {
  if (sw.running) {
    const total = swNow();
    const prev = sw.laps.reduce((a, b) => a + b, 0);
    sw.laps.unshift(total - prev);
  } else { sw.elapsed = 0; sw.laps = []; swRender(); }
  swRenderLaps();
};
$("#btn-stopwatch").onclick = () => { swRender(); show("stopwatch"); };
$("#btn-sw-close").onclick = () => show("home");

/* ---------- history ---------- */
function renderHistory() {
  const ul = $("#history-list"); ul.innerHTML = "";
  const history = load(KEY_HISTORY, []);
  if (!history.length) ul.append(el("li", "empty", "No workouts yet."));
  for (const h of history) {
    const li = el("li");
    const top = el("div", "top");
    top.append(el("span", null, h.name), el("span", "mono", fmt(h.seconds)));
    const d = new Date(h.date);
    li.append(top, el("div", "sub", d.toLocaleDateString() + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + (h.completed ? "" : " · stopped early")));
    ul.append(li);
  }
}
$("#btn-history").onclick = () => { renderHistory(); show("history"); };
$("#btn-history-close").onclick = () => show("home");
$("#btn-history-clear").onclick = () => {
  if (confirm("Clear all workout history?")) { save(KEY_HISTORY, []); renderHistory(); }
};

/* ---------- start ---------- */
renderHome();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
