import { useState, useEffect } from 'react';
import { Timer, Play, Pause, RotateCcw, X } from 'lucide-react';

const PRESETS = [
  { key: '25m', label: '25m Focus', seconds: 25 * 60 },
  { key: '45m', label: '45m Deep Work', seconds: 45 * 60 },
  { key: '5m', label: '5m Break', seconds: 5 * 60 },
];

// Module-level timer state so navigating across Notebook, Coding, Tasks & Revise never drops an active session.
let timerState = {
  preset: '25m',
  durationSec: 25 * 60,
  remainingSec: 25 * 60,
  running: false,
  endTimeMs: null,
  completed: false,
};
let tickHandle = null;
const subscribers = new Set();

function notify() {
  for (const fn of subscribers) fn({ ...timerState });
}

function stopInterval() {
  if (tickHandle) {
    clearInterval(tickHandle);
    tickHandle = null;
  }
}

function syncRemaining() {
  if (!timerState.running || !timerState.endTimeMs) return;
  const left = Math.max(0, Math.ceil((timerState.endTimeMs - Date.now()) / 1000));
  timerState.remainingSec = left;
  if (left === 0) {
    timerState.running = false;
    timerState.endTimeMs = null;
    timerState.completed = true;
    stopInterval();
  }
  notify();
}

export function startFocusTimer() {
  if (timerState.running) return;
  if (timerState.remainingSec <= 0) {
    timerState.remainingSec = timerState.durationSec;
  }
  timerState.running = true;
  timerState.completed = false;
  timerState.endTimeMs = Date.now() + timerState.remainingSec * 1000;
  stopInterval();
  tickHandle = setInterval(syncRemaining, 500);
  notify();
}

export function pauseFocusTimer() {
  if (!timerState.running) return;
  syncRemaining();
  timerState.running = false;
  timerState.endTimeMs = null;
  stopInterval();
  notify();
}

export function resetFocusTimer(nextSeconds = timerState.durationSec, presetKey = timerState.preset) {
  stopInterval();
  timerState = {
    preset: presetKey,
    durationSec: nextSeconds,
    remainingSec: nextSeconds,
    running: false,
    endTimeMs: null,
    completed: false,
  };
  notify();
}

export function formatTimerClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = String(Math.floor(s / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function useFocusTimer() {
  const [snap, setSnap] = useState(() => ({ ...timerState }));
  useEffect(() => {
    subscribers.add(setSnap);
    setSnap({ ...timerState });
    return () => subscribers.delete(setSnap);
  }, []);
  return snap;
}

export default function FocusTimerDrawer({ open, onClose }) {
  const state = useFocusTimer();

  if (!open) return null;

  return (
    <section className="focus-timer-drawer" aria-label="Desk Focus Timer">
      <div className="focus-timer-top">
        <div className="focus-timer-clock-wrap">
          <Timer size={18} />
          <span className="focus-timer-clock" aria-live="off">
            {formatTimerClock(state.remainingSec)}
          </span>
          <span className="meta">
            {state.completed
              ? 'Focus session complete! Take a short breather.'
              : state.running
                ? 'Deep-work session in progress'
                : 'Ready on your desk'}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label="Close Focus Timer"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>

      <div className="focus-timer-controls">
        <div className="focus-timer-presets" role="group" aria-label="Timer presets">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`marked-filter-chip${state.preset === p.key ? ' active' : ''}`}
              aria-pressed={state.preset === p.key}
              onClick={() => resetFocusTimer(p.seconds, p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="focus-timer-actions">
          {state.running ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm icon-btn"
              onClick={pauseFocusTimer}
            >
              <Pause size={13} /> Pause
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm icon-btn"
              onClick={startFocusTimer}
            >
              <Play size={13} /> Start Focus
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm icon-btn"
            onClick={() => resetFocusTimer()}
          >
            <RotateCcw size={13} /> Reset
          </button>
        </div>
      </div>
    </section>
  );
}
