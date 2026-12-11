# ERC20 Governor

In this guide, we're going to talk about using an ERC20 for governance. The token will have two purposes:

1. It will be the token used for voting weight in our Governor contract.
2. It will have a 'mint' function which can only be called when a proposal from the token holders has been successfully executed.

## Governor Repository
To follow along, clone this repository: MintGovernance.

In this repository, you'll find two contracts:

1. MyGovernor - a contract built from the OpenZeppelin Governor Wizard. It has a 1 block voting delay. Local deployments use a 1 block voting period for fast tests, while the deployment script configures Sepolia deployments for 300 blocks (about 1 hour at 12 seconds per block). To make things simpler it does not include a Timelock, although it should be noted that this is standard practice in governance.
2. MyToken - a token which is built to work together with the governor standard. You can re-create it by toggle the Votes checkbox on the openzeppelin erc20 wizard.

## Setup
1. Once you clone the repository, you can run 'npm i' to install all the depedencies
2. Then, you can run 'npx hardhat test' to run the unit tests
3. You should see all test cases passing

## Unit Test Details
Let's take a look at the unit tests in the repository, what are they doing? Let's break it down step by step.

1. Deployment
This first section is being used to deploy the contracts:

```javascript
const transactionCount = await owner.getTransactionCount();

// Predict the Governor address so the token can be deployed first.
const futureGovernorAddress = ethers.utils.getContractAddress({
  from: owner.address,
  nonce: transactionCount + 1
});

const MyToken = await ethers.getContractFactory("MyToken");
const token = await MyToken.deploy(futureGovernorAddress);

const MyGovernor = await ethers.getContractFactory("MyGovernor");
const governor = await MyGovernor.deploy(token.address, 1);
```

First we need to deploy the MyGovernor and MyToken contracts. This looks pretty standard, except for the piece where we need to predict the Governor's address and provide it to MyToken on deployment. The Governor must be deployed after the token because its quorum setup reads the token's clock during construction.

When deploying contracts you'll often find yourself in situation where one contract needs to know the other contract's address on deployment and vice-versa. With our setup, this makes sense because the governor contract depends on the token for voting and the token depends on the governance for its mint function.

To get around this issue we calculate the address of the Governor contract ahead of time. Contract addresses are deterministic for a deployer's address and transaction nonce. The prediction is valid only if the next transaction deploys the token and the following transaction deploys the Governor; any intervening transaction changes the nonce and invalidates it.

2. Delegation
This probably seems like a silly step, but when you're using token governance, its standard to delegate your votes to someone who can then use that voting power. In our case, the owner address receives 10000 tokens when they deploy the token and they want to delegate that voting power to themselves. So this transaction looks like this:

```javascript
await token.delegate(owner.address);
```

The owner is delegating the weight of 10000 tokens to themselves to vote with.

3. Proposing
Once we are ready, we can make a new proposal on the governance system. We could encode any kind of call data or value on this proposal, and we can even specify multiple targets. In our case we're trying to mint an extra 25000 tokens to the owner:

