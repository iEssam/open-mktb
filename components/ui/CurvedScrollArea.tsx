"use client";

import { useId, useRef, type ComponentProps } from "react";
import { useTranslations } from "next-intl";
import { CurvedScrollbar } from "./CurvedScrollbar";

export function CurvedScrollArea({ children, className = "", viewportClassName = "", contentClassName = "", viewportProps, label, minWidth = 640, ...rest }: ComponentProps<"div"> & {
  label: string;
  viewportClassName?: string;
  contentClassName?: string;
  minWidth?: number;
  viewportProps?: Omit<ComponentProps<"div">, "children" | "ref" | "className">;
}) {
  const t = useTranslations("common");
  const viewportRef = useRef<HTMLDivElement>(null);
  const generatedId = useId();
  const id = viewportProps?.id ?? generatedId;
  return (
    <div {...rest} className={`curved-scroll-area ${className}`}>
      <div role="region" aria-label={label} tabIndex={0} {...viewportProps} ref={viewportRef} id={id} className={`curved-scroll-viewport ${viewportClassName}`}>
        <div className={contentClassName || undefined}>{children}</div>
      </div>
      <CurvedScrollbar viewportRef={viewportRef} controls={id} label={t("scrollRegion", { label })} minWidth={minWidth} />
    </div>
  );
}
