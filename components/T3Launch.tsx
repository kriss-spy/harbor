"use client";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { Project, Location } from "@/lib/domain";
import { companionRequest } from "./companionRequest";

export function T3Launch({
  project,
  locations,
}: {
  project: Project;
  locations: Location[];
}) {
  const [connection, setConnection] = useState<{
    host: string;
    locationId: string;
    port: string;
    key: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await task();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="t3-launch">
      <summary>Open project in T3 Code</summary>
      {!connection ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const port = String(form.get("port")),
              key = String(form.get("pairing"));
            void run(async () => {
              const { host, locationId, capabilities, t3EnvironmentId } =
                await companionRequest(port, key, "status");
              if (!capabilities.includes("t3"))
                throw new Error("Enable the t3 capability on this companion.");
              if (
                !project.workingCopies.some((c) => c.locationId === locationId)
              )
                throw new Error(
                  "No checkout for this project on the paired host.",
                );
              const target = locations.find((l) => l.id === locationId);
              if (
                target?.t3EnvironmentId &&
                target.t3EnvironmentId !== t3EnvironmentId
              )
                throw new Error(
                  "T3 Code environment mismatch. Check the environment ID and connect the matching companion.",
                );
              setConnection({ host, locationId, key, port });
            });
          }}
        >
          <label>
            Local port
            <input
              name="port"
              defaultValue="4318"
              inputMode="numeric"
              required
            />
          </label>
          <label>
            Pairing key
            <input type="password" name="pairing" autoComplete="off" required />
          </label>
          <button className="button secondary" disabled={busy}>
            Connect companion
          </button>
        </form>
      ) : (
        <>
          <div className="directory-row">
            <strong>
              {locations.find((l) => l.id === connection.locationId)?.name} ·{" "}
              {connection.host}
            </strong>
            <button
              disabled={busy}
              className="text-button"
              onClick={() => {
                setConnection(null);
                setMessage("");
              }}
            >
              Disconnect
            </button>
          </div>
          {project.workingCopies
            .filter((c) => c.locationId === connection.locationId)
            .map((c) => (
              <div className="directory-row" key={c.id}>
                <code>{c.path}</code>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await companionRequest(
                        connection.port,
                        connection.key,
                        "launch",
                        {
                          projectId: project.id,
                          copyId: c.id,
                          capability: "t3",
                        },
                      );
                      setMessage("Opened on " + connection.host);
                    })
                  }
                >
                  Open in T3 Code <ArrowUpRight size={14} />
                </button>
              </div>
            ))}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  );
}
