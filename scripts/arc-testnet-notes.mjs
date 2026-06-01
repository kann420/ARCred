import { arcTestnet, arcUsdcAddress, erc8004Addresses } from "@arcred/config";

console.log("Arc Testnet");
console.log(`- Chain ID: ${arcTestnet.id}`);
console.log(`- RPC: ${arcTestnet.rpcUrls.default.http[0]}`);
console.log(`- Explorer: ${arcTestnet.blockExplorers.default.url}`);
console.log(`- USDC ERC-20: ${arcUsdcAddress}`);
console.log("- ERC-8004:");
for (const [name, address] of Object.entries(erc8004Addresses)) {
  console.log(`  - ${name}: ${address}`);
}
console.log("");
console.log("Deployment requires a funded deployer wallet with Arc Testnet USDC for gas.");
console.log("Do not put private keys in committed files. Use environment variables only.");
