"use client";

import { useLayoutEffect, useRef, type ComponentProps } from "react";

export function AutoTextarea({ minRows = 1, className, onInput, style, ...rest }: ComponentProps<"textarea"> & { minRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit, [rest.value, rest.defaultValue]);
  return (
    <textarea
      ref={ref}
      rows={minRows}
      className={className}
      style={{ overflow: "hidden", ...style, resize: "none" }}
      onInput={(e) => { fit(); onInput?.(e); }}
      {...rest}
    />
  );
}
