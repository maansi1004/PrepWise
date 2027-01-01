import { useState, useEffect } from 'react';

let reminders = [];
let dismissedIds = new Set();
let browserNotifiedIds = new Set();
let activeUserKey = 'guest';
let wakeupTimer = null;
const listeners = new Set();

function storageKeyFor(userKey) {
  return `prepall_reminders_cache_${userKey || activeUserKey || 'guest'}`;
}

function persistCache() {
  try {
    localStorage.setItem(storageKeyFor(activeUserKey), JSON.stringify(reminders));
  } catch {
    // Ignore private-browsing storage quota issues.
  }
}

function fireDesktopNotifications(nowMs = Date.now()) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;

  for (const r of reminders) {
    if (r.completed || dismissedIds.has(r.id) || browserNotifiedIds.has(r.id)) continue;
    const dueMs = new Date(r.remindAt).getTime();
    if (!Number.isNaN(dueMs) && dueMs <= nowMs) {
      browserNotifiedIds.add(r.id);
      try {
        new window.Notification('PrepAll Reminder', { body: r.title });
      } catch {
        // Ignore Notification constructor errors on mobile browsers.
      }
    }
  }
}

function scheduleNextWakeup() {
  if (wakeupTimer) {
    clearTimeout(wakeupTimer);
    wakeupTimer = null;
  }

  const nowMs = Date.now();
  let nextDueMs = Infinity;

  for (const r of reminders) {
    if (r.completed) continue;
    const dueMs = new Date(r.remindAt).getTime();
    if (!Number.isNaN(dueMs) && dueMs > nowMs && dueMs < nextDueMs) {
      nextDueMs = dueMs;
    }
  }

  if (Number.isFinite(nextDueMs)) {
    // Wake up right at the due timestamp (capped to 60s chunks so system sleep drift recovers fast).
    const delay = Math.max(50, Math.min(nextDueMs - nowMs + 25, 60000));
    wakeupTimer = setTimeout(() => {
      fireDesktopNotifications(Date.now());
      scheduleNextWakeup();
      emit();
    }, delay);
  }
}

function emit() {
  const snapshot = getReminderSnapshot();
  for (const fn of listeners) fn(snapshot);
}

export function isValidReminderRow(r) {
  return Boolean(r && r.id && typeof r.title === 'string' && typeof r.remindAt === 'string');
}

export function hydrateRemindersCache(userKey = 'guest') {
  activeUserKey = userKey || 'guest';
  if (reminders.length > 0) return;
  try {
    const raw = localStorage.getItem(storageKeyFor(activeUserKey));
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      reminders = parsed.filter(isValidReminderRow);
      fireDesktopNotifications(Date.now());
      scheduleNextWakeup();
      emit();
    }
  } catch {
    // Ignore malformed cache entries.
  }
}

export function syncReminders(list, userKey) {
  if (userKey) activeUserKey = userKey;
  if (!Array.isArray(list)) return;
  reminders = list.filter(isValidReminderRow);
  persistCache();
  fireDesktopNotifications(Date.now());
  scheduleNextWakeup();
  emit();
}

export function upsertReminder(item, userKey) {
  if (userKey) activeUserKey = userKey;
  if (!isValidReminderRow(item)) return;
  // Re-scheduling or snoozing clears any prior session dismissal & notification lock.
  dismissedIds.delete(item.id);
  if (new Date(item.remindAt).getTime() > Date.now()) {
    browserNotifiedIds.delete(item.id);
  }
  const idx = reminders.findIndex((r) => r.id === item.id);
  if (idx >= 0) {
    reminders = reminders.map((r) => (r.id === item.id ? item : r));
  } else {
    reminders = [...reminders, item];
  }
  persistCache();
  fireDesktopNotifications(Date.now());
  scheduleNextWakeup();
  emit();
}

export function removeReminder(id) {
  reminders = reminders.filter((r) => r.id !== id);
  dismissedIds.delete(id);
  browserNotifiedIds.delete(id);
  persistCache();
  scheduleNextWakeup();
  emit();
}

export function dismissReminderPopup(id) {
  dismissedIds.add(id);
  emit();
}

export function resetReminderStore() {
  if (wakeupTimer) {
    clearTimeout(wakeupTimer);
    wakeupTimer = null;
  }
  reminders = [];
  dismissedIds = new Set();
  browserNotifiedIds = new Set();
  emit();
}

export function getReminderSnapshot(nowMs = Date.now()) {
  const duePopups = reminders
    .filter((r) => {
      if (r.completed || dismissedIds.has(r.id)) return false;
      const ms = new Date(r.remindAt).getTime();
      return !Number.isNaN(ms) && ms <= nowMs;
    })
    .sort((a, b) => new Date(a.remindAt) - new Date(b.remindAt));

  const activeCount = reminders.filter((r) => !r.completed).length;

  return {
    reminders: [...reminders],
    duePopups,
    activeCount,
  };
}

export function useReminderStore(userKey) {
  const [snap, setSnap] = useState(() => getReminderSnapshot());

  useEffect(() => {
    if (userKey) hydrateRemindersCache(userKey);
    const handler = (next) => setSnap(next);
    listeners.add(handler);
    setSnap(getReminderSnapshot());
    return () => listeners.delete(handler);
  }, [userKey]);

  return snap;
}

// Formats a Date into local YYYY-MM-DDTHH:mm for <input type="datetime-local">
export function toDateTimeLocalValue(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function formatReminderDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatReminderRelative(iso, now = new Date()) {
  const diffMs = new Date(iso).getTime() - now.getTime();
  if (Number.isNaN(diffMs)) return '';
  if (diffMs <= 0) return 'Due now';
  const totalMins = Math.ceil(diffMs / 60000);
  if (totalMins < 60) return `in ${totalMins}m`;
  const totalHours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `in ${totalHours}h ${remMins}m` : `in ${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `in ${days}d ${remHours}h` : `in ${days} day${days === 1 ? '' : 's'}`;
}