```javascript
const tx = await governor.propose(
  [token.address],
  [0],
  [token.interface.encodeFunctionData("mint", [owner.address, parseEther("25000")])],
  "Give the owner more tokens!"
);
const receipt = await tx.wait();
const event = receipt.events.find(x => x.event === 'ProposalCreated');
const { proposalId } = event.args;
```

 Here we create a proposal to mint 25000 tokens to the owner (by using parseEther here we're taking advantage of the fact that the ERC20 token uses 18 decimals, just like ether). In order to lookup the state of the proposal and vote, we need the proposalId which is something that is emitted when the proposal is created. We grab the proposalId out of the event arguments.

We also need to wait for the block voting delay:

```javascript
// wait for the 1 block voting delay
await hre.network.provider.send("evm_mine");
```

In our case we just need to wait one block before we can start voting on the proposal. This is something you can configure using the OpenZeppelin Governor Wizard

4. Vote on the Proposal
As the owner with 10000 tokens we have the executive power to push this proposal through. Let's go ahead and vote on this proposal so we can execute it:

```javascript
const tx = await governor.castVote(proposalId, 1);  
```

This transaction will cast a vote as the owner with a weight of 10000 tokens. This will be enough for the vote to be successful! Normally, the next step would be to queue this proposal in the Timelock to wait for some period before execution. In this case, we're not using a Timelock so we can go ahead and execute this proposal after the voting period has ended.

5. Execute the Vote
The execute function looks up the proposal by hashed parameters, so we'll need to pass in our parameters here again for it to go look them up:

```javascript
await governor.execute(
  [token.address],
  [0],
  [token.interface.encodeFunctionData("mint", [owner.address, parseEther("25000")])],
  keccak256(toUtf8Bytes("Give the owner more tokens!"))
);
```

This will execute our proposal! If successful, the owner should now have 35000 tokens because the governance proposal will target the ERC20 token and pass in the calldata to mint 25000 tokens.

## Goal: Govern on Sepolia
We just walked through the entire flow in the unit test cases and can see how the governor standard works. Your goal is to now get this deployed and executed on the Sepolia test network. You can do this by:

1. The Hardhat config loads credentials from the repository-root `.env` file. Set `ALCHEMY_SEPOLIA_URL` to your Alchemy Sepolia RPC URL and `WALLET_PRIVATE_KEY` to the private key for a Sepolia-funded account. These variable names are already present in the local `.env`; keep this file private and never commit credentials. The file is ignored by Git.

2. `MyGovernor` accepts the voting period as a constructor argument, which is passed to `GovernorSettings`. For Sepolia, `scripts/deploy.js` selects 300 blocks—about 1 hour if blocks average 12 seconds. Local deployments retain a 1 block period so the tests remain quick. This short window is for an academic testnet exercise, not production governance; production systems generally need longer voting periods.

3. Once you've setup your sepolia network, use the 'scripts/deploy.js' script by running 'npx hardhat run scripts/deploy.js --network sepolia'. This should deploy the two contracts.

4. The scripts in `scripts/` now demonstrate the complete governance flow against the deployed Sepolia contracts. They use `ethers.getContractAt` and the addresses in `scripts/governanceConfig.js`. Run them in order using the same account configured by `WALLET_PRIVATE_KEY`:

```sh
npx hardhat run scripts/delegate.js --network sepolia
npx hardhat run scripts/propose.js --network sepolia
```

The proposal script prints a proposal ID. Add that ID to the root `.env` file:

```text
PROPOSAL_ID=<proposal-id-printed-by-propose.js>
```

Then cast a For vote (support value `1` is the default; set `VOTE_SUPPORT` in `.env` to `0` for Against or `2` for Abstain):

```sh
npx hardhat run scripts/vote.js --network sepolia
```

The voting delay is one block. The vote script checks that the proposal is Active and will stop with its current state if it is too early; wait for another block and retry. After the 300-block voting period has ended (about one hour), execute the proposal:

```sh
npx hardhat run scripts/execute.js --network sepolia
```

The execution script only proceeds when the proposal has Succeeded and verifies that the ID matches the mint action configured by these scripts. If the vote passes, it mints 25,000 MTK to the proposing account. These scripts submit real Sepolia transactions and require test ETH for gas.

### Deployed Contracts and Scripts in Sepolia (Dec 10th 2026)

Governor deployed to 0x16794F34eA851feD95732faf6e626da4147B4Ff9
Token deployed to 0x631F877E0A3CfD35b3cE7a207A68d40D7c2B508e

Delegation transaction submitted: 
0x5b926359ac0935fb599cf2e246fe79a7646b99a5a5ef178c811bcc7e6802b621
Self-delegated voting power: 10000.0 MTK

Proposal transaction submitted: 0x9868c9d99061d83a3774f25e4b64b7e634b7182125dd9143800170443369dbfe
Proposal ID: 2057757957583655033762062750229988669040659279675233736397013755707409171904
Recipient: 0x75bE4dc2c9ae44581abcA87E89a66d3006AfC225
The proposal is Pending; wait for its voting delay before voting.

Vote transaction submitted: 0xa7f361b327c442eaedb90b8ac9b087940461808126f19b1092f457c64dcff10a
Vote recorded: For, weight=10000000000000000000000

Execution transaction submitted: 0x98686453743fe7995bd2be4873a6af0de2356a1b1373853d79d2f334c6560171
Proposal 2057757957583655033762062750229988669040659279675233736397013755707409171904 executed: Give the owner more tokens!