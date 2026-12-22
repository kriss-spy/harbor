"use client";

import { ButtonLabel } from "./ButtonLabel";
import { useState } from "react";
import { Pin, Sparkles } from "lucide-react";
import type { Resource } from "@/lib/domain";
import {
  detectResourceLink,
  resourceProviders,
  resourceRoles,
} from "@/lib/resources";
import { ClassificationInput } from "./ClassificationInput";

export function ResourceFields({
  resource,
  disabled = false,
}: {
  resource?: Partial<Resource>;
  disabled?: boolean;
}) {
  const [url, setUrl] = useState(resource?.url ?? "");
  const [name, setName] = useState(resource?.name ?? "");
  const [nameEdited, setNameEdited] = useState(!!resource?.name);
  const [manualProvider, setManualProvider] = useState(
    resource?.provider !== undefined,
  );
  const [provider, setProvider] = useState(resource?.provider ?? "");
  const [role, setRole] = useState(resource?.role ?? "");
  const [roleEdited, setRoleEdited] = useState(resource?.role !== undefined);
  const detected = detectResourceLink(url);
  const chosenProvider = manualProvider ? provider : (detected?.provider ?? "");
  return (
    <>
      <p className="resource-form-intro">
        Keep demos, devlogs, launches, discussions, and useful links with this
        project.
      </p>
      <label className="field">
        <span>URL</span>
        <input
          name="url"
          type="url"
          required
          value={url}
          disabled={disabled}
          placeholder="Paste a video, post, or website link…"
          onChange={(e) => {
            const next = e.target.value.trim();
            const match = detectResourceLink(next);
            setUrl(next);
            if (!nameEdited) setName(match?.name ?? "");
            if (!roleEdited) setRole(match?.role ?? "");
          }}
        />
      </label>
      <div className="resource-detection">
        <div aria-live="polite">
          <Sparkles size={16} />
          <span>
            {manualProvider ? (
              "Provider chosen manually"
            ) : detected ? (
              <>
                Detected <strong>{detected.provider}</strong>
              </>
            ) : (
              "Provider detected after you paste a link"
            )}
          </span>
        </div>
        <button
          className="resource-text-action"
          type="button"
          disabled={disabled}
          onClick={() => {
            if (!manualProvider) setProvider(chosenProvider);
            setManualProvider(!manualProvider);
          }}
        >
          <ButtonLabel
            label="Choose manually"
            alternate="Use automatic detection"
            showAlternate={manualProvider}
          />
        </button>
      </div>
      {manualProvider && (
        <ClassificationInput
          label="Provider"
          value={provider}
          options={resourceProviders}
          multiple={false}
          placeholder="Choose or type a provider"
          disabled={disabled}
          onChange={setProvider}
        />
      )}
      <input
        type="hidden"
        name="provider"
        value={manualProvider ? provider : (detected?.provider ?? "Custom")}
      />
      <label className="field">
        <span>Resource name</span>
        <input
          name="name"
          value={name}
          required
          maxLength={200}
          disabled={disabled}
          placeholder="Demo · v2.3, Devlog · October…"
          onChange={(e) => {
            setName(e.target.value);
            setNameEdited(true);
          }}
        />
      </label>
      <ClassificationInput
        label="Role"
        value={role}
        options={resourceRoles}
        multiple={false}
        placeholder="Demo, Devlog, Launch, Discussion…"
        disabled={disabled}
        onChange={(value) => {
          setRole(value);
          setRoleEdited(true);
        }}
      />
      <input type="hidden" name="role" value={role} />
      <label className="checkbox-field">
        <input
          name="pinned"
          type="checkbox"
          defaultChecked={!!resource?.pinned}
          disabled={disabled}
        />
        <Pin size={14} />
        Pin to project header
      </label>
      <details className="resource-advanced">
        <summary>Advanced</summary>
        <label className="field">
          <span>External ID (optional)</span>
          <input
            name="externalId"
            defaultValue={resource?.externalId ?? ""}
            maxLength={300}
            disabled={disabled}
          />
        </label>
      </details>
    </>
  );
}
