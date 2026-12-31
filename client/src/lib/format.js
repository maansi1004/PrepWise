export function errorMessage(err, fallback = 'Something went wrong') {
  return err?.response?.data?.error || err?.message || fallback;
}

export function todayLocalISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatLocalISO(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function shiftDaysISO(isoDay, deltaDays) {
  const d = new Date(`${isoDay}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return formatLocalISO(d);
}

// Returns the Monday YYYY-MM-DD of the week containing `isoDay`.
export function startOfWeekISO(isoDay = todayLocalISO()) {
  const d = new Date(`${isoDay}T12:00:00`);
  const day = d.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return formatLocalISO(d);
}

export function buildWeekDays(weekStartISO) {
  return Array.from({ length: 7 }, (_, i) => {
    const iso = shiftDaysISO(weekStartISO, i);
    const d = new Date(`${iso}T12:00:00`);
    return {
      iso,
      shortDay: d.toLocaleDateString(undefined, { weekday: 'short' }),
      dayNum: d.getDate(),
      monthShort: d.toLocaleDateString(undefined, { month: 'short' }),
    };
  });
}

export function formatWeekRange(weekStartISO) {
  const start = new Date(`${weekStartISO}T12:00:00`);
  const end = new Date(`${shiftDaysISO(weekStartISO, 6)}T12:00:00`);
  const startFmt = start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const endFmt = end.toLocaleDateString(undefined, {
    month: start.getMonth() === end.getMonth() ? undefined : 'short',
    day: 'numeric',
  });
  return `${startFmt} – ${endFmt}`;
}

export function formatDay(isoDay) {
  // Noon avoids off-by-one days when the viewer's timezone differs from UTC.
  return new Date(`${isoDay}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'long', month: 'short', day: 'numeric',
  });
}

// Explicitly rated Hard or Again: due immediately with intervalDays === 0.
export function isMarkedForReview(r, now = new Date()) {
  if (r?.status && r.status !== 'study') return false;
  if (!r?.dateRevised || !r?.nextReviewDate) return false;
  return r.intervalDays === 0 && new Date(r.nextReviewDate) <= now;
}

// Needs active revision: either marked Hard/Again or a previously reviewed card whose due date arrived.
// Excludes non-study cards (To Read, Reference, Archived) and brand-new untouched cards.
export function isMarkedOrDue(r, now = new Date()) {
  if (r?.status && r.status !== 'study') return false;
  if (!r?.dateRevised || !r?.nextReviewDate) return false;
  return new Date(r.nextReviewDate) <= now;
}

// Status or spaced-repetition badge label for a resource card.
export function reviewLabel(r, now = new Date()) {
  if (r?.status === 'to_read') return 'to read';
  if (r?.status === 'reference') return r.pinned ? 'pinned reference' : 'reference';
  if (r?.status === 'archived') return 'archived';
  if (!r?.nextReviewDate) return 'not reviewed yet';
  if (isMarkedForReview(r, now)) return 'marked for review';
  const ms = new Date(r.nextReviewDate) - now;
  if (ms <= 0) return 'due now';
  const days = Math.ceil(ms / 86400000);
  return `next review in ${days} day${days === 1 ? '' : 's'}`;
}
