import { afterEach, describe, expect, it, vi } from "vitest";
import { Texture } from "three";
import { detectDevicePerfProfile } from "../browserCompat";
import { ResearcherAvatar3D } from "../character3D";
import { buildNeighborhoodRoster, deterministicNeighborSeed } from "../neighborhoodLayout";
import { NeighborhoodWorld3D } from "../neighborhoodWorld3D";
import { getNeighborSimsStatus, loadRelationshipsMap, saveRelationshipsMap } from "../simsState";

// Exercise the public sync path with real scene objects and no rasterization in Node.
function makeWorld() {
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  const ctx = new Proxy({ createRadialGradient: gradient, createLinearGradient: gradient }, {
    get: (target, key) => Reflect.get(target, key) ?? noop
  });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
  return new NeighborhoodWorld3D(new Texture(), new Texture(), detectDevicePerfProfile({
    userAgent: "Android", cores: 4, deviceMemory: 2
  }));
}

function walkers(world: NeighborhoodWorld3D) {
  return world.getRaycastTargets().filter((obj) => obj.userData.simsTarget?.kind === "neighbor-npc");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("neighbor avatars", () => {
  it("preserves walkers on equivalent syncs and replaces them when the seed or plot changes", () => {
    const world = makeWorld();
    const labs = buildNeighborhoodRoster(1, [], 72);
    try {
      world.syncNeighbors(labs);
      const original = walkers(world);
      expect(original).toHaveLength(4);
      const rebuild = vi.spyOn(ResearcherAvatar3D.prototype, "rebuild");
      world.syncNeighbors(labs.map((lab) => ({ ...lab })));
      expect(rebuild).not.toHaveBeenCalled();
      expect(walkers(world)[0]).toBe(original[0]);

      const changed = [{ ...labs[0], seed: deterministicNeighborSeed(999) }, ...labs.slice(1)];
      world.syncNeighbors(changed);
      const updated = walkers(world);
      expect(updated[0]).not.toBe(original[0]);
      expect(original[0].parent).toBeNull();

      world.syncNeighbors([changed[1], changed[0], ...changed.slice(2)]);
      const swapped = walkers(world);
      expect(swapped[0].userData.simsTarget.tokenId).toBe(changed[1].tokenId);
      expect(swapped[0].position.x).toBe(world.getPlacements()[0].visitX);
      expect(swapped[0].position.z).toBe(world.getPlacements()[0].visitZ);
      world.syncNeighbors([]);
      expect(walkers(world)).toHaveLength(0);
      expect(swapped[0].parent).toBeNull();
      world.syncNeighbors(labs);
      expect(walkers(world)).toHaveLength(4);
    } finally {
      world.dispose();
    }
  });

  it("refreshes social labels and colors while preserving unchanged walkers", () => {
    const world = makeWorld();
    const labs = buildNeighborhoodRoster(1, [], 2);
    const { tokenId, seed } = labs[0];
    const originalRelations = loadRelationshipsMap();
    try {
      world.syncNeighbors(labs);
      const first = walkers(world)[0];
      const labels = vi.spyOn(ResearcherAvatar3D.prototype, "setStatusTag");
      const colors = vi.spyOn(ResearcherAvatar3D.prototype, "setPlumbobColor");
      world.syncNeighbors(labs);
      expect(labels).not.toHaveBeenCalled();
      expect(colors).not.toHaveBeenCalled();
      saveRelationshipsMap({
        [tokenId]: { tokenId, score: 100, interactions: 10, mood: "Playful", lastInteractionMs: 1 }
      });
      const status = getNeighborSimsStatus(tokenId, seed, loadRelationshipsMap());
      world.syncNeighbors(labs);
      expect(labels).toHaveBeenCalledWith(expect.any(String), `Playful · ${status.tier}`, status.plumbobHex);
      expect(colors).toHaveBeenCalledWith(status.plumbobHex);
      expect(walkers(world)[0]).toBe(first);

      world.updateNpcStatusVisual(tokenId, "Relaxed", "#123456");
      world.syncNeighbors(labs);
      expect(labels).toHaveBeenLastCalledWith(expect.any(String), `Playful · ${status.tier}`, status.plumbobHex);
      expect(colors).toHaveBeenLastCalledWith(status.plumbobHex);
    } finally {
      saveRelationshipsMap(originalRelations);
      world.dispose();
    }
  });
});
