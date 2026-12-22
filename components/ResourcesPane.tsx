"use client";

import { useEffect, useId, useState } from "react";
import {
  GripVertical,
  ArrowUpRight,
  Link2,
  MoreHorizontal,
  Pin,
  Play,
  Plus,
  X,
} from "lucide-react";
import type { Resource } from "@/lib/domain";
import {
  detectResourceLink,
  resourceKind,
  resourceIcon,
  type ResourceKind,
} from "@/lib/resources";
import { CatalogIcon } from "./ProjectIcon";
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

const kinds = [
  { key: "all", label: "All" },
  { key: "video", label: "Videos" },
  { key: "launch", label: "Launches" },
  { key: "discussion", label: "Discussions" },
  { key: "link", label: "Links" },
] as const;

function VideoEmbed({ url, title }: { url: string; title: string }) {
  const bilibili = new URL(url).hostname === "player.bilibili.com";
  const [src, setSrc] = useState(bilibili ? "" : url);
  useEffect(() => {
    if (!bilibili) return;
    const controller = new AbortController();
    async function resolvePart() {
      const player = new URL(url);
      const query = new URLSearchParams(player.search);
      player.searchParams.set("danmaku", "0");
      query.delete("autoplay");
      try {
        const response = await fetch(`/api/bilibili/part?${query}`, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(7000),
          ]),
        });
        if (response.ok) {
          const { aid, cid } = await response.json();
          if (Number.isSafeInteger(cid) && cid > 0) {
            if (Number.isSafeInteger(aid) && aid > 0)
              player.searchParams.set("aid", String(aid));
            player.searchParams.set("cid", String(cid));
          }
        }
      } catch {
        // The standard player can still resolve the video if our lookup fails.
      }
      if (!controller.signal.aborted) setSrc(player.href);
    }
    void resolvePart();
    return () => controller.abort();
  }, [bilibili, url]);
  if (!src) return <p role="status">Loading video…</p>;
  return (
    <iframe
      title={title}
      src={src}
      allow="encrypted-media; fullscreen; picture-in-picture"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}

function ResourceCard({
  resource,
  readOnly,
  onEdit,
  onPin,
  draggable,
  busy,
}: {
  onPin?: () => void;
  draggable: boolean;
  busy: boolean;
  resource: Resource;
  readOnly: boolean;
  onEdit: () => void;
}) {
  const sort = useSortable({ id: resource.id, disabled: !draggable || busy });
  const [previewing, setPreviewing] = useState(false);
  const [failed, setFailed] = useState(false);
  const previewId = useId();
  const detected = detectResourceLink(resource.url);
  const kind = resourceKind(resource.url, resource.role);
  const preview = detected?.preview;
  const host = detected
    ? new URL(detected.url).hostname.replace(/^www\./, "")
    : "";
  const provider = resource.provider || detected?.provider || "Custom";
  return (
    <article
      ref={sort.setNodeRef}
      data-dragging={sort.isDragging || undefined}
      style={{
        transform: CSS.Transform.toString(sort.transform),
        transition: sort.transition,
      }}
      className={`resource-card resource-kind-${kind}`}
    >
      <div className="resource-card-heading">
        {draggable && (
          <button
            ref={sort.setActivatorNodeRef}
            className="icon-button resource-grip"
            type="button"
            disabled={busy}
            {...sort.attributes}
            {...sort.listeners}
            aria-label={`Reorder ${resource.name}`}
            title="Hold and drag to reorder, or use Space and arrow keys"
          >
            <GripVertical size={16} />
          </button>
        )}
        <span className="resource-kind-icon" aria-hidden="true">
          <CatalogIcon id={resourceIcon(resource)} size={17} />
        </span>
        <a
          onMouseDown={
            draggable ? (e) => sort.listeners?.onMouseDown(e) : undefined
          }
          onTouchStart={
            draggable ? (e) => sort.listeners?.onTouchStart(e) : undefined
          }
          onContextMenu={
            draggable ? (event) => event.preventDefault() : undefined
          }
          draggable={false}
          href={detected?.url}
          target="_blank"
          rel="noopener noreferrer"
          className="resource-card-identity"
          title={`${resource.name}\n${resource.url}`}
        >
          <span className="resource-card-title">
            <span>{resource.name}</span>
            <ArrowUpRight size={13} aria-hidden="true" />
          </span>
          <span className="resource-card-meta">
            <span>{provider}</span>
            {resource.role && resource.role !== "Other" && (
              <span className="resource-role">{resource.role}</span>
            )}
            {host && host.toLowerCase() !== provider.toLowerCase() && (
              <span className="resource-domain" title={resource.url}>
                {host}
              </span>
            )}
          </span>
        </a>
        {onPin ? (
          <button
            type="button"
            className="icon-button resource-pin-toggle"
            aria-pressed={resource.pinned}
            disabled={busy}
            title={resource.pinned ? "Unpin from header" : "Pin to header"}
            aria-label={`${resource.pinned ? "Unpin" : "Pin"} ${resource.name} ${resource.pinned ? "from" : "to"} header`}
            onClick={onPin}
          >
            <Pin size={16} />
          </button>
        ) : (
          resource.pinned && (
            <Pin className="resource-pin" size={13} aria-label="Pinned" />
          )
        )}
        {preview && (
          <button
            type="button"
            className="icon-button resource-preview-toggle"
            aria-expanded={previewing}
            aria-controls={previewId}
            aria-label={`${previewing ? "Close preview of" : "Preview"} ${resource.name}`}
            title={previewing ? "Close preview" : "Preview video"}
            onClick={() => {
              setPreviewing(!previewing);
              setFailed(false);
            }}
          >
            {previewing ? <X size={16} /> : <Play size={16} />}
          </button>
        )}
        {!readOnly && (
          <button
            className="icon-button"
            type="button"
            aria-label={`Edit ${resource.name}`}
            title="Edit resource"
            onClick={onEdit}
          >
            <MoreHorizontal size={17} />
          </button>
        )}
      </div>
      {previewing && preview && (
        <div className="resource-video-preview" id={previewId}>
          {detected?.provider === "Bilibili" && (
            <p className="bilibili-options">
              <a href={detected.url} target="_blank" rel="noopener noreferrer">
                Open on Bilibili for sign-in and quality options{" "}
                <ArrowUpRight size={12} />
              </a>
            </p>
          )}
          {preview.type === "embed" ? (
            <VideoEmbed
              key={preview.url}
              url={preview.url}
              title={`${resource.name} video player`}
            />
          ) : (
            <video
              src={preview.url}
              controls
              preload="metadata"
              aria-label={resource.name}
              onError={() => setFailed(true)}
            />
          )}
          {detected?.provider !== "Bilibili" && (
            <p>
              {failed
                ? "This video could not be played. "
                : "If playback is unavailable, "}
              <a href={detected?.url} target="_blank" rel="noopener noreferrer">
                open the original video
                <ArrowUpRight size={12} />
              </a>
              .
            </p>
          )}
        </div>
      )}
    </article>
  );
}

