import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";

export class ConfigurationError extends Error {}
type Credentials = { url: string; token: string };
export const configPath = () =>
  process.env.HARBOR_CONFIG_PATH ||
  join(
    process.env.XDG_CONFIG_HOME ||
      (process.platform === "win32" ? process.env.APPDATA : undefined) ||
      join(homedir(), ".config"),
    "harbor",
    "config.json",
  );
export function backendUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigurationError("Supply a valid Harbor URL.");
  }
  if (url.username || url.password || url.search || url.hash)
    throw new ConfigurationError(
      "The Harbor URL must not contain credentials, a query, or a fragment.",
    );
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  )
    throw new ConfigurationError("Use HTTPS for remote backends.");
  return url.href.replace(/\/$/, "");
}
function clientToken(value: string) {
  const token = value.trim();
  if (!token || /\s/.test(token) || token.length > 4096)
    throw new ConfigurationError(
      "Supply a single, non-empty Harbor client token.",
    );
  return token;
}
async function savedCredentials(): Promise<Credentials | undefined> {
  let raw: string;
  try {
    raw = await readFile(configPath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new ConfigurationError(
      "Could not read the Harbor config file. Check its permissions or run harbor logout.",
    );
  }
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed.version !== 1 ||
      typeof parsed.url !== "string" ||
      typeof parsed.token !== "string"
    )
      throw new Error();
    return { url: backendUrl(parsed.url), token: clientToken(parsed.token) };
  } catch {
    throw new ConfigurationError(
      "The Harbor config file is invalid. Run harbor logout, then harbor login.",
    );
  }
}
export async function credentials() {
  const envUrl = process.env.HARBOR_URL,
    envToken = process.env.HARBOR_TOKEN;
  const saved = envUrl && envToken ? undefined : await savedCredentials();
  const url = envUrl ? backendUrl(envUrl) : saved?.url;
  if (envUrl && !envToken && saved && url !== saved.url)
    throw new ConfigurationError(
      "HARBOR_URL differs from the saved backend. Supply HARBOR_TOKEN too, or run harbor login for that backend.",
    );
  const token = envToken ? clientToken(envToken) : saved?.token;
  if (!url || !token)
    throw new ConfigurationError(
      "Run harbor login to save your URL and client token, or set HARBOR_URL and HARBOR_TOKEN.",
    );
  return { url, token, source: envUrl || envToken ? "environment" : "saved" };
}
async function verify({ url, token }: Credentials) {
  const response = await fetch(url + "/api/projects?limit=1", {
    headers: { Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(30000),
    redirect: "error",
  });
  if (response.status === 401 || response.status === 403)
    throw new Error(
      "The Harbor client token is invalid or revoked. Create a client token in Settings & access.",
    );
  if (!response.ok)
    throw new Error(
      `Harbor authentication check failed (HTTP ${response.status}).`,
    );
  const result = await response.json();
  if (
    !result ||
    typeof result !== "object" ||
    !("items" in result) ||
    !Array.isArray(result.items)
  )
    throw new Error("This URL did not return a Harbor project registry.");
}
async function save(value: Credentials) {
  const path = configPath();
  const directory = dirname(path);
  const temporary = path + "." + randomUUID() + ".tmp";
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await writeFile(
      temporary,
      JSON.stringify({ version: 1, ...value }) + "\n",
      { mode: 0o600, flag: "wx", flush: true },
    );
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
async function promptUrl() {
  if (!process.stdin.isTTY)
    throw new ConfigurationError("Supply --url for non-interactive login.");
  const prompt = createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  try {
    return (await prompt.question("Harbor URL: ")).trim();
  } finally {
    prompt.close();
  }
}
async function hiddenToken() {
  if (!process.stdin.isTTY)
    throw new ConfigurationError(
      "Use --token-stdin to read a token from a pipe, or set HARBOR_TOKEN for login.",
    );
  process.stderr.write("Client token (hidden): ");
  const wasRaw = process.stdin.isRaw;
  process.stdin.setRawMode(true);
  process.stdin.resume();
  try {
    return await new Promise<string>((resolve, reject) => {
      let value = "";
      const onData = (data: Buffer) => {
        for (const character of data.toString("utf8")) {
          if (character === "\r" || character === "\n") {
            cleanup();
            resolve(value);
            return;
          }
          if (character === "\u0003" || character === "\u0004") {
            cleanup();
            reject(new Error("Login cancelled."));
            return;
          }
          if (character === "\u007f" || character === "\b")
            value = value.slice(0, -1);
          else value += character;
          if (value.length > 4096) {
            cleanup();
            reject(new ConfigurationError("The client token is too long."));
            return;
          }
        }
      };
      const cleanup = () => process.stdin.off("data", onData);
      process.stdin.on("data", onData);
    });
  } finally {
    process.stdin.setRawMode(wasRaw);
    process.stdin.pause();
    process.stderr.write("\n");
  }
}
async function pipedToken() {
  let value = "";
  for await (const chunk of process.stdin) {
    value += chunk;
    if (value.length > 4098)
      throw new ConfigurationError("The client token is too long.");
  }
  return value;
}

export async function authCommand(args: string[]) {
  const command = args[0] === "auth" ? args[1] : args[0];
  const json = args.includes("--json");
  const output = (value: unknown, message: string) =>
    console.log(json ? JSON.stringify(value) : message);
  if (command === "logout") {
    await rm(configPath(), { force: true });
    const environmentActive = !!process.env.HARBOR_TOKEN;
    output(
      { loggedOut: true, environmentActive },
      "Saved Harbor credentials removed." +
        (environmentActive ? " HARBOR_TOKEN is still set in this shell." : ""),
    );
    return;
  }
  if (command === "status") {
    const value = await credentials();
    await verify(value);
    output(
      {
        authenticated: true,
        url: value.url,
        source: value.source,
        configPath: configPath(),
      },
      `Authenticated to ${value.url} (${value.source} credentials).`,
    );
    return;
  }
  if (command !== "login")
    throw new ConfigurationError(
      "Use harbor auth login, harbor auth status, or harbor auth logout.",
    );
  const index = args.indexOf("--url");
  const provided = index >= 0 ? args[index + 1] : undefined;
  if (index >= 0 && (!provided || provided.startsWith("--")))
    throw new ConfigurationError("Supply a URL after --url.");
  const saved = await savedCredentials();
  const url = backendUrl(
    provided || process.env.HARBOR_URL || saved?.url || (await promptUrl()),
  );
  const token = clientToken(
    args.includes("--token-stdin")
      ? await pipedToken()
      : process.env.HARBOR_TOKEN || (await hiddenToken()),
  );
  await verify({ url, token });
  await save({ url, token });
  output(
    { authenticated: true, url, configPath: configPath() },
    `Logged in to ${url}. Credentials saved; no environment variables needed.`,
  );
}
