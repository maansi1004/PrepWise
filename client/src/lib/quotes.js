// Curated daily motivational quotes for builders, engineers, and interview prep.
// Rotates deterministically once per local calendar day.

export const DAILY_QUOTES = [
  { text: 'We are what we repeatedly do. Excellence, then, is not an act, but a habit.', author: 'Will Durant' },
  { text: 'It always seems impossible until it is done.', author: 'Nelson Mandela' },
  { text: 'First, solve the problem. Then, write the code.', author: 'John Johnson' },
  { text: 'Success is the sum of small efforts, repeated day in and day out.', author: 'Robert Collier' },
  { text: 'The secret of getting ahead is getting started.', author: 'Mark Twain' },
  { text: 'Simplicity is prerequisite for reliability.', author: 'Edsger W. Dijkstra' },
  { text: 'Do not judge each day by the harvest you reap but by the seeds that you plant.', author: 'Robert Louis Stevenson' },
  { text: 'Talk is cheap. Show me the code.', author: 'Linus Torvalds' },
  { text: 'Amateurs sit and wait for inspiration; the rest of us just get up and go to work.', author: 'Stephen King' },
  { text: 'Focus is a matter of deciding what things you are not going to do.', author: 'John Carmack' },
  { text: 'Small daily improvements over time lead to stunning results.', author: 'Robin Sharma' },
  { text: 'Make it work, make it right, make it fast.', author: 'Kent Beck' },
  { text: 'Discipline is choosing between what you want now and what you want most.', author: 'Abraham Lincoln' },
  { text: 'The only way to learn a new programming language is by writing programs in it.', author: 'Dennis Ritchie' },
  { text: 'You do not rise to the level of your goals. You fall to the level of your systems.', author: 'James Clear' },
  { text: 'What I cannot create, I do not understand.', author: 'Richard Feynman' },
  { text: 'Start where you are. Use what you have. Do what you can.', author: 'Arthur Ashe' },
  { text: 'Programs must be written for people to read, and only incidentally for machines to execute.', author: 'Harold Abelson' },
  { text: 'Hard choices, easy life. Easy choices, hard life.', author: 'Jerzy Gregorek' },
  { text: 'Every master was once a beginner who refused to quit on a hard problem.', author: 'Study Desk Maxim' },
  { text: 'Action is the foundational key to all success.', author: 'Pablo Picasso' },
  { text: 'Consistency beats intensity when intensity cannot be sustained.', author: 'Shane Parrish' },
  { text: 'The best way to predict the future is to invent it.', author: 'Alan Kay' },
  { text: 'Confusion is the sweat of learning. Keep pushing through the edge cases.', author: 'Study Desk Maxim' },
  { text: 'Well begun is half done.', author: 'Aristotle' },
  { text: 'Knowledge isn’t free. You have to pay attention.', author: 'Richard Feynman' },
  { text: 'Shipping one real project teaches more than planning ten.', author: 'Builder’s Note' },
  { text: 'Fall seven times, stand up eight.', author: 'Japanese Proverb' },
  { text: 'Clarity of thought precedes clarity of code.', author: 'Study Desk Maxim' },
  { text: 'Luck is what happens when preparation meets opportunity.', author: 'Seneca' },
  { text: 'One solved problem today is one less surprise on interview day.', author: 'PrepAll Maxim' },
];

// Deterministic local calendar day number so the quote updates cleanly at local midnight.
export function localDaySeed(date = new Date()) {
  const utcMidnight = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor(utcMidnight / 86400000);
}

export function getDailyQuote(date = new Date()) {
  const idx = ((localDaySeed(date) % DAILY_QUOTES.length) + DAILY_QUOTES.length) % DAILY_QUOTES.length;
  return DAILY_QUOTES[idx];
}
