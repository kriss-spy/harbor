"use client";

import { useEffect, useState } from "react";
import { Folder } from "lucide-react";
import { commonGeometry, loadSymbolGeometry } from "@/lib/icon-catalog";
import {
  appearanceOf,
  iconLabel,
  metadataIcon,
  projectColors,
  type Appearance,
} from "@/lib/appearance";
export function CatalogIcon({ id, size = 17 }: { id: string; size?: number }) {
  const [geometry, setGeometry] =
    useState<Record<string, string>>(commonGeometry);
  const [loadedImage, setLoadedImage] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const valid = /^(tabler|devicon):[a-z0-9-]+$/.test(id);
  const isSymbol = valid && id.startsWith("tabler:");
  const body = isSymbol ? (geometry[id] ?? commonGeometry[id]) : undefined;
  useEffect(() => {
    if (!isSymbol || body) return;
    let active = true;
    loadSymbolGeometry()
      .then((symbols) => {
        if (active) setGeometry(symbols);
      })
      .catch(() => {
        if (active) setFailed(id);
      });
    return () => {
      active = false;
    };
  }, [id, isSymbol, body]);
  if (body)
    return (
      <svg
        className="catalog-icon"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        role="img"
        aria-label={iconLabel(id)}
        // Geometry is generated only from the pinned, checked-in Tabler assets.
        dangerouslySetInnerHTML={{ __html: body }}
      />
    );
  const technology = valid && id.startsWith("devicon:") && failed !== id;
  const ready = technology && loadedImage === id;
  return (
    <span
      className="catalog-icon"
      role="img"
      aria-label={
        ready ? iconLabel(id) : `${iconLabel(id)} (folder placeholder)`
      }
      style={{ width: size, height: size, position: "relative" }}
    >
      {!ready && <Folder size={size} aria-hidden="true" />}
      {technology && (
        <img
          key={id}
          className="technology-icon"
          src={`/icons/devicon/${id.split(":")[1]}.svg`}
          width={size}
          height={size}
          alt=""
          style={{ position: "absolute", inset: 0, opacity: ready ? 1 : 0 }}
          onLoad={() => setLoadedImage(id)}
          onError={() => setFailed(id)}
        />
      )}
    </span>
  );
}

export function ProjectIcon({
  project,
  size = 17,
}: {
  project: { name: string; appearance?: Appearance };
  size?: number;
}) {
  const appearance = appearanceOf(project);
  return (
    <span
      className={
        "project-symbol color-" + projectColors.indexOf(appearance.color)
      }
    >
      <CatalogIcon id={appearance.icon} size={size} />
    </span>
  );
}
export function MetadataValue({
  value,
  projectType = false,
}: {
  value: string;
  projectType?: boolean;
}) {
  return (
    <span className="metadata-value">
      <CatalogIcon id={metadataIcon(value, projectType)} size={14} />
      <span className="metadata-label">{value}</span>
    </span>
  );
}
