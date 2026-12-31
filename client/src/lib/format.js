export function errorMessage(err, fallback = 'Something went wrong') {
  return err?.response?.data?.error || err?.message || fallback;
}

export function todayLocalISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDay(isoDay) {
  // Noon avoids off-by-one days when the viewer's timezone differs from UTC.
  return new Date(`${isoDay}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'long', month: 'short', day: 'numeric',
  });
}

// Explicitly rated Hard or Again: due immediately with intervalDays === 0.
export function isMarkedForReview(r, now = new Date()) {
  if (!r?.dateRevised || !r?.nextReviewDate) return false;
  return r.intervalDays === 0 && new Date(r.nextReviewDate) <= now;
}

// Needs active revision: either marked Hard/Again or a previously reviewed card whose due date arrived.
// Excludes brand-new untouched cards (dateRevised === null) so counts reflect cards needing revision.
export function isMarkedOrDue(r, now = new Date()) {
  if (!r?.dateRevised || !r?.nextReviewDate) return false;
  return new Date(r.nextReviewDate) <= now;
}

// "marked for review" / "due now" / "next review in 3 days" / "not reviewed yet" for a resource row
export function reviewLabel(r, now = new Date()) {
  if (!r.nextReviewDate) return 'not reviewed yet';
  if (isMarkedForReview(r, now)) return 'marked for review';
  const ms = new Date(r.nextReviewDate) - now;
  if (ms <= 0) return 'due now';
  const days = Math.ceil(ms / 86400000);
  return `next review in ${days} day${days === 1 ? '' : 's'}`;
}
