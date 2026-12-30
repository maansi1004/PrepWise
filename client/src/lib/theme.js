import {
  Binary, Network, Database, Cpu, Globe, MessagesSquare, Code2, Brain, BookOpen,
  Calculator, Shield, Smartphone, Palette, BarChart3, Layers, Terminal, Cloud, GitBranch,
} from 'lucide-react';

// Curated stationery palette & subtle organic tilts so cards feel hand-placed yet refined.
export const NOTE_COLORS = [
  'var(--note-yellow)',
  'var(--note-pink)',
  'var(--note-blue)',
  'var(--note-green)',
  'var(--note-orange)',
  'var(--note-lilac)',
];

export const FOLDER_COLORS = [
  '#f4dc9c',
  '#f6cbc2',
  '#c5e3f6',
  '#cdeac6',
  '#dfd5fa',
  '#fadab2',
];

export const HIGHLIGHTS = [
  'var(--hl-yellow)',
  'var(--hl-pink)',
  'var(--hl-green)',
  'var(--hl-blue)',
];

const TILTS = [-1.1, 0.9, -0.65, 1.15, -0.9, 0.7];

export const tilt = (i) => `${TILTS[i % TILTS.length]}deg`;
export const noteColor = (i) => NOTE_COLORS[i % NOTE_COLORS.length];
export const folderColor = (i) => FOLDER_COLORS[i % FOLDER_COLORS.length];

// Deterministic hash: same topic text always gets the same highlighter swatch everywhere.
export function highlightFor(text = '') {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HIGHLIGHTS[h % HIGHLIGHTS.length];
}

const ICON_RULES = [
  [/dsa|algo|data struct|leetcode|graph|tree|array|dp\b|dynamic/i, Binary],
  [/system|design|architect|scal|distributed|microservice/i, Network],
  [/db|sql|database|mongo|postgres|redis|prisma/i, Database],
  [/\bos\b|operating|kernel|process|thread|memory|linux/i, Cpu],
  [/cloud|aws|gcp|azure|docker|k8s|kubernetes|devops/i, Cloud],
  [/git|version|ci\/cd|pipeline/i, GitBranch],
  [/shell|bash|cli|terminal|unix/i, Terminal],
  [/network|cn\b|tcp|http|web|api|rest|graphql/i, Globe],
  [/behav|hr\b|soft|communic|leadership|star\b|culture/i, MessagesSquare],
  [/java|python|c\+\+|golang|rust|js|javascript|typescript|react|node|code|program/i, Code2],
  [/\bml\b|\bai\b|machine|learning|deep|llm|nlp/i, Brain],
  [/math|aptitude|quant|probab|stat|puzzle/i, Calculator],
  [/secur|crypto|auth|oauth|jwt/i, Shield],
  [/android|ios|mobile|flutter|swift/i, Smartphone],
  [/ui|ux|frontend|css|design sys/i, Palette],
  [/analytic|data sci|excel|bi\b/i, BarChart3],
  [/oop|object|pattern|solid/i, Layers],
];

export function subjectIcon(name = '') {
  return ICON_RULES.find(([re]) => re.test(name))?.[1] || BookOpen;
}

export function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 5) return 'Late-night study session';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
