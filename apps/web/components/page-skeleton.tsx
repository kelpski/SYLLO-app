
import { Skeleton } from "@syllo/ui";
/** Shared `loading.tsx` skeleton for app routes. */
export default function PageSkeleton() {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-8">
      <span className="sr-only">Loading…</span>
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, n) => (
          <Skeleton key={`skeleton-${n}`} className="h-32 rounded-2xl" />
        ))}
      </div>
    </div>
  );
}
