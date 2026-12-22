"use client";

import { useLayoutEffect, useId, useRef, useState, type CSSProperties } from "react";
import { MetadataValue } from "./ProjectIcon";

export function TableMetadata({
  values,
  label,
  projectName,
  icons = true,
}: {
  values: string[];
  label: string;
  projectName: string;
  icons?: boolean;
}) {
  const popover = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const titleId = useId();
  const [expanded, setExpanded] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({ left: 0, top: 0, maxHeight: 320 });

  useLayoutEffect(() => {
    if (!expanded) return;
    const width = popover.current!.getBoundingClientRect().width;
    const bounds = trigger.current!.getBoundingClientRect();
    setPosition((current) => ({
      ...current,
      left: Math.max(12, Math.min(bounds.left, window.innerWidth - width - 12)),
    }));
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && popover.current?.contains(event.target))
        return;
      popover.current?.hidePopover();
    };
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [expanded]);

  if (!values.length) return <span className="unknown">—</span>;

  function positionPopover() {
    const bounds = trigger.current!.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 24);
    const below = window.innerHeight - bounds.bottom - 18;
    const above = bounds.top - 18;
    const height = Math.min(320, Math.max(below, above));
    const openBelow = below >= Math.min(320, above);
    setPosition({
      left: Math.max(12, Math.min(bounds.left, window.innerWidth - width - 12)),
      top: openBelow ? bounds.bottom + 6 : undefined,
      bottom: openBelow ? undefined : window.innerHeight - bounds.top + 6,
      maxHeight: height,
    });
  }

  return (
    <div className="table-metadata" onClick={(event) => event.stopPropagation()}>
      <button
        ref={trigger}
        type="button"
        className="table-metadata-trigger"
        aria-label={`Show all ${label.toLowerCase()} for ${projectName} (${values.length})`}
        aria-haspopup="dialog"
        aria-expanded={expanded}
        popoverTarget={popoverId}
        onClick={positionPopover}
      >
        <span className="tag">
          {icons ? (
            <MetadataValue value={values[0]} />
          ) : (
            <span className="tag-label">{values[0]}</span>
          )}
        </span>
        {values.length > 1 && (
          <span className="table-metadata-count">+{values.length - 1}</span>
        )}
      </button>
      <div
        ref={popover}
        id={popoverId}
        popover="auto"
        role="dialog"
        className="table-metadata-popover"
        aria-labelledby={titleId}
        style={position}
        onToggle={(event) => setExpanded(event.newState === "open")}
      >
        <div id={titleId} className="table-metadata-label">{label}</div>
        <ul>
          {expanded && values.map((value, index) => (
            <li key={`${value}-${index}`}>
              {icons ? <MetadataValue value={value} /> : value}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
