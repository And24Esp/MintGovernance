const {
  assertExpectedProposalId,
  getGovernanceContracts,
  getMintProposal,
  getProposalIdFromEnvironment,
  getProposalStateName,
  proposalDescription
} = require("./governanceHelpers");

async function main() {
  const { signer, governor, token } = await getGovernanceContracts();
  const proposalId = getProposalIdFromEnvironment();
  const signerAddress = await signer.getAddress();
  const proposal = getMintProposal(token, signerAddress);

  await assertExpectedProposalId(governor, proposalId, proposal);

  const state = Number((await governor.state(proposalId)).toString());
  if (state !== 4) {
    throw new Error(
      `Proposal is ${getProposalStateName(state)}. It must be Succeeded before it can be executed.`
    );
  }

  const tx = await governor.execute(
    proposal.targets,
    proposal.values,
    proposal.calldatas,
    proposal.descriptionHash
  );
  console.log(`Execution transaction submitted: ${tx.hash}`);
  await tx.wait();
  console.log(`Proposal ${proposalId.toString()} executed: ${proposalDescription}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
