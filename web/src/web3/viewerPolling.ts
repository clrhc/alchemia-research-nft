import {
  fetchOnChainCollectionSnapshot,
  fetchTokenLiveSnapshotOnChain
} from "./contractService";

const POLL_MS = 12_000;
// The RPC methods do not expose cancellation. Match the default ethers request
// timeout and ignore a late result if a hung poll has already been superseded.
const STALE_MS = 5 * 60_000;

export function startViewerPolling(
  contractAddress: string,
  chainId: number,
  tokenId: number,
  update: (
    token: Awaited<ReturnType<typeof fetchTokenLiveSnapshotOnChain>>,
    collection: Awaited<ReturnType<typeof fetchOnChainCollectionSnapshot>>
  ) => void
) {
  let active = true;
  let timer: number | undefined;
  let pendingSince: number | undefined;

  async function poll() {
    if (!active || document.hidden) return;
    const started = performance.now();
    if (pendingSince !== undefined && started - pendingSince < STALE_MS) return;
    pendingSince = started;
    try {
      // A rejected token request must not unlock a still-running collection read.
      const [token, collection] = await Promise.allSettled([
        fetchTokenLiveSnapshotOnChain(contractAddress, chainId, tokenId),
        fetchOnChainCollectionSnapshot(contractAddress, chainId, null)
      ]);
      if (!active || document.hidden || pendingSince !== started || token.status === "rejected") return;
      update(token.value, collection.status === "fulfilled" ? collection.value : null);
    } finally {
      if (pendingSince === started) pendingSince = undefined;
    }
  }

  function onVisibilityChange() {
    window.clearInterval(timer);
    if (!active || document.hidden) return;
    void poll();
    timer = window.setInterval(poll, POLL_MS);
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  // Let a synchronous StrictMode cleanup cancel the initial read.
  queueMicrotask(onVisibilityChange);
  return () => {
    active = false;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
