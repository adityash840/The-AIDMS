import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Standard page frame. Put DB-reading async components inside `children`;
 * they stream behind the skeleton (required by Next 16 cacheComponents).
 * Each async data component must call `await connection()` before DB reads.
 */
export function PageShell({
  title,
  description,
  actions,
  children,
  fallback,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8">
      <div className="animate-rise mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl md:text-4xl">{title}</h1>
          {description && <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      <Suspense fallback={fallback ?? <GridSkeleton />}><div className="animate-rise [animation-delay:80ms]">{children}</div></Suspense>
    </div>
  );
}

export function GridSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: cards }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}

export function ComingSoon({ what }: { what: string }) {
  return (
    <div className="grid place-items-center rounded-xl border border-dashed p-16 text-center">
      <div>
        <p className="text-sm font-medium">{what}</p>
        <p className="mt-1 text-sm text-muted-foreground">Scaffolded, to be built during the hackathon.</p>
      </div>
    </div>
  );
}
