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
  const nextReviewDate = new Date(now);

  if (rating === 'again') {
    // Failed recall: flag immediately for active revision and lower ease.
    newInterval = 0;
    newEase = Math.max(MIN_EASE, easeFactor - 0.2);
  } else if (rating === 'hard') {
    // Struggled recall: keep marked for active revision (due now) and lower ease
    // until the learner confidently rates it "good" or "easy".
    newInterval = 0;
    newEase = Math.max(MIN_EASE, easeFactor - 0.15);
  } else {
    newInterval = intervalDays === 0 ? 1 : Math.max(1, Math.round(intervalDays * easeFactor));
    if (rating === 'easy') newEase = easeFactor + 0.15;
    // 'good' leaves the ease factor unchanged
    nextReviewDate.setDate(nextReviewDate.getDate() + newInterval);
  }

  return {
    easeFactor: Math.round(newEase * 100) / 100,
    intervalDays: newInterval,
    nextReviewDate,
  };
}
