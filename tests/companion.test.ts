import { test } from "node:test";
import assert from "node:assert/strict";
import {
  freshRegistry,
  makeProject,
  projectInput,
  portableExport,
  emptyObservation,
} from "../lib/domain";
import { importSessions } from "../lib/session-import";
import { sessionImportInput } from "../cli/src/session-contract";
import { importPortable } from "../lib/portable";
for (const provider of ["Codex", "T3 Code"] as const) {
  test(`${provider} folder links admit descendants only by explicit scope and retain exclusions and locations on migration`, () => {
    const r = freshRegistry(),
      p = makeProject(projectInput.parse({ name: "Linked" }));
    r.projects.push(p);
    r.locations.push({
      id: "loc",
      name: "Device",
      version: 1,
      type: "Device",
      hostname: "host",
      os: "Linux",
      connection: "",
    });
    p.workingCopies.push({
      id: "copy",
      locationId: "loc",
      path: "/root/project",
      repositoryId: null,
      branch: "",
      kind: "copy",
      parentId: null,
      createdAt: p.createdAt,
    });
    p.folderLinks = [
      {
        id: "link",
        workingCopyId: "copy",
        includeDescendants: true,
        provider,
        providerProfile: "/profile",
        includeArchived: false,
        excludedReferences: ["excluded"],
        lastScan: null,
        coverage: "never",
        error: null,
      },
    ];
    const base = {
      version: 1,
      locationId: "loc",
      workingCopyId: "copy",
      workingCopyPath: "/root/project",
      platform: "linux",
      provider,
      providerProfile: "/profile",
      providerVersion: "verified",
      scannedAt: "2026-10-08T00:00:00Z",
      sessions: [
        {
          reference: "child",
          title: "Title",
          recordedDirectory: "/root/project/sub",
          createdAt: null,
          lastUsedAt: null,
          source: "cli",
          archived: false,
        },
      ],
    };
    assert.throws(
      () =>
        importSessions(
          r,
          p.id,
          "owner",
          "exact",
          sessionImportInput.parse(base),
        ),
      /must match/,
    );
    const result = importSessions(
      r,
      p.id,
      "owner",
      "linked",
      sessionImportInput.parse({ ...base, folderLinkId: "link" }),
    );
    assert.equal(result.imported, 1);
    assert.equal(p.version, 2);
    assert.equal(p.folderLinks[0].lastScan, base.scannedAt);
    assert.throws(
      () =>
        importSessions(
          r,
          p.id,
          "owner",
          "escape",
          sessionImportInput.parse({
            ...base,
            version: 2,
            folderLinkId: "link",
            sessions: [
              { ...base.sessions[0], recordedDirectory: "/root/project-other" },
            ],
          }),
        ),
      /must match/,
    );
    const excluded = importSessions(
      r,
      p.id,
      "owner",
      "excluded",
      sessionImportInput.parse({
        ...base,
        version: 2,
        folderLinkId: "link",
        sessions: [{ ...base.sessions[0], reference: "excluded" }],
      }),
    );
    assert.equal(excluded.skipped, 1);
    assert.equal(p.sessions.length, 1);
    p.repositories.push({
      id: "repo",
      githubId: 1,
      fullName: "owner/repo",
      role: "",
      url: "https://github.com/owner/repo",
      scope: {
        path: "apps/linked",
        sharedPaths: ["packages/shared"],
        allowOverlap: false,
      },
      observation: emptyObservation(),
    });
    const restored = freshRegistry();
    importPortable(restored, portableExport(r));
    assert.deepEqual(restored.projects[0].folderLinks, p.folderLinks);
    assert.deepEqual(restored.projects[0].sessions, p.sessions);
    assert.deepEqual(
      restored.projects[0].repositories[0].scope,
      p.repositories[0].scope,
    );
  });
}
test("portable access descriptions exclude credentials and require a new invitation after migration", () => {
  const r = freshRegistry(),
    p = makeProject(projectInput.parse({ name: "Shared" }));
  r.projects.push(p);
  r.members = [
    {
      id: "member",
      version: 1,
      githubId: "12",
      name: "Member",
      role: "editor",
      canCreate: true,
      projectIds: [p.id],
      inviteHash: "never-export-this",
      accessToken: "never-export-token",
      expiresAt: p.createdAt,
      acceptedAt: p.createdAt,
      revokedAt: null,
      repositoryIds: [1],
      verifiedAt: p.createdAt,
    },
  ];
  const exported = portableExport(r);
  assert.ok(!JSON.stringify(exported).includes("never-export"));
  const restored = freshRegistry();
  importPortable(restored, exported);
  assert.equal(restored.members![0].acceptedAt, null);
  assert.ok(restored.members![0].revokedAt);
  assert.equal(restored.members![0].accessToken, undefined);
  assert.deepEqual(restored.members![0].projectIds, [p.id]);
});