export function ResourcesPane({
  resources,
  readOnly,
  onAdd,
  onPin,
  onOrder,
  busy = false,
  onEdit,
}: {
  onPin?: (r: Resource) => void;
  onOrder?: (ids: string[]) => void;
  busy?: boolean;
  resources: Resource[];
  readOnly: boolean;
  onAdd: () => void;
  onEdit: (resource: Resource) => void;
}) {
  const [filter, setFilter] = useState<"all" | ResourceKind>("all");
  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { delay: 300, tolerance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 300, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const categories = new Set(resources.map((r) => resourceKind(r.url, r.role)));
  const activeFilter = categories.size > 1 ? filter : "all";
  const visible = resources.filter(
    (r) =>
      activeFilter === "all" || resourceKind(r.url, r.role) === activeFilter,
  );
  return (
    <section className="detail-section resources-pane">
      <div className="section-heading">
        <h3>
          Resources <span>{resources.length}</span>
        </h3>
        {!readOnly && (
          <button
            className="button secondary resource-add"
            type="button"
            aria-label="Add resource"
            onClick={onAdd}
          >
            <Plus size={16} />
            Add resource
          </button>
        )}
      </div>
      {categories.size > 1 && (
        <div
          className="resource-filters"
          role="group"
          aria-label="Filter resources"
        >
          {kinds.map(({ key, label }) => {
            const count =
              key === "all"
                ? resources.length
                : resources.filter((r) => resourceKind(r.url, r.role) === key)
                    .length;
            if (!count && key !== "all" && filter !== key) return null;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={activeFilter === key}
                onClick={() => setFilter(key)}
              >
                {label}
                <span>{count}</span>
              </button>
            );
          })}
        </div>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (!onOrder || !over || active.id === over.id || busy) return;
          const ids = visible.map((r) => r.id);
          const from = ids.indexOf(String(active.id)),
            to = ids.indexOf(String(over.id));
          if (from < 0 || to < 0) return;
          const reordered = arrayMove(ids, from, to);
          const included = new Set(ids);
          let index = 0;
          onOrder(
            resources.map((r) =>
              included.has(r.id) ? reordered[index++] : r.id,
            ),
          );
        }}
      >
        <SortableContext
          items={visible.map((r) => r.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="resource-cards">
            {visible.map((resource) => (
              <ResourceCard
                key={`${resource.id}:${resource.url}`}
                resource={resource}
                readOnly={readOnly}
                busy={busy}
                draggable={!!onOrder && visible.length > 1}
                onPin={onPin && (() => onPin(resource))}
                onEdit={() => onEdit(resource)}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      {!visible.length && (
        <div className="resources-empty">
          <Link2 size={18} />
          <p>
            {resources.length
              ? "No resources in this category."
              : "No resources yet."}
          </p>
        </div>
      )}
    </section>
  );
}
