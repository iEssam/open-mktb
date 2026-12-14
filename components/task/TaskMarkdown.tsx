"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, Copy } from "lucide-react";
import { cx } from "@/components/ui";

function markdownHeading(Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6", size?: string) {
  return function MarkdownHeading({ children }: { children?: ReactNode }) {
    return <Tag dir="auto" className={cx("text-start leading-snug font-bold", size)}>{children}</Tag>;
  };
}

const markdownHeadings = {
  h1: markdownHeading("h1", "text-em-1.25"),
  h2: markdownHeading("h2", "text-em-1.125"),
  h3: markdownHeading("h3"),
  h4: markdownHeading("h4"),
  h5: markdownHeading("h5"),
  h6: markdownHeading("h6"),
};

export function TaskMarkdown({ text, mentions = [], mine = false, copy = "never" }: { text: string; mentions?: string[]; mine?: boolean; copy?: "long" | "never" }) {
  const t = useTranslations("taskSheet");
  const contentId = useId();
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const collapsed = long && !expanded;
  useEffect(() => {
    const element = content.current;
    const clip = viewport.current;
    if (!element || !clip || !collapsed) return;
    const controls = element.querySelectorAll<HTMLElement>("a, button, input, [tabindex]");
    const update = () => {
      const bounds = clip.getBoundingClientRect();
      const style = getComputedStyle(clip);
      const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5 || 24;
      const fadeStart = bounds.bottom - 2 * line;
      controls.forEach((control) => {
        control.inert = control.getBoundingClientRect().bottom > fadeStart;
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(clip);
    observer.observe(element);
    return () => {
      observer.disconnect();
      controls.forEach((control) => { control.inert = false; });
    };
  }, [collapsed, text]);
  useEffect(() => {
    const element = content.current;
    if (!element) return;
    const measure = () => setLong(element.scrollHeight > 240);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);

  const highlight = (children: React.ReactNode): React.ReactNode => {
    if (typeof children !== "string" || !mentions.length) return children;
    const names = [...mentions].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const parts = children.split(new RegExp(`(@(?:${names.join("|")}))`, "g"));
    return parts.map((part, i) => part.startsWith("@") && mentions.includes(part.slice(1))
      ? <b key={i} className={cx("rounded px-0.5 font-medium", mine ? "bg-bg/15" : "bg-blue/12 text-blue")}>{part}</b> : part);
  };

  const paragraphLines = (children: ReactNode) => {
    const lines: ReactNode[][] = [[]];
    for (const child of Array.isArray(children) ? children : [children]) {
      if (typeof child !== "string") { lines[lines.length - 1].push(child); continue; }
      const parts = child.split("\n");
      parts.forEach((part, index) => {
        if (index) lines.push([]);
        lines[lines.length - 1].push(highlight(part));
      });
    }
    return lines.map((line, index) => <span key={index} dir="auto" className="block text-start">{line}</span>);
  };

  const toggleExpanded = () => {
    setExpanded(!expanded);
    if (expanded) {
      requestAnimationFrame(() => toggle.current?.scrollIntoView({ block: "nearest" }));
    } else {
      viewport.current?.focus({ preventScroll: true });
    }
  };

  return <div className="min-w-0 max-w-full">
    <div ref={viewport} id={contentId} tabIndex={long ? -1 : undefined} role={long ? "region" : undefined} aria-label={long ? t("expandedContent") : undefined} className={cx("min-w-0 max-w-full", collapsed && "max-h-[240px] overflow-clip [mask-image:linear-gradient(to_top,transparent,black_2lh)]")}>
      <div ref={content} className={cx(
        "flow-root min-w-0 max-w-full wrap-anywhere [&>*+*]:mt-3 [&>:is(h1,h2,h3,h4,h5,h6):not(:first-child)]:mt-5",
        "[&_p]:whitespace-pre-wrap [&_ul]:list-disc [&_ul]:ps-5 [&_ol]:list-decimal [&_ol]:ps-5 [&_li+li]:mt-1 [&_li>p+p]:mt-2",
        "[&_a]:underline [&_a]:underline-offset-2 [&_blockquote]:border-s-2 [&_blockquote]:border-current [&_blockquote]:ps-3 [&_blockquote]:opacity-75",
        "[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-black/10 [&_pre]:p-3 [&_pre]:text-start [&_pre]:text-13 [&_pre]:leading-6 [&_code]:[direction:ltr] [&_code]:[unicode-bidi:isolate]",
        "[&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_th]:border [&_th]:border-line [&_th]:px-2 [&_td]:border [&_td]:border-line [&_td]:px-2",
      )}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
          ...markdownHeadings,
          p: ({ children }) => <p>{paragraphLines(children)}</p>,
          ol: ({ children, start }) => <ol dir="auto" start={start} className="text-start">{children}</ol>,
          ul: ({ children }) => <ul dir="auto" className="text-start">{children}</ul>,
          li: ({ children }) => <li dir="auto" className="text-start">{children}</li>,
          a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
          pre: ({ children }) => <pre dir="ltr" tabIndex={0}>{children}</pre>,
        }}>{text}</ReactMarkdown>
      </div>
    </div>
    {long && <div className={cx("mt-2 grid items-center gap-y-1", copy === "long" && "grid-cols-[1fr_auto_1fr]")}>
      <button
        ref={toggle}
        type="button"
        onClick={toggleExpanded}
        aria-controls={contentId}
        aria-expanded={expanded}
        className={cx(
          "inline-flex min-h-10 items-center justify-center gap-2 justify-self-center rounded-full px-4 py-1.5 text-14 font-semibold transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current",
          mine ? "bg-bg text-text" : "bg-text text-bg",
          copy === "long" && "col-start-2",
        )}
      >
        {expanded ? t("showLessText") : t("showMoreText")}
        <ChevronDown size={16} aria-hidden="true" className={expanded ? "rotate-180" : undefined} />
      </button>
      {copy === "long" && <div className="col-start-3 justify-self-end"><CopyTextButton text={text} /></div>}
    </div>}
  </div>;
}

export function CopyTextButton({ text }: { text: string }) {
  const t = useTranslations("taskSheet");
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  };
  const label = status === "copied" ? t("copiedText") : status === "error" ? t("copyFailed") : t("copyText");
  return <>
    <button type="button" onClick={copyText} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-12 font-medium opacity-70 transition hover:opacity-100" aria-label={t("copyText")}>
      {status === "copied" ? <Check size={13} /> : <Copy size={13} />}<span>{label}</span>
    </button>
    <span className="sr-only" role="status">{status === "idle" ? "" : label}</span>
  </>;
}
