const { ethers, network } = require("hardhat");

async function main() {
  const [owner] = await ethers.getSigners();
  const transactionCount = await owner.getTransactionCount("pending");

  // Predict the Governor address so the token can be deployed first.
  const futureGovernorAddress = ethers.utils.getContractAddress({
    from: owner.address,
    nonce: transactionCount + 1
  });

  const MyToken = await ethers.getContractFactory("MyToken");
  const token = await MyToken.deploy(futureGovernorAddress);
  await token.deployed();

  const votingPeriod = network.name === "sepolia" ? 300 : 1;
  const MyGovernor = await ethers.getContractFactory("MyGovernor");
  const governor = await MyGovernor.deploy(token.address, votingPeriod);
  await governor.deployed();

  if (governor.address.toLowerCase() !== futureGovernorAddress.toLowerCase()) {
    throw new Error(
      `Governor deployed to ${governor.address}, but MyToken was configured for ${futureGovernorAddress}`
    );
  }

  console.log(
    `Governor deployed to ${governor.address}`,
    `Token deployed to ${token.address}`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
