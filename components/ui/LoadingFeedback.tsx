import { BrandBars } from "./BrandBars";
import { Skeleton } from "./index";

export function LoadingStatus({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <BrandBars loading height={16} width={2.5} gap={2} className="shrink-0" />
      {label}
    </span>
  );
}

/** A quiet "still loading" note for a section title line: takes no extra height, so removing it moves nothing. */
export function LoadingMore({ label }: { label: string }) {
  return (
    <span className="mb-1 text-12 text-faint">
      <LoadingStatus label={label} />
    </span>
  );
}

export function LoadingScreen({ label }: { label: string }) {
  return (
    <div className="grid min-h-dvh place-items-center px-5 text-center text-sm text-muted">
      <LoadingStatus label={label} />
    </div>
  );
}

export function LoadingRows({ label, count = 3 }: { label: string; count?: number }) {
  return (
    <div role="progressbar" aria-label={label} className="divide-y-[0.5px] divide-line">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-3 py-3">
          <Skeleton className="size-[34px] shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-36 max-w-full" />
            <Skeleton className="h-3 w-24 max-w-full" />
          </div>
          <Skeleton className="h-7 w-12 shrink-0" />
        </div>
      ))}
    </div>
  );
}
