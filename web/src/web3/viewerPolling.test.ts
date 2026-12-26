import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startViewerPolling } from "./viewerPolling";

const { token, collection } = vi.hoisted(() => ({ token: vi.fn(), collection: vi.fn() }));
vi.mock("./contractService", () => ({
  fetchTokenLiveSnapshotOnChain: token,
  fetchOnChainCollectionSnapshot: collection
}));

let page: EventTarget & { hidden: boolean };
let stop: () => void;
const update = vi.fn();
const start = () => startViewerPolling("demo", 84532, 7, update);
const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
function hide(hidden: boolean) {
  page.hidden = hidden;
  page.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", globalThis);
  token.mockResolvedValue("current");
  collection.mockResolvedValue("neighbors");
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("starts on first visibility, pauses while hidden and refreshes immediately on return", async () => {
  page.hidden = true;
  stop = start();
  await advance(48_000);
  expect(token).not.toHaveBeenCalled();
  expect(collection).not.toHaveBeenCalled();
  hide(false);
  await advance();
  expect(token).toHaveBeenCalledWith("demo", 84532, 7);
  expect(collection).toHaveBeenCalledWith("demo", 84532, null);
  expect(update).toHaveBeenCalledWith("current", "neighbors");
  hide(true);
  await advance(48_000);
  expect(update).toHaveBeenCalledTimes(1);
  hide(false);
  await advance(12_000);
  expect(update).toHaveBeenCalledTimes(3);
});

it("waits for the outstanding neighbor read even on immediate token failure", async () => {
  token.mockRejectedValueOnce(new Error("disconnected"));
  collection.mockReturnValueOnce(new Promise(resolve => setTimeout(resolve, 30_000)));
  stop = start();
  await advance(12_000);
  hide(true);
  hide(false);
  await advance(18_000);
  expect(token).toHaveBeenCalledTimes(1);
  expect(collection).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();
  await advance(6_000);
  expect(update).toHaveBeenCalledWith("current", "neighbors");
});

it("shows token updates even if the optional collection fails, then recovers", async () => {
  collection.mockRejectedValueOnce(new Error("offline"));
  stop = start();
  await advance();
  expect(update).toHaveBeenCalledWith("current", null);
  await advance(12_000);
  expect(update).toHaveBeenLastCalledWith("current", "neighbors");
});

it("ignores a late response after a hung poll is superseded", async () => {
  let release!: (value: string) => void;
  token.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  stop = start();
  await advance(299_999);
  expect(token).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(update).toHaveBeenCalledWith("current", "neighbors");
  release("obsolete");
  await advance();
  expect(update).toHaveBeenCalledTimes(1);
});

it("cancels queued starts and ignores pending results and visibility after cleanup", async () => {
  start()();
  token.mockReturnValueOnce(new Promise(resolve => setTimeout(resolve, 20_000)));
  stop = start();
  await advance(12_000);
  expect(token).toHaveBeenCalledTimes(1);
  stop();
  hide(true);
  hide(false);
  await advance(48_000);
  expect(vi.getTimerCount()).toBe(0);
  expect(token).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();
});
