"use client";

import { Select } from "@/components/Select";
import { useEffect, useState } from "react";
import type { Project } from "@/lib/domain";
type Member = {
  id: string;
  version: number;
  name: string;
  githubId: string;
  role: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  projectIds: string[];
};
export function AccessSettings({
  projects,
  api,
}: {
  projects: Project[];
  api: (path: string, method?: string, input?: unknown) => Promise<any>;
}) {
  const [members, setMembers] = useState<Member[]>([]),
    [error, setError] = useState(""),
    [invitation, setInvitation] = useState("");
  useEffect(() => {
    let live = true;
    api("members")
      .then((v) => {
        if (live) setMembers(v);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [api]);
  async function load() {
    setMembers(await api("members"));
  }
  return (
    <details className="settings-section">
      <summary>Portfolio access</summary>
      <p>
        Invite a specific GitHub account and choose projects to share. Viewer
        access is read-only; editors can update shared projects. Private
        repository access is verified through GitHub.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            const result = await api("members", "POST", {
              name: f.get("name"),
              githubId: f.get("githubId"),
              role: f.get("role"),
              projectIds: f.getAll("projectIds"),
              canCreate: f.get("canCreate") === "on",
            });
            setInvitation(result.invitationUrl);
            await load();
            setError("");
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        <div className="form-grid">
          <label>
            Name
            <input name="name" required />
          </label>
          <label>
            GitHub numeric account ID
            <input name="githubId" pattern="[0-9]+" required />
          </label>
        </div>
        <label>
          Role
          <Select name="role">
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
          </Select>
        </label>
        <label className="filter-toggle">
          <input type="checkbox" name="canCreate" />
          Allow creating projects
        </label>
        <fieldset>
          <legend>Shared projects</legend>
          {projects
            .filter((p) => !p.trashedAt)
            .map((p) => (
              <label className="filter-toggle" key={p.id}>
                <input type="checkbox" name="projectIds" value={p.id} />
                {p.name}
              </label>
            ))}
        </fieldset>
        <button className="button secondary">Create invitation</button>
      </form>
      {invitation && (
        <p role="status">
          Invitation expires in seven days. Share it with the invited account:{" "}
          <a href={invitation}>{invitation}</a>
        </p>
      )}
      <ul>
        {members.map((m) => (
          <li key={m.id}>
            {m.name} · {m.role} ·{" "}
            {m.revokedAt ? "Revoked" : m.acceptedAt ? "Accepted" : "Invited"}
            {!m.revokedAt && (
              <button
                className="text-button"
                onClick={async () => {
                  try {
                    await api("members/" + m.id, "PATCH", {
                      version: m.version,
                      revoke: true,
                    });
                    await load();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                Revoke access
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
