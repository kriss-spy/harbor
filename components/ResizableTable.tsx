"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

type Column = { id: string; label: string; className?: string };
type Widths = Record<string, number>;
const STORAGE_KEY = "harbor:table-widths:v1";
const MAX_WIDTH = 1600;
const ARROW_WIDTH = 32;
const minimum = (id: string) => (id === "project" ? 180 : 80);
const clamp = (id: string, width: number) =>
  Math.round(Math.max(minimum(id), Math.min(MAX_WIDTH, width)));
const fallback = (column: Column) =>
  column.id === "project"
    ? 340
    : clamp(column.id, Math.max(120, column.label.length * 8 + 40));

function headerWidth(handle: HTMLElement) {
  return handle.parentElement!.getBoundingClientRect().width;
}

function resize(widths: Widths, id: string, rendered: number, delta: number) {
  // Stretching the last column to fill the table must not increase its
  // saved minimum when the user drags left or clicks without moving.
  const start = delta > 0 ? rendered : widths[id];
  return { ...widths, [id]: clamp(id, start + delta) };
}

export function ResizableTable({
  columns,
  layoutKey,
  children,
}: {
  columns: Column[];
  layoutKey: string;
  children: ReactNode;
}) {
  const storageKey = layoutKey + ":widths";
  const table = useRef<HTMLTableElement>(null);
  const [widths, setWidths] = useState<Widths>({});
  const [loaded, setLoaded] = useState(false);
  const [resizing, setResizing] = useState(false);
  const drag = useRef<{
    id: string;
    pointer: number;
    x: number;
    width: number;
    widths: Widths;
  } | null>(null);

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem(storageKey) ??
          (layoutKey === "harbor:layout:v2:owner"
            ? localStorage.getItem(STORAGE_KEY)
            : null) ??
          "{}",
      );
      if (stored && typeof stored === "object" && !Array.isArray(stored)) {
        setWidths(
          Object.fromEntries(
            Object.entries(stored)
              .filter(
                ([, width]) =>
                  typeof width === "number" && Number.isFinite(width),
              )
              .map(([id, width]) => [id, clamp(id, width as number)]),
          ),
        );
      }
    } catch {
      /* Use automatic sizing when storage is blocked or invalid. */
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded || resizing) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(widths));
    } catch {
      /* Resizing remains available without storage. */
    }
  }, [widths, loaded, resizing, storageKey]);

  const fixed = Object.keys(widths).length > 0;
  const fillColumn = columns.at(-1);

  const snapshot = (): Widths => {
    const next = { ...widths };
    columns.forEach((column, index) => {
      if (fixed) {
        next[column.id] ??= fallback(column);
        return;
      }
      const header = table.current?.tHead?.rows[0]?.cells[index];
      next[column.id] = clamp(
        column.id,
        header?.getBoundingClientRect().width ?? fallback(column),
      );
    });
    return next;
  };

  const fit = (id: string) => {
    const source = table.current;
    if (!source) return;
    const index = columns.findIndex((column) => column.id === id);
    const next = snapshot();
    const measure = document.createElement("table");
    Object.assign(measure.style, {
      position: "absolute",
      left: "0",
      top: "0",
      visibility: "hidden",
      pointerEvents: "none",
      width: "max-content",
      minWidth: "0",
      tableLayout: "auto",
    });
    measure.setAttribute("aria-hidden", "true");
    const body = measure.createTBody();
    const cells = [
      source.tHead?.rows[0]?.cells[index],
      ...Array.from(
        source.querySelectorAll<HTMLTableRowElement>(".project-row"),
      ).map((row) => row.cells[index]),
    ];
    for (const cell of cells) {
      if (!cell) continue;
      const copy = cell.cloneNode(true) as HTMLTableCellElement;
      copy.querySelector(".column-resize")?.remove();
      if (id === "project")
        copy
          .querySelectorAll(".project-cell small")
          .forEach((description) => description.remove());
      Object.assign(copy.style, {
        width: "auto",
        minWidth: "0",
        whiteSpace: "nowrap",
      });
      copy
        .querySelectorAll<HTMLElement>(
          ".project-cell, .project-cell > span:last-child, .project-cell strong, .project-cell small",
        )
        .forEach((element) => {
          Object.assign(element.style, {
            width: "auto",
            maxWidth: "none",
            flex: "none",
            whiteSpace: "nowrap",
          });
        });
      copy
        .querySelectorAll<HTMLElement>(".table-metadata")
        .forEach((element) => {
          element.style.width = "max-content";
          element.style.maxWidth = "none";
        });
      body.insertRow().append(copy);
    }
    document.body.append(measure);
    try {
      next[id] = clamp(id, Math.ceil(measure.getBoundingClientRect().width));
      setWidths(next);
    } finally {
      measure.remove();
    }
  };

  const minWidth = columns.reduce(
    (sum, column) => sum + (widths[column.id] ?? fallback(column)),
    ARROW_WIDTH,
  );

  return (
    <table
      ref={table}
      className={
        "resizable-table" +
        (fixed ? " is-sized" : "") +
        (resizing ? " is-resizing" : "")
      }
      style={
        fixed ? { tableLayout: "fixed", width: "100%", minWidth } : undefined
      }
    >
      <colgroup>
        {columns.map((column) => (
          <col
            key={column.id}
            style={
              fixed && column !== fillColumn
                ? { width: widths[column.id] ?? fallback(column) }
                : undefined
            }
          />
        ))}
        <col style={{ width: ARROW_WIDTH }} />
      </colgroup>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.id} className={column.className}>
              <span className="column-label">{column.label}</span>
              <div
                className="column-resize"
                role="separator"
                tabIndex={0}
                aria-label={`Resize ${column.label} column`}
                aria-orientation="vertical"
                aria-valuemin={minimum(column.id)}
                aria-valuemax={MAX_WIDTH}
                aria-valuenow={widths[column.id] ?? fallback(column)}
                title="Drag to resize · Double-click to fit · Arrow keys to resize · Enter to fit"
                onPointerDown={(event) => {
                  if (event.button !== 0 || !event.isPrimary) return;
                  const next = snapshot();
                  drag.current = {
                    id: column.id,
                    pointer: event.pointerId,
                    x: event.clientX,
                    width: headerWidth(event.currentTarget),
                    widths: next,
                  };
                  event.currentTarget.setPointerCapture(event.pointerId);
                  event.currentTarget.focus();
                  setWidths(next);
                  setResizing(true);
                }}
                onPointerMove={(event) => {
                  const current = drag.current;
                  if (!current || current.pointer !== event.pointerId) return;
                  setWidths(
                    resize(
                      current.widths,
                      current.id,
                      current.width,
                      event.clientX - current.x,
                    ),
                  );
                }}
                onPointerUp={() => {
                  drag.current = null;
                  setResizing(false);
                }}
                onPointerCancel={() => {
                  if (drag.current) setWidths(drag.current.widths);
                  drag.current = null;
                  setResizing(false);
                }}
                onLostPointerCapture={() => {
                  drag.current = null;
                  setResizing(false);
                }}
                onDoubleClick={() => fit(column.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    fit(column.id);
                  } else if (
                    event.key === "ArrowLeft" ||
                    event.key === "ArrowRight"
                  ) {
                    event.preventDefault();
                    setWidths(
                      resize(
                        snapshot(),
                        column.id,
                        headerWidth(event.currentTarget),
                        (event.key === "ArrowLeft" ? -1 : 1) *
                          (event.shiftKey ? 50 : 10),
                      ),
                    );
                  } else if (event.key === "Escape" && drag.current) {
                    setWidths(drag.current.widths);
                    drag.current = null;
                    setResizing(false);
                  }
                }}
              />
            </th>
          ))}
          <th className="row-arrow" />
        </tr>
      </thead>
      {children}
    </table>
  );
}
