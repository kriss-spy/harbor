"use client";

import { Select } from "@/components/Select";

import { useState } from "react";
import { Copy, Monitor } from "lucide-react";
import type { Location, Project } from "@/lib/domain";

const shellQuote = (value: string) =>
  "'" + value.replaceAll("'", "'\"'\"'") + "'";

export function SessionImportGuide({
  project,
  locations,
  onCopy,
}: {
  project: Project;
  locations: Location[];
  onCopy: (command: string) => Promise<void>;
}) {
  const [copyId, setCopyId] = useState(project.workingCopies[0]?.id ?? "");
  const [provider, setProvider] = useState("Codex");
  const [key] = useState(() => crypto.randomUUID());
  const copyIndex = Math.max(
    0,
    project.workingCopies.findIndex((copy) => copy.id === copyId),
  );
  const workingCopy = project.workingCopies[copyIndex];
  if (!workingCopy) return null;
  const locationName = (locationId: string) =>
    locations.find((location) => location.id === locationId)?.name ??
    locationId;
  const discovery = `harbor sessions discover ${shellQuote(project.id)} --copy ${shellQuote(workingCopy.id)} --provider ${shellQuote(provider)} --json > preview.json`;
  const retryKey = `harbor-import-${key}-${copyIndex}-${provider.replaceAll(" ", "-")}-v${project.version}`;
  const importCommand = `harbor sessions import ${shellQuote(project.id)} --from preview.json --all --version ${project.version} --key ${shellQuote(retryKey)} --json`;

  return (
    <div className="session-import-guide">
      <div className="session-import-heading">
        <h4>Import sessions</h4>
        <p>Run on this folder’s machine with a read/write Harbor CLI login.</p>
      </div>
      <div className="session-working-copy">
        <Monitor size={17} aria-hidden="true" />
        <div className="session-working-copy-body">
          {project.workingCopies.length > 1 ? (
            <label>
              <span className="sr-only">Session discovery working copy</span>
              <Select
                aria-label="Session discovery working copy"
                value={workingCopy.id}
                onChange={(event) => setCopyId(event.target.value)}
              >
                {project.workingCopies.map((copy) => (
                  <option key={copy.id} value={copy.id}>
                    {locationName(copy.locationId)}: {copy.path}
                  </option>
                ))}
              </Select>
            </label>
          ) : (
            <strong>{locationName(workingCopy.locationId)}</strong>
          )}
          <span className="session-working-copy-path">{workingCopy.path}</span>
        </div>
      </div>
      <label className="field">
        Provider
        <Select
          aria-label="Session discovery provider"
          value={provider}
          onChange={(event) => setProvider(event.target.value)}
        >
          <option>Codex</option>
          <option>OpenCode</option>
          <option>T3 Code</option>
        </Select>
      </label>
      <ol className="session-import-steps">
        <li>
          <div className="session-import-step-heading">
            <h5>Discover sessions</h5>
            <button
              className="text-button"
              aria-label={`Copy ${provider} discovery command`}
              onClick={() => void onCopy(discovery)}
            >
              <Copy size={13} aria-hidden="true" /> Copy
            </button>
          </div>
          <p>Save matching session metadata to preview.json.</p>
          <pre>
            <code>{discovery}</code>
          </pre>
        </li>
        <li>
          <h5>Review the preview</h5>
          <p>
            Open preview.json. Check the folder, matches, and coverage before
            importing.
          </p>
        </li>
        <li>
          <div className="session-import-step-heading">
            <h5>Import reviewed sessions</h5>
            <button
              className="text-button"
              aria-label={`Copy ${provider} import command`}
              onClick={() => void onCopy(importCommand)}
            >
              <Copy size={13} aria-hidden="true" /> Copy
            </button>
          </div>
          <p>
            Import every match with --all, or replace it with --ids ID1,ID2 to
            select sessions.
          </p>
          <pre>
            <code>{importCommand}</code>
          </pre>
        </li>
      </ol>
      <details className="session-import-help">
        <summary>Version conflicts and retries</summary>
        <p>
          This command uses project version {project.version}. If the project
          changes before import, read its current version. Update --version and
          use a fresh --key when starting again:
        </p>
        <pre>
          <code>{`harbor projects get ${shellQuote(project.id)} --json`}</code>
        </pre>
        <p>
          If a response is uncertain, retry the exact original command,
          including its version and key. For a new preview, use a fresh --key.
          Existing references are skipped.
        </p>
      </details>
    </div>
  );
}
