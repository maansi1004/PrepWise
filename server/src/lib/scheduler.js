// Simplified SM-2 spaced repetition.
// Pure function: no DB, no clock side effects (pass `now` to test deterministically).

export const MIN_EASE = 1.3;
export const RATINGS = ['again', 'hard', 'good', 'easy'];

export function computeNextSchedule({ rating, easeFactor, intervalDays, now = new Date() }) {
  if (!RATINGS.includes(rating)) {
    throw new Error(`Invalid rating: ${rating}`);
  }

  let newEase = easeFactor;
  let newInterval;

  if (rating === 'again') {
    newInterval = 1;
    newEase = Math.max(MIN_EASE, easeFactor - 0.2);
  } else {
    newInterval = intervalDays === 0 ? 1 : Math.max(1, Math.round(intervalDays * easeFactor));
    if (rating === 'hard') newEase = Math.max(MIN_EASE, easeFactor - 0.15);
    if (rating === 'easy') newEase = easeFactor + 0.15;
    // 'good' leaves the ease factor unchanged
  }

  const nextReviewDate = new Date(now);
  nextReviewDate.setDate(nextReviewDate.getDate() + newInterval);

  return {
    easeFactor: Math.round(newEase * 100) / 100,
    intervalDays: newInterval,
    nextReviewDate,
  };
}
