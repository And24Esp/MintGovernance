const {
  assertExpectedProposalId,
  getGovernanceContracts,
  getMintProposal,
  getProposalIdFromEnvironment,
  getProposalStateName
} = require("./governanceHelpers");

const voteChoices = ["Against", "For", "Abstain"];

async function main() {
  const { signer, governor, token } = await getGovernanceContracts();
  const proposalId = getProposalIdFromEnvironment();
  const signerAddress = await signer.getAddress();
  const proposal = getMintProposal(token, signerAddress);

  await assertExpectedProposalId(governor, proposalId, proposal);

  const state = Number((await governor.state(proposalId)).toString());
  if (state !== 1) {
    throw new Error(
      `Proposal is ${getProposalStateName(state)}. Voting is only allowed while it is Active; wait and retry.`
    );
  }

  const support = !process.env.VOTE_SUPPORT
    ? 1
    : Number(process.env.VOTE_SUPPORT);
  if (!Number.isInteger(support) || support < 0 || support > 2) {
    throw new Error("VOTE_SUPPORT must be 0 (Against), 1 (For), or 2 (Abstain).");
  }

  const tx = await governor.castVote(proposalId, support);
  console.log(`Vote transaction submitted: ${tx.hash}`);
  const receipt = await tx.wait();
  const voteEvent = receipt.events.find((event) => event.event === "VoteCast");

  if (!voteEvent) {
    throw new Error("VoteCast event was not present in the transaction receipt.");
  }

  console.log(
    `Vote recorded: ${voteChoices[support]}, weight=${voteEvent.args.weight.toString()}`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
