"use client";
import { useEffect, useState } from "react";
import {
  queuedIdeas,
  saveIdea,
  removeIdea,
  sendIdea,
  type QueuedIdea,
} from "@/lib/offline-capture";
export default function Capture() {
  const [ideas, setIdeas] = useState<QueuedIdea[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    void queuedIdeas()
      .then(setIdeas)
      .catch((e) => setError(e.message));
    const params = new URLSearchParams(location.search);
    for (const key of ["title", "text", "url"]) {
      const element = document.querySelector<
        HTMLInputElement | HTMLTextAreaElement
      >(`[name="${key}"]`);
      if (element) element.value = params.get(key) ?? "";
    }
  }, []);
  async function refresh() {
    setIdeas(await queuedIdeas());
  }
  return (
    <main className="capture-page">
      <a href="/">← Portfolio</a>
      <h1>Capture an idea</h1>
      <p>
        Save an idea here, including when offline. Queued ideas stay on this
        device. Sending adds them to the currently signed-in portfolio.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            f = new FormData(form);
          try {
            await saveIdea({
              id: crypto.randomUUID(),
              name: String(f.get("title")).trim(),
              description: String(f.get("text") ?? ""),
              url: String(f.get("url") ?? ""),
              createdAt: new Date().toISOString(),
            });
            form.reset();
            await refresh();
            setError("");
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        <label>
          Project name
          <input name="title" required maxLength={300} />
        </label>
        <label>
          Context
          <textarea name="text" maxLength={10000} rows={4} />
        </label>
        <label>
          Link (optional)
          <input name="url" type="url" />
        </label>
        <button className="button primary">Save on this device</button>
      </form>
      <h2>Queued ideas ({ideas.length})</h2>
      <button
        className="button secondary"
        disabled={busy || !ideas.length}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            for (const idea of ideas) {
              await sendIdea(idea);
              await refresh();
            }
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Send queued ideas
      </button>
      {ideas.map((idea) => (
        <article key={idea.id}>
          <h3>{idea.name}</h3>
          <p>{idea.description}</p>
          {idea.url && (
            <a href={idea.url} rel="noreferrer" target="_blank">
              {idea.url}
            </a>
          )}
          <button
            className="text-button"
            disabled={busy}
            onClick={async () => {
              await removeIdea(idea.id);
              await refresh();
            }}
          >
            Remove draft
          </button>
        </article>
      ))}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
