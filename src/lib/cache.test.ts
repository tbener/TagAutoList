import { describe, expect, it } from "vitest";
import { parseSnapshot, serializeSnapshot } from "./cache";
import type { Snapshot } from "./tree";

describe("snapshot cache", () => {
  const snap: Snapshot = {
    tags: [{ id: "t", name: "Home", position: 0, parentId: null }],
    items: [{ id: "i", title: "Chair", notes: "", createdAt: new Date(2026, 5, 1), upNextPosition: 3 }],
    links: [
      { itemId: "i", tagId: "t", completedAt: new Date(2026, 5, 2), position: 0 },
      { itemId: "i", tagId: "t2", completedAt: null, position: 1 },
    ],
  };

  it("round-trips, restoring dates", () => {
    expect(parseSnapshot(serializeSnapshot(snap))).toEqual(snap);
  });

  it("returns null for missing or broken data", () => {
    expect(parseSnapshot(null)).toBeNull();
    expect(parseSnapshot("not json")).toBeNull();
    expect(parseSnapshot('{"tags":1}')).toBeNull();
  });
});
