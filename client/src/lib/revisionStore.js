import { useState, useEffect } from 'react';
import { isMarkedOrDue } from './format';

let markedIds = new Set();
let initialized = false;
const listeners = new Set();

function emit() {
  for (const fn of listeners) fn();
}

// Replace full marked set when GET /revision completes.
export function syncRevisionQueue(list) {
  if (!Array.isArray(list)) return;
  const next = new Set();
  for (const r of list) {
    if (r?.id && r?.categoryId && isMarkedOrDue(r)) next.add(r.id);
  }
  markedIds = next;
  initialized = true;
  emit();
}

// Merge marked status for resources within one category without wiping other categories.
export function syncCategoryResources(list) {
  if (!Array.isArray(list)) return;
  const next = new Set(markedIds);
  for (const r of list) {
    if (!r?.id) continue;
    if (isMarkedOrDue(r)) next.add(r.id);
    else next.delete(r.id);
  }
  markedIds = next;
  initialized = true;
  emit();
}

// Immediately reflect a single card rating (Again/Hard -> marked; Good/Easy -> cleared).
export function syncResourceRating(resource) {
  if (!resource?.id) return;
  const next = new Set(markedIds);
  if (isMarkedOrDue(resource)) next.add(resource.id);
  else next.delete(resource.id);
  markedIds = next;
  initialized = true;
  emit();
}

export function removeMarkedResource(id) {
  if (!id || !markedIds.has(id)) return;
  const next = new Set(markedIds);
  next.delete(id);
  markedIds = next;
  emit();
}

export function resetRevisionStore() {
  markedIds = new Set();
  initialized = false;
  emit();
}

export function useMarkedReviewCount() {
  const [count, setCount] = useState(() => (initialized ? markedIds.size : null));

  useEffect(() => {
    const update = () => setCount(initialized ? markedIds.size : null);
    update();
    listeners.add(update);
    return () => listeners.delete(update);
  }, []);

  return count;
}
