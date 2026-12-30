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

// "due now" / "next review in 3 days" / "not reviewed yet" for a resource row
export function reviewLabel(r, now = new Date()) {
  if (!r.nextReviewDate) return 'not reviewed yet';
  const ms = new Date(r.nextReviewDate) - now;
  if (ms <= 0) return 'due now';
  const days = Math.ceil(ms / 86400000);
  return `next review in ${days} day${days === 1 ? '' : 's'}`;
}
