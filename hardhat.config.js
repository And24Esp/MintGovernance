require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config({ quiet: true });

const networks = {};
if (process.env.ALCHEMY_SEPOLIA_URL && process.env.WALLET_PRIVATE_KEY) {
  networks.sepolia = {
    url: process.env.ALCHEMY_SEPOLIA_URL,
    accounts: [process.env.WALLET_PRIVATE_KEY],
    chainId: 11155111
  };
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.17",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200
      }
    }
  },
  networks
};
