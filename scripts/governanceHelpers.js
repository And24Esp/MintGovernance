const { ethers, network } = require("hardhat");
const {
  governorAddress,
  tokenAddress,
  proposalDescription,
  mintAmount
} = require("./governanceConfig");

const proposalStates = [
  "Pending",
  "Active",
  "Canceled",
  "Defeated",
  "Succeeded",
  "Queued",
  "Expired",
  "Executed"
];

async function getGovernanceContracts() {
  if (network.name !== "sepolia") {
    throw new Error("Run this script with --network sepolia.");
  }

  const [signer] = await ethers.getSigners();
  const [governorCode, tokenCode] = await Promise.all([
    ethers.provider.getCode(governorAddress),
    ethers.provider.getCode(tokenAddress)
  ]);

  if (governorCode === "0x" || tokenCode === "0x") {
    throw new Error("No contract code found at the configured Sepolia addresses.");
  }

  const governor = await ethers.getContractAt("MyGovernor", governorAddress, signer);
  const token = await ethers.getContractAt("MyToken", tokenAddress, signer);

  return { signer, governor, token };
}

function getMintProposal(token, recipient) {
  const targets = [token.address];
  const values = [0];
  const calldatas = [
    token.interface.encodeFunctionData("mint", [
      recipient,
      ethers.utils.parseEther(mintAmount)
    ])
  ];
  const descriptionHash = ethers.utils.keccak256(
    ethers.utils.toUtf8Bytes(proposalDescription)
  );

  return { targets, values, calldatas, descriptionHash };
}

function getProposalIdFromEnvironment() {
  if (!process.env.PROPOSAL_ID) {
    throw new Error(
      "Set PROPOSAL_ID in .env to the ID printed by scripts/propose.js."
    );
  }

  return ethers.BigNumber.from(process.env.PROPOSAL_ID);
}

async function assertExpectedProposalId(governor, proposalId, proposal) {
  const expectedId = await governor.hashProposal(
    proposal.targets,
    proposal.values,
    proposal.calldatas,
    proposal.descriptionHash
  );

  if (!expectedId.eq(proposalId)) {
    throw new Error(
      "PROPOSAL_ID does not match the configured mint proposal for the current signer."
    );
  }
}

function getProposalStateName(state) {
  return proposalStates[state] || `Unknown (${state})`;
}

module.exports = {
  assertExpectedProposalId,
  getGovernanceContracts,
  getMintProposal,
  getProposalIdFromEnvironment,
  getProposalStateName,
  proposalDescription
};
