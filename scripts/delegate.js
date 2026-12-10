const { ethers } = require("hardhat");
const { getGovernanceContracts } = require("./governanceHelpers");

async function main() {
  const { signer, token } = await getGovernanceContracts();
  const signerAddress = await signer.getAddress();
  const balance = await token.balanceOf(signerAddress);

  if (balance.isZero()) {
    throw new Error(`The signer ${signerAddress} has no MTK to delegate.`);
  }

  const currentDelegate = await token.delegates(signerAddress);
  if (currentDelegate.toLowerCase() !== signerAddress.toLowerCase()) {
    const tx = await token.delegate(signerAddress);
    console.log(`Delegation transaction submitted: ${tx.hash}`);
    await tx.wait();
  } else {
    console.log("The signer has already delegated votes to themselves.");
  }

  const votes = await token.getVotes(signerAddress);
  console.log(
    `Self-delegated voting power: ${ethers.utils.formatEther(votes)} MTK`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
