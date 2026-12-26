import { ethers } from "ethers";
import { expect, it, vi } from "vitest";
import { ALCHEMIA_ABI, ALCHEMIA_COIN_ABI } from "../abi";
import { fetchOnChainCollectionSnapshot } from "../contractService";

// Use the direct-read path to inspect individual NFT calls without a network.
const call = vi.hoisted(() => vi.fn());
vi.mock("ethers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ethers")>()),
  JsonRpcProvider: class { call = call; }
}));

const nft = new ethers.Interface(ALCHEMIA_ABI);
const coin = new ethers.Interface(ALCHEMIA_COIN_ABI);
const wallet = "0x" + "a".repeat(40);
const other = "0x" + "b".repeat(40);

it.each([72, 73])("enumerates owned tokens only when needed at supply %i", async (supply) => {
  const reads: string[] = [];
  call.mockImplementation(async ({ to, data }) => {
    if (to === ethers.ZeroAddress) {
      const { name } = coin.parseTransaction({ data })!;
      return coin.encodeFunctionResult(name, [name === "balanceOf" ? ethers.parseEther("5") : 0]);
    }
    const { name, args } = nft.parseTransaction({ data })!;
    reads.push(name);
    let result: unknown[] = [0];
    if (name === "totalSupply") result = [supply];
    if (name === "getAllCauses") result = [[]];
    if (name === "coin") result = [ethers.ZeroAddress];
    if (name === "balanceOf") result = [1];
    if (name === "tokenOfOwnerByIndex") result = [9];
    if (name === "ownerOf") result = [args[0] === 9n ? wallet : other];
    if (name === "getLiveImpactSnapshot") {
      result = [[ethers.ZeroHash, 0, 0, 0, 0, 0, 0, supply, 0, false, 1, 1, 0, 0, 0, 0, "Lab", other]];
    }
    return nft.encodeFunctionResult(name, result);
  });

  const snapshot = await fetchOnChainCollectionSnapshot(other, 31337, wallet);
  expect(reads.filter(name => name === "balanceOf")).toHaveLength(supply === 72 ? 0 : 1);
  expect(reads.filter(name => name === "tokenOfOwnerByIndex")).toHaveLength(supply === 72 ? 0 : 1);
  expect(snapshot?.userCoinBalance).toBe(5);
  expect(snapshot?.vessels).toHaveLength(72);
  expect(snapshot?.vessels?.filter(v => v.ownedByUser).map(v => v.tokenId)).toEqual([9]);
});
