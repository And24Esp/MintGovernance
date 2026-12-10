const {
  getGovernanceContracts,
  getMintProposal,
  proposalDescription
} = require("./governanceHelpers");

async function main() {
  const { signer, governor, token } = await getGovernanceContracts();
  const signerAddress = await signer.getAddress();
  const votes = await token.getVotes(signerAddress);

  if (votes.isZero()) {
    throw new Error("Delegate voting power to the signer before proposing.");
  }

  const proposal = getMintProposal(token, signerAddress);
  const tx = await governor.propose(
    proposal.targets,
    proposal.values,
    proposal.calldatas,
    proposalDescription
  );
  console.log(`Proposal transaction submitted: ${tx.hash}`);

  const receipt = await tx.wait();
  const createdEvent = receipt.events.find(
    (event) => event.event === "ProposalCreated"
  );

  if (!createdEvent) {
    throw new Error("ProposalCreated event was not present in the transaction receipt.");
  }

  const proposalId = createdEvent.args.proposalId;
  console.log(`Proposal ID: ${proposalId.toString()}`);
  console.log(`Recipient: ${signerAddress}`);
  console.log("The proposal is Pending; wait for its voting delay before voting.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
