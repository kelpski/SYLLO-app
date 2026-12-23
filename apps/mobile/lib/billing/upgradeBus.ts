/** Fired whenever any API call answers `subscription_required` → the calm upgrade sheet. Pure. */
type Listener = (feature: string | null) => void;
const listeners = new Set<Listener>();

export function onSubscriptionRequired(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function emitSubscriptionRequired(feature: string | null = null): void {
  for (const l of listeners) l(feature);
}
