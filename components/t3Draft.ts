import { companionRequest } from "./companionRequest";

export type DraftConnection = { port: string; key: string };

export async function checkDraftConnection(
  { port, key }: DraftConnection,
  locationId: string,
  environmentId?: string,
) {
  const status = await companionRequest(port, key, "status").catch(() => {
    throw new Error(
      "Check the local companion, port, pairing key and browser network permissions.",
    );
  });
  if (!status.capabilities?.includes("t3"))
    throw new Error(
      "Enable the t3 capability and restart the Harbor companion.",
    );
  if (
    status.locationId !== locationId ||
    (environmentId && status.t3EnvironmentId !== environmentId)
  )
    throw new Error(
      "Native drafts require the desktop’s local environment. This companion belongs to another environment.",
    );
}

export async function openDraft(
  connection: DraftConnection,
  locationId: string,
  environmentId: string | undefined,
  projectId: string,
  copyId: string,
) {
  await checkDraftConnection(connection, locationId, environmentId);
  await companionRequest(connection.port, connection.key, "launch", {
    projectId,
    copyId,
    capability: "t3",
  });
}
