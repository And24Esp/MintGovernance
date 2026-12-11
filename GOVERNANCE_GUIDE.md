# How governance works in MintGovernance

This guide explains how `MyGovernor` and `MyToken` work together, how a proposal moves from an idea to an on-chain action, and what to keep in mind when adapting this example beyond a local test network.

## The two-contract design

The project separates voting from the resource being governed:

- **`MyToken` (`MTK`)** is an ERC-20 token with vote delegation and historical vote checkpoints. Token balances determine potential voting power, but holders must delegate before that power can be used.
- **`MyGovernor`** creates proposals, reads voting power from the token, counts votes, decides whether proposals pass, and executes the approved calls.

The relationship is reciprocal:

1. `MyGovernor` is constructed with the address of the token and uses it as an `IVotes` source.
2. `MyToken` is constructed with the Governor's address and only allows that address to call `mint`.
3. During execution, the Governor makes the call to the token. The token sees the Governor as `msg.sender`, so its mint permission check succeeds.

The deployer receives `10,000 MTK` at token deployment. The token has no supply cap, and its `mint` function has no other caller or amount restrictions beyond the Governor-only check. That makes the Governor's proposal and execution rules especially important.

## What makes the vote decentralized?

There is no owner-only function in `MyGovernor` to approve a proposal or directly mint tokens. Anyone can submit a proposal under the configured threshold, and eligible delegated voting power determines the result on-chain. If a proposal passes, the Governor can perform the encoded action.

This is decentralized execution, not a guarantee of equal influence or a complete safety model. Voting power is proportional to delegated token units; the deployer starts with the entire initial supply. Token holders must actively delegate, and this example has no timelock, veto, or emergency pause.

## Governor settings in this project

`MyGovernor` combines OpenZeppelin Governor modules:

| Module | What it provides |
| --- | --- |
| `Governor` | Proposal lifecycle, proposal IDs, vote and execution entry points |
| `GovernorSettings` | Configurable voting delay, voting period, and proposal threshold |
| `GovernorCountingSimple` | For / Against / Abstain vote counting |
| `GovernorVotes` | Voting power and total-supply snapshots from `MyToken` |
| `GovernorVotesQuorumFraction` | Quorum based on a fraction of historical token supply |

The constructor sets the voting delay and accepts a voting-period value from the deployment script. The script keeps local tests fast and uses a longer window on Sepolia:

| Setting | Value | Meaning |
| --- | ---: | --- |
| Voting delay | 1 block | A proposal does not become active immediately; the delay gives the snapshot a fixed point in block history. |
| Voting period | 1 block locally; 300 blocks on Sepolia | Local tests use one block. The Sepolia deployment script uses 300 blocks, approximately 1 hour at 12 seconds per block; this is for an academic testnet exercise, not production governance. |
| Proposal threshold | 0 | No minimum voting weight is required to propose. |
| Quorum fraction | 4% | At least 4% of the token's total supply at the proposal snapshot must participate as For or Abstain votes. |

With `GovernorCountingSimple`, a proposal passes when quorum is met and For votes exceed Against votes. Abstain votes count toward quorum but not toward the For-versus-Against comparison. The `castVote` support values are `0` for Against, `1` for For, and `2` for Abstain.

Proposal state is available through `state(proposalId)`. In OpenZeppelin Governor, the numeric states are Pending (0), Active (1), Canceled (2), Defeated (3), Succeeded (4), Queued (5), Expired (6), and Executed (7). This project does not use a Timelock, so a successful proposal proceeds directly to execution rather than being queued.

## How token balances become voting power

`MyToken` inherits `ERC20Votes` and `ERC20Permit`. `ERC20Votes` records checkpoints so the Governor can ask how many votes an account had at a particular historical block. This prevents a holder from changing their current balance after the snapshot to rewrite the weight of an already-started vote.

Holding tokens alone is not enough: an account must delegate its voting units. A holder can delegate to themselves or another address. For example, the tests delegate the initial supply to the deployer:

```javascript
await token.delegate(owner.address);
```

