export async function companionRequest(
  port: string,
  key: string,
  path: string,
  input?: unknown,
) {
  if (!/^\d{4,5}$/.test(port) || Number(port) > 65535)
    throw new Error("Use the companion's local port.");
  const response = await fetch(`http://127.0.0.1:${port}/${path}`, {
    method: input === undefined ? "GET" : "POST",
    headers: {
      Authorization: "Bearer " + key,
      ...(input === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: input === undefined ? undefined : JSON.stringify(input),
    signal: AbortSignal.timeout(300000),
    redirect: "error",
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error ?? "Companion pairing failed.");
  return result;
}
