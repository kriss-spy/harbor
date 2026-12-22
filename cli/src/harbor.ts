#!/usr/bin/env node
import { obsidianCommand } from "./obsidian.js";
import { financeCommand } from "./finance.js";
import { companionCommand } from "./companion.js";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { ApiFailure, sessionCommand } from "./session-commands.js";
import { authCommand, ConfigurationError, credentials } from "./auth.js";
const args = process.argv.slice(2);
const has = (name: string) => args.includes(name);
const opt = (name: string, fallback?: string) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
if (args.length === 1 && (has("--version") || has("-v"))) {
  const metadata = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  console.log(metadata.version);
  process.exit(0);
}
const help = `Harbor v2 beta — authenticated project registry client

Usage: harbor <group> <command> [id] [options]

login                [--url https://your-harbor.example] [--token-stdin]
auth status          Verify saved or environment credentials (never prints the token)
logout               Remove saved credentials (does not revoke the server token)

projects list        --search text --filters '[{"field":"languages","operator":"contains","value":"Rust"}]'
                     --sort lastWorked --direction desc --trash --limit 100 --offset 0
projects get         <id> [--trash]
projects context     <id>
projects create      --name title [--description text] [--data JSON] [--key retry-key]
projects update      <id> --version number --data JSON
projects delete      <id> --version number
projects restore     <id> --version number
projects purge       <id> --version number --confirm exact-name
projects refresh     <id>
register repository  --repository owner/repo --name title [--key retry-key]
repositories add     <project-id> --repository owner/repo --version number
repositories remove  <project-id> --id repository-id --version number
resources list|add|update|remove <project-id> [--id resource-id] --version number --data JSON
copies list|add|update|remove    <project-id> [--id working-copy-id] --version number --data JSON
sessions list|add|update|remove  <project-id> [--id session-id] --version number --data JSON
sessions discover    <project-id> --copy COPY_ID [--provider Codex|OpenCode|"T3 Code"] [--profile /provider/profile] [--include-archived]
sessions import      <project-id> --from preview.json (--all | --ids ID1,ID2) --version VERSION --key RETRY_KEY
                     [--progress /path/progress.json]
locations list|add|update|remove [id] [--version number] [--data JSON]
views list|add|update|remove     [id] [--version number] [--data JSON]
obsidian export      --directory /absolute/vault/Harbor [--replace]
finance csv-preview  --from ledger.csv
finance stripe-preview --period YYYY-MM --account ID --allocation-bps 10000 (--no-sales-tax | --tax-file taxes.json)
finance aws-preview  --period YYYY-MM --account AWS_ACCOUNT_ID --tag-key KEY --tag-value VALUE --allocation-bps 10000
finance import       <project-id> --from preview.json --version VERSION --key RETRY_KEY [--progress FILE]
finance export       <project-id> (CSV, integer minor units)
companion init       --roots /root,/another/root --location LOCATION_ID [--capabilities folder,editor,terminal,Codex,OpenCode,t3]
companion scan|status|sync
companion serve      [--interval 300] (opt-in loopback service, paired origins only)
companion launch     --path /absolute/path --capability folder|editor|terminal|Codex|OpenCode|t3 [--session ID]
companion ssh        --host SSH_ALIAS --config /absolute/remote/companion.json
folder-links list|add|update|remove <project-id> --version VERSION --data JSON [--id LINK_ID]
github repositories
export
request <METHOD> <api-path> [--data JSON] [--version number] [--key retry-key]

All commands support --json. --data accepts a JSON object or @/absolute/file.json.
Use --version to print the installed CLI version.
Run harbor login once to save your backend URL and revocable client token.
The token prompt is hidden. --token-stdin reads it from a pipe.
auth login/logout are aliases for login/logout. HARBOR_CONFIG_PATH overrides the config location.
HARBOR_URL and HARBOR_TOKEN override saved credentials for CI or temporary use.
A creation retry must reuse the original --key. The generated key is printed to stderr before sending.
Record Last worked with projects update --data '{"manualLastWorkedAt":"ISO_TIMESTAMP"}' (null clears it).
Updates require the version returned by the last read. Conflicts must be reloaded and deliberately reapplied.
`;
if (!args.length || has("--help") || has("-h")) {
  console.log(help);
  process.exit(0);
}
try {
  if (["login", "logout", "auth"].includes(args[0])) {
    await authCommand(args);
    process.exit(0);
  }
  const { url: base, token } = await credentials();
  const [group, command, id] = args;
  const requestApi = async (
    path: string,
    method = "GET",
    input?: unknown,
    retryKey?: string,
  ) => {
    const response = await fetch(base.replace(/\/$/, "") + "/api/" + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        ...(retryKey ? { "Idempotency-Key": retryKey } : {}),
      },
      body: input === undefined ? undefined : JSON.stringify(input),
      signal: AbortSignal.timeout(300000),
      redirect: "error",
    });
    const result = await response.json();
    if (!response.ok)
      throw new ApiFailure(
        response.status,
        (result as { error?: string }).error ?? "Harbor request failed.",
      );
    return result;
  };
  if (group === "obsidian")
    process.exit(await obsidianCommand(args, requestApi));
  if (group === "finance")
    process.exit(await financeCommand(args, requestApi, base));
  if (group === "companion")
    process.exit(await companionCommand(args, requestApi, base));

  if (group === "sessions" && ["discover", "import"].includes(command)) {
    const code = await sessionCommand(
      args,
      async (path, method = "GET", input, retryKey) => {
        const response = await fetch(base.replace(/\/$/, "") + "/api/" + path, {
          method,
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
            ...(retryKey ? { "Idempotency-Key": retryKey } : {}),
          },
          body: input === undefined ? undefined : JSON.stringify(input),
          signal: AbortSignal.timeout(300000),
          redirect: "error",
        });
        let result;
        try {
          result = await response.json();
        } catch {
          throw new ApiFailure(
            response.status,
            "Server returned an unsupported response. Deploy the additive beta server before using session import.",
          );
        }
        if (!response.ok)
          throw new ApiFailure(
            response.status,
            (result as { error?: string }).error ?? "Session request failed.",
          );
        return result;
      },
      base,
    );
    process.exit(code);
  }
  const dataArg = opt("--data");
  let data: Record<string, unknown> = dataArg
    ? JSON.parse(
        dataArg.startsWith("@")
          ? await readFile(dataArg.slice(1), "utf8")
          : dataArg,
      )
    : {};
  const version = opt("--version");
  if (version !== undefined) data.version = Number(version);
  let method = "GET",
    path = "";
  let key = opt("--key");
  if (group === "projects") {
    if (command === "list") {
      const q = new URLSearchParams();
      for (const f of [
        "search",
        "filters",
        "sort",
        "direction",
        "limit",
        "offset",
        "fuzzy",
        "filterMode",
        "scopeLifecycle",
      ]) {
        const v = opt("--" + f);
        if (v) q.set(f, v);
      }
      if (has("--trash")) q.set("trash", "true");
      path = "projects?" + q;
    } else if (command === "create") {
      method = "POST";
      path = "projects";
      data = {
        ...data,
        name: opt("--name") ?? data.name,
        description: opt("--description") ?? data.description,
      };
      key ??= randomUUID();
    } else if (command === "get") {
      path = "projects/" + id + (has("--trash") ? "?trash=true" : "");
    } else if (command === "context") path = `projects/${id}/context`;
    else if (command === "update") {
      method = "PATCH";
      path = "projects/" + id;
    } else if (command === "delete") {
      method = "DELETE";
      path = "projects/" + id;
    } else if (command === "purge") {
      method = "DELETE";
      path = `projects/${id}/purge`;
      data.confirm = opt("--confirm");
    } else if (command === "restore" || command === "refresh") {
      method = "POST";
      path = `projects/${id}/${command}`;
    }
  } else if (group === "register" && command === "repository") {
    method = "POST";
    path = "register";
    data = { ...data, repository: opt("--repository"), name: opt("--name") };
    key ??= randomUUID();
  } else if (
    [
      "resources",
      "copies",
      "sessions",
      "repositories",
      "folder-links",
    ].includes(group)
  ) {
    const field = group === "copies" ? "working-copies" : group;
    path = `projects/${id}/${field}`;
    if (command === "add") {
      method = "POST";
      if (group === "repositories") data.repository = opt("--repository");
    } else if (command === "update" || command === "remove") {
      method = command === "update" ? "PATCH" : "DELETE";
      const child = opt("--id");
      if (!child) throw new Error("Supply --id for the reference.");
      path += "/" + child;
    } else if (command !== "list") path = "";
  } else if (["locations", "views"].includes(group)) {
    path = group === "locations" ? "development-locations" : "views";
    if (command === "add") method = "POST";
    else if (command === "update" || command === "remove") {
      method = command === "update" ? "PATCH" : "DELETE";
      path += "/" + id;
    } else if (command !== "list") path = "";
  } else if (group === "github" && command === "repositories")
    path = "github/repositories";
  else if (group === "export") path = "export";
  else if (group === "request") {
    method = command.toUpperCase();
    path = id.replace(/^\/api\//, "").replace(/^\//, "");
    if (method === "POST" && ["projects", "register"].includes(path))
      key ??= randomUUID();
  }
  if (!path || path.includes("undefined"))
    throw new Error("Unknown or incomplete command. Run --help.");
  if (key) console.error("Idempotency-Key: " + key);
  const response = await fetch(base.replace(/\/$/, "") + "/api/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: ["GET", "HEAD"].includes(method) ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(300000),
    redirect: "error",
  });
  const result = await response.json();
  if (!response.ok) {
    console.error(JSON.stringify(result, null, 2));
    process.exit(response.status === 409 ? 3 : 1);
  }
  console.log(JSON.stringify(result, null, has("--json") ? 0 : 2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(
    error instanceof ConfigurationError
      ? 2
      : error instanceof ApiFailure && error.status === 409
        ? 3
        : 1,
  );
}