Delegation is on-chain and can cost gas. Delegating to another address assigns that account the voting power; it does not transfer the tokens. A vote's weight is read from the token's checkpointed voting power at the proposal snapshot.

## Proposal-to-execution walkthrough

The tests demonstrate a proposal to mint `25,000 MTK` to the deployer. The amount is expressed in the token's smallest units; `parseEther` is used because this ERC-20 has 18 decimals.

### 1. Submit a proposal

A proposal consists of one or more target addresses, ETH values, and encoded function calls. These arrays must have matching lengths. The description explains the intent and contributes to the proposal ID.

```javascript
const description = "Give the owner more tokens!";
const targets = [token.address];
const values = [0];
const calldatas = [
  token.interface.encodeFunctionData("mint", [
    owner.address,
    parseEther("25000")
  ])
];

const tx = await governor.propose(targets, values, calldatas, description);
const receipt = await tx.wait();
const event = receipt.events.find((entry) => entry.event === "ProposalCreated");
const { proposalId } = event.args;
```

The calldata is not executed when the proposal is created. It is stored as the proposed action. The `ProposalCreated` event provides the ID needed to inspect and vote on it.

### 2. Wait for the delay and vote

The proposal has a one-block voting delay in this example. Once it is Active, a token holder with delegated voting power can vote:

```javascript
await governor.castVote(proposalId, 1); // 1 = For
```

The vote weight comes from the token's historical checkpoint, not a caller-supplied amount. A vote event reports the voter's weight and choice.

### 3. Let voting finish and inspect the result

The proposal cannot be executed while voting is still active. Once the voting period has ended, check `state(proposalId)`; execution is only appropriate if the state is Succeeded. A proposal can instead become Defeated if quorum is not reached or For votes do not exceed Against votes.

Hardhat tests can advance blocks with `hre.network.provider.send("evm_mine")`. On a live network, the relevant blocks occur naturally, so applications should inspect the proposal state rather than assume a fixed elapsed wall-clock time.

### 4. Execute the approved action

Execution uses the same targets, values, and calldata, plus the hash of the description:

```javascript
const descriptionHash = keccak256(toUtf8Bytes(description));

await governor.execute(targets, values, calldatas, descriptionHash);
```

The Governor calls the token's `mint` function. Since the call originates from the Governor contract, `MyToken`'s `require(governor == msg.sender)` check passes. The deployer's balance becomes `35,000 MTK` in this test scenario: the original `10,000` plus the successfully minted `25,000`.

The same mechanism can authorize other encoded contract calls. Treat proposal contents as executable instructions, not merely poll text.

## Why deployment order is unusual

The contracts need each other's addresses at construction time: the Governor needs the token address for vote queries, and the token needs the Governor address for mint authorization. The Governor's quorum setup also reads the token's clock during construction, so the token must already be deployed. The deployment approach resolves the circular dependency by predicting the Governor's address from the deployer's address and transaction nonce:

1. Predict the Governor address at the nonce after the token deployment.
2. Deploy `MyToken` with that predicted Governor address.
3. Deploy `MyGovernor` with the deployed token address.

Contract addresses are deterministic for a given deployer and nonce, but the prediction is only correct if the nonce assumptions remain true. If another transaction is sent from that account or deployment order changes, the prediction must be recalculated. Verify both deployed addresses and the configured relationship after deployment.

The deployment script gets the deployer signer with `ethers.getSigners()`. Its prediction assumes the token is the next deployment transaction and the Governor is the one after it. It passes a one-block voting period on the local Hardhat network and 300 blocks on Sepolia. The Hardhat Solidity optimizer is enabled so the Governor's deployed bytecode fits within the EVM contract-size limit.

## Running the local example

Install dependencies and run the test suite:

```sh
npm install
npm test
```

The tests deploy both contracts, delegate the deployer's votes, create and vote on a proposal, then execute it and check the new token balance. You can also run the suite directly with `npx hardhat test`.

## Important limitations before using this beyond tests

- **One-block voting is too short for real participation.** Configure a realistic voting period (and usually a delay) before deploying to a public network.
- **There is no Timelock.** A passed proposal can execute as soon as its voting period ends. A Timelock is common in production governance so users have time to review and react to approved actions.
- **The deployer starts with all initial voting tokens.** The example does not distribute tokens or prevent concentration of voting power.
- **Minting is unlimited if governance approves it.** There is no cap or additional token-level policy.
- **Delegation is required.** Undelegated balances do not provide an account with votes.
- **Proposal threshold is zero.** Anyone can create proposals; production systems often set a threshold to reduce spam.
- **The constructor values are initial settings, not immutable policy.** `GovernorSettings` provides governance-only setters for voting delay, voting period, and proposal threshold. A proposal can change them by targeting the Governor with the appropriate setter call.
- **The test network is not a security review.** Production governance should be reviewed for the intended threat model, deployment process, voting rules, and upgrade or recovery strategy.

## Suggested next steps for improving UX for general users

The current workflow is useful for learning, but it expects users to run scripts, copy proposal IDs, understand block-based timing, and interpret raw contract data. The following improvements would make it easier to use without hiding what a proposal will actually do.

### Verify both contracts on Etherscan

Publish the exact source and ABI for `MyToken` and `MyGovernor` using Etherscan's contract verification. This gives users a trustworthy source-code view and makes the explorer's read/write functions, events, and many transaction inputs easier to interpret. It is more dependable than decompilation: a decompiler reconstructs an approximation from bytecode, may time out, and cannot guarantee the original names or source-level intent. Verification improves transparency, but it is not an audit and does not turn every address or transaction hash into a human-readable explanation.

Verification must match the deployed build, including the Solidity compiler version (`0.8.17`), optimizer enabled with 200 runs, and constructor arguments. For the addresses recorded in the README, the arguments are:

- `MyToken`: the deployed Governor address.
- `MyGovernor`: the deployed token address and voting period (`300` on Sepolia).

To automate verification with Hardhat, configure an Etherscan API key (for example, `ETHERSCAN_API_KEY` in the ignored `.env`) and the Hardhat verification plugin. Then the commands will be of this form:

```sh
npx hardhat verify --network sepolia <TOKEN_ADDRESS> <GOVERNOR_ADDRESS>
npx hardhat verify --network sepolia <GOVERNOR_ADDRESS> <TOKEN_ADDRESS> 300
```

Replace the placeholders with the deployed addresses. Do not commit the API key. Once verified, link both contract pages from the README and the user interface.

### Build a wallet-connected governance page

A small web interface could connect to the user's wallet, check that they are on Sepolia, and use the deployed contract ABIs to provide Delegate, Create proposal, Vote, and Execute actions. The wallet should sign transactions locally; never place a private key in browser code. Use the connected address as the account and show the selected network before enabling transactions.

### Translate proposal data into a clear preview

Proposal descriptions are not a substitute for the encoded action. Before a user confirms a proposal or execution, show both:

- The human-written description.
- A decoded action summary, such as “Mint 25,000 MTK to 0x…”, including the full recipient address, target contract, ETH value, and function being called.

For generic proposals, decode targets and calldata using the target contract's ABI when available, and clearly label anything that cannot be decoded. Keep the decoded values tied to the exact on-chain proposal data so the display cannot accidentally describe a different action.

### Make proposal state and timing visible

Show readable states (Pending, Active, Succeeded, Defeated, or Executed), the voting delay, the voting deadline, and a countdown or block progress indicator. Display delegated voting power, the user's vote weight, For/Against/Abstain totals, quorum progress, and the result needed for execution. Explain that this example's 300-block Sepolia period is roughly one hour and can vary with block timing.

### Guide users through each transaction

Offer clear next actions: prompt users to delegate if they have tokens but no delegated votes, enable voting only while a proposal is Active, and enable execution only after it Succeeded. After each wallet confirmation, show the transaction hash with an Etherscan link, a pending/confirmed status, and a readable success or failure message. Format token amounts as MTK rather than raw 18-decimal integers, and explain gas costs before the wallet prompt.

For a larger proposal history, index `ProposalCreated`, `VoteCast`, and execution events rather than making the browser scan every block. Always let users open the source transaction and verified contract on Etherscan for independent inspection.
