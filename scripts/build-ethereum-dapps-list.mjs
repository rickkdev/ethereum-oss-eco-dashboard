#!/usr/bin/env node

import { writeFile } from "node:fs/promises";

const OUTPUT = new URL("../data/ethereum-dapps-list.json", import.meta.url);
const AS_OF = new Date().toISOString();

// Curated Ethereum-native applications and protocols. Repository URLs are the
// projects' canonical public repositories; GitHub metadata is refreshed below.
const projects = [
  ["Uniswap", "dex", "https://uniswap.org", ["Uniswap/v4-core:contracts", "Uniswap/v3-core:contracts", "Uniswap/interface:frontend", "Uniswap/sdks:sdk"]],
  ["Curve Finance", "dex", "https://curve.finance", ["curvefi/curve-contract:contracts", "curvefi/curve-frontend:frontend"]],
  ["Balancer", "dex", "https://balancer.fi", ["balancer/balancer-v3-monorepo:monorepo", "balancer/frontend-v3:frontend"]],
  ["Sushi", "dex", "https://www.sushi.com", ["sushiswap/sushiswap:monorepo"]],
  ["CoW Protocol", "dex-aggregator", "https://cow.fi", ["cowprotocol/contracts:contracts", "cowprotocol/services:backend", "cowprotocol/cowswap:frontend"]],
  ["1inch", "dex-aggregator", "https://1inch.io", ["1inch/limit-order-protocol:contracts", "1inch/spot-price-aggregator:contracts"]],
  ["0x Protocol", "dex-infrastructure", "https://0x.org", ["0xProject/protocol:monorepo"]],
  ["Bancor", "dex", "https://bancor.network", ["bancorprotocol/contracts-v3:contracts", "bancorprotocol/webapp:frontend"]],
  ["KyberSwap", "dex-aggregator", "https://kyberswap.com", ["KyberNetwork/ks-sdk-core:sdk", "KyberNetwork/dmm-smart-contracts:contracts"]],
  ["Maverick Protocol", "dex", "https://www.mav.xyz", ["maverickprotocol/maverick-v2-examples:contracts", "maverickprotocol/maverick-v1-interfaces:contracts"]],
  ["DODO", "dex", "https://dodoex.io", ["DODOEX/contractV2:contracts", "DODOEX/dodo-route-contract:contracts"]],
  ["Bebop", "dex", "https://bebop.xyz", ["bebop-dex/bebop-jam-contracts:contracts"]],
  ["AirSwap", "dex", "https://www.airswap.io", ["airswap/airswap-protocols:contracts", "airswap/airswap-web:frontend"]],
  ["ParaSwap", "dex-aggregator", "https://www.paraswap.io", ["paraswap/paraswap-dex-lib:sdk", "paraswap/augustus-v5:contracts"]],
  ["Aave", "lending", "https://aave.com", ["aave/aave-v3-origin:contracts", "aave/aave-v3-core:contracts", "aave/interface:frontend"]],
  ["Compound", "lending", "https://compound.finance", ["compound-finance/comet:contracts", "compound-finance/compound-protocol:contracts"]],
  ["Morpho", "lending", "https://morpho.org", ["morpho-org/morpho-blue:contracts", "morpho-org/sdks:sdk"]],
  ["Euler", "lending", "https://www.euler.finance", ["euler-xyz/euler-vault-kit:contracts", "euler-xyz/ethereum-vault-connector:contracts", "euler-xyz/euler-interfaces:frontend"]],
  ["Spark", "lending", "https://spark.fi", ["sparkdotfi/sparklend-v1-core:contracts", "sparkdotfi/spark-interface:frontend"]],
  ["Liquity", "cdp-stablecoin", "https://www.liquity.org", ["liquity/bold:monorepo", "liquity/dev:monorepo"]],
  ["Gearbox", "leveraged-lending", "https://gearbox.fi", ["Gearbox-protocol/core-v3:contracts", "Gearbox-protocol/sdk:sdk"]],
  ["Ajna", "lending", "https://www.ajna.finance", ["ajna-finance/ajna-core:contracts"]],
  ["Silo Finance", "lending", "https://www.silo.finance", ["silo-finance/silo-contracts-v3:contracts", "silo-finance/silo-contracts-v2:contracts"]],
  ["Fluid", "lending-dex", "https://fluid.io", ["Instadapp/fluid-contracts-public:contracts"]],
  ["Notional", "fixed-rate-lending", "https://notional.finance", ["notional-finance/contracts-v3:contracts", "notional-finance/notional-monorepo:monorepo"]],
  ["Maple Finance", "lending", "https://maple.finance", ["maple-labs/maple-core-v2:contracts", "maple-labs/maple-proxy-factory:contracts"]],
  ["Goldfinch", "lending-rwa", "https://goldfinch.finance", ["goldfinch-eng/mono:monorepo"]],
  ["TrueFi", "lending", "https://truefi.io", ["trusttoken/contracts-pre22:contracts", "trusttoken/truefi-spec:contracts"]],
  ["Lido", "liquid-staking", "https://lido.fi", ["lidofinance/core:contracts", "lidofinance/lido-dao:contracts", "lidofinance/defi-interface:frontend"]],
  ["Rocket Pool", "liquid-staking", "https://rocketpool.net", ["rocket-pool/rocketpool:contracts", "rocket-pool/smartnode:backend"]],
  ["StakeWise", "liquid-staking", "https://stakewise.io", ["stakewise/v3-core:contracts", "stakewise/v3-periphery:contracts", "stakewise/vault-interface:frontend"]],
  ["ether.fi", "liquid-restaking", "https://ether.fi", ["etherfi-protocol/smart-contracts:contracts", "etherfi-protocol/etherfi-avs-operator:backend"]],
  ["EigenLayer", "restaking", "https://www.eigenlayer.xyz", ["Layr-Labs/eigenlayer-contracts:contracts", "Layr-Labs/eigensdk-go:sdk"]],
  ["Symbiotic", "restaking", "https://symbiotic.fi", ["symbioticfi/core:contracts", "symbioticfi/rewards:contracts"]],
  ["Swell", "liquid-restaking", "https://www.swellnetwork.io", ["SwellNetwork/v3-core-public:contracts"]],
  ["Frax", "stablecoin-liquid-staking", "https://frax.finance", ["FraxFinance/frax-solidity:contracts", "FraxFinance/frax-standard-solidity:contracts"]],
  ["Convex Finance", "yield", "https://www.convexfinance.com", ["convex-eth/platform:contracts"]],
  ["Stake DAO", "yield", "https://stakedao.org", ["stake-dao/contracts-monorepo:monorepo"]],
  ["Origin Ether", "liquid-staking", "https://www.originprotocol.com/eth", ["OriginProtocol/origin-dollar:monorepo"]],
  ["Renzo", "liquid-restaking", "https://www.renzoprotocol.com", ["Renzo-Protocol/contracts-public:contracts"]],
  ["Kelp DAO", "liquid-restaking", "https://kelpdao.xyz", ["Kelp-DAO/LRT-rsETH:contracts"]],
  ["Obol", "distributed-validator", "https://obol.org", ["ObolNetwork/charon:backend", "ObolNetwork/obol-stack:monorepo"]],
  ["SSV Network", "distributed-validator", "https://ssv.network", ["ssvlabs/ssv:backend", "ssvlabs/ssv-sdk:sdk", "ssvlabs/ssv-network:contracts"]],
  ["Sky", "cdp-stablecoin", "https://sky.money", ["sky-ecosystem/endgame-toolkit:monorepo", "makerdao/dss:contracts"]],
  ["Ethena", "synthetic-dollar", "https://www.ethena.fi", ["ethena-labs/ethena_sats_adapters:contracts"]],
  ["Reflexer", "cdp-stablecoin", "https://reflexer.finance", ["reflexer-labs/geb:contracts", "reflexer-labs/geb-app:frontend"]],
  ["Angle Protocol", "stablecoin", "https://www.angle.money", ["AngleProtocol/angle-core:contracts", "AngleProtocol/angle-transmuter:contracts"]],
  ["Prisma Finance", "cdp-stablecoin", "https://prismafinance.com", ["prisma-fi/prisma-contracts:contracts"]],
  ["Origin Dollar", "stablecoin-yield", "https://www.originprotocol.com/ousd", ["OriginProtocol/origin-dollar:monorepo"]],
  ["M0", "stablecoin-infrastructure", "https://www.m0.org", ["m0-foundation/protocol:contracts"]],
  ["Yearn", "yield-aggregator", "https://yearn.fi", ["yearn/yearn-vaults-v3:contracts", "yearn/vaults-app:frontend"]],
  ["Pendle", "yield-trading", "https://pendle.finance", ["pendle-finance/pendle-core-v2-public:contracts", "pendle-finance/pendle-sdk-core-v2-public:sdk"]],
  ["Sommelier", "yield-aggregator", "https://www.sommelier.finance", ["PeggyJV/cellar-contracts:contracts", "PeggyJV/steward-registry:backend"]],
  ["Enzyme", "asset-management", "https://enzyme.finance", ["enzymefinance/protocol:contracts", "enzymefinance/enzyme-sdk:sdk"]],
  ["Set Protocol", "asset-management", "https://www.tokensets.com", ["SetProtocol/set-protocol-v2:contracts", "SetProtocol/index-coop-smart-contracts:contracts"]],
  ["Idle", "yield-aggregator", "https://idle.finance", ["Idle-Labs/idle-tranches:contracts", "Idle-Labs/idle-dashboard-new:frontend"]],
  ["Harvest Finance", "yield-aggregator", "https://harvest.finance", ["harvest-finance/harvest-strategy:contracts", "harvest-finance/harvest-front:frontend"]],
  ["Synthetix", "derivatives", "https://synthetix.io", ["Synthetixio/synthetix-v3:contracts", "Synthetixio/synthetix-sdk:sdk"]],
  ["Nexus Mutual", "insurance", "https://nexusmutual.io", ["NexusMutual/smart-contracts:contracts", "NexusMutual/sdk:sdk"]],
  ["Sherlock", "insurance", "https://sherlock.xyz", ["sherlock-protocol/sherlock-v2-core:contracts"]],
  ["ENS", "identity", "https://ens.domains", ["ensdomains/ens-contracts:contracts", "ensdomains/ens-app-v3:frontend"]],
  ["Safe", "wallet-dao-infrastructure", "https://safe.global", ["safe-global/safe-smart-account:contracts", "safe-global/safe-wallet-web:frontend", "safe-global/safe-transaction-service:backend"]],
  ["Aragon", "dao-tooling", "https://aragon.org", ["aragon/osx:contracts", "aragon/app:frontend"]],
  ["Snapshot", "governance", "https://snapshot.box", ["snapshot-labs/snapshot:frontend", "snapshot-labs/snapshot-hub:backend"]],
  ["Tally", "governance", "https://www.tally.xyz", ["withtally/tally-zero:contracts"]],
  ["Juicebox", "crowdfunding", "https://juicebox.money", ["jbx-protocol/juice-contracts-v3:contracts", "jbx-protocol/juice-interface:frontend"]],
  ["OpenSea Seaport", "nft-marketplace-protocol", "https://opensea.io", ["ProjectOpenSea/seaport:contracts", "ProjectOpenSea/seaport-js:sdk"]],
  ["LooksRare", "nft-marketplace", "https://looksrare.org", ["LooksRare/contracts-exchange-v2:contracts", "LooksRare/looksrare-sdk:sdk"]],
  ["Zora", "nft-social", "https://zora.co", ["ourzora/zora-protocol:contracts", "ourzora/zora-1155-contracts:contracts"]],
  ["Manifold", "nft-creator", "https://manifold.xyz", ["manifoldxyz/creator-core-solidity:contracts", "manifoldxyz/client-sdk:sdk"]],
  ["SuperRare", "nft-marketplace", "https://superrare.com", ["superrare/core:contracts", "superrare/rare-sdk:sdk"]],
  ["Superfluid", "payments-streaming", "https://www.superfluid.finance", ["superfluid-finance/protocol-monorepo:monorepo"]],
  ["Sablier", "payments-streaming", "https://sablier.com", ["sablier-labs/lockup:contracts", "sablier-labs/airdrops:contracts"]],
  ["Request Network", "payments", "https://request.network", ["RequestNetwork/requestNetwork:monorepo"]],
  ["Across Protocol", "bridge", "https://across.to", ["across-protocol/contracts:contracts", "across-protocol/sdk:sdk"]],
  ["Hop Protocol", "bridge", "https://hop.exchange", ["hop-protocol/hop:monorepo"]],
  ["LayerZero", "messaging-bridge", "https://layerzero.network", ["LayerZero-Labs/LayerZero-v2:contracts"]],
  ["Stargate", "bridge", "https://stargate.finance", ["stargate-protocol/stargate-v2:contracts"]],
  ["Gnosis Conditional Tokens", "prediction-market-infrastructure", "https://conditional-tokens.readthedocs.io", ["gnosis/conditional-tokens-contracts:contracts", "gnosis/conditional-tokens-market-makers:contracts"]],
  ["Tornado Cash", "privacy", "https://tornado.cash", ["tornadocash/tornado-core:contracts", "tornadocash/tornado-classic-ui:frontend"]],
  ["Centrifuge", "rwa", "https://centrifuge.io", ["centrifuge/liquidity-pools:contracts", "centrifuge/apps:frontend"]],
  ["Ondo Finance", "rwa", "https://ondo.finance", ["ondoprotocol/ondo-v1:contracts"]],
];

const aliases = {
  "Curve Finance": ["Curve DEX"], "Sky": ["Sky Lending", "Sky Money"], "Spark": ["SparkLend", "Spark Savings", "Spark Liquidity Layer"],
  "Uniswap": ["Uniswap V2", "Uniswap V3", "Uniswap V4"], "Compound": ["Compound V2", "Compound V3"], "Morpho": ["Morpho Blue", "Morpho Aave"],
  "ether.fi": ["ether.fi Stake", "ether.fi Liquid"], "Frax": ["Frax Ether", "Frax USD"], "Swell": ["Swell Liquid Staking", "Swell L2"],
  "Origin Ether": ["Origin Ether"], "Origin Dollar": ["Origin Dollar"], "Yearn": ["Yearn Finance"], "Silo Finance": ["Silo Finance"],
  "Fluid": ["Fluid Lending", "Fluid DEX", "Fluid Lite"], "StakeWise": ["StakeWise V2", "StakeWise V3"], "EigenLayer": ["EigenCloud", "EigenLayer"],
  "Kelp DAO": ["Kelp"], "Maple Finance": ["Maple"], "MakerDAO": ["MakerDAO"], "CoW Protocol": ["CoW Swap"],
};

async function getJson(url, headers = {}) {
  const response = await fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": "ethereum-dapps-list-builder", ...headers } });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const ghHeaders = token ? { Authorization: `Bearer ${token}` } : {};
const allProtocols = await getJson("https://api.llama.fi/protocols");
const ethereumHistory = await getJson("https://api.llama.fi/v2/historicalChainTvl/Ethereum");
const ethereumTotal = ethereumHistory.at(-1).tvl;

function marketData(name) {
  const names = new Set([name, ...(aliases[name] || [])].map((x) => x.toLowerCase()));
  const matches = allProtocols.filter((p) => names.has(p.name.toLowerCase()) && Number.isFinite(p.chainTvls?.Ethereum));
  const tvl = matches.reduce((sum, p) => sum + p.chainTvls.Ethereum, 0);
  return tvl > 0 ? {
    ethereum_tvl_usd: Math.round(tvl),
    ethereum_tvl_share_pct: Number((tvl / ethereumTotal * 100).toFixed(4)),
    defillama_protocol_slugs: matches.map((p) => p.slug).sort(),
  } : null;
}

async function repository(spec) {
  const [fullName, role] = spec.split(":");
  try {
    const repo = await getJson(`https://api.github.com/repos/${fullName}`, ghHeaders);
    return {
      role, name: repo.full_name, url: repo.html_url, description: repo.description,
      stars: repo.stargazers_count, forks: repo.forks_count, archived: repo.archived,
      pushed_at: repo.pushed_at, default_branch: repo.default_branch, license: repo.license?.spdx_id || null,
    };
  } catch (error) {
    return { role, name: fullName, url: `https://github.com/${fullName}`, validation_error: String(error.message) };
  }
}

const dapps = [];
for (const [name, category, website, repoSpecs] of projects) {
  const repositories = await Promise.all(repoSpecs.map(repository));
  const lastPush = repositories.map((r) => r.pushed_at).filter(Boolean).sort().at(-1) || null;
  dapps.push({ name, category, website, ethereum_market: marketData(name), repositories, github_last_push_at: lastPush });
}

dapps.sort((a, b) => (b.ethereum_market?.ethereum_tvl_usd || 0) - (a.ethereum_market?.ethereum_tvl_usd || 0) || a.name.localeCompare(b.name));
let tvlRank = 0;
for (const dapp of dapps) {
  if (dapp.ethereum_market) dapp.ethereum_market.ethereum_tvl_rank_in_list = ++tvlRank;
}
const document = {
  title: "Ethereum dapps list",
  generated_at: AS_OF,
  scope: "Active, notable, open-source Ethereum-native protocols and dapps with a meaningful Ethereum mainnet deployment or Ethereum ecosystem role. Multichain projects are included when Ethereum is a core deployment; centralized exchanges, base-layer clients, developer tools, and projects with no identifiable canonical public repository are excluded.",
  methodology: {
    inclusion: ["Ethereum-native or meaningfully deployed on Ethereum mainnet", "notable usage/TVL or established ecosystem importance", "at least one canonical public GitHub repository"],
    market_metric: "Current Ethereum TVL from DefiLlama where an unambiguous protocol-name match exists. ethereum_tvl_share_pct uses DefiLlama's latest Ethereum chain TVL as its denominator. Rank is among matched entries in this curated list, not every protocol on DefiLlama.",
    activity_metric: "github_last_push_at is the newest pushed_at timestamp among the listed repositories; archived is reported per repository. A recent push is evidence of repository activity, not proof of protocol safety.",
    repository_roles: ["contracts", "frontend", "backend", "sdk", "monorepo"],
    caveats: ["No finite list can contain every Ethereum dapp.", "Some production frontends/backends are closed source; only canonical public repositories are listed.", "TVL is unsuitable for wallets, governance, NFT, payments, identity, and infrastructure dapps.", "Protocol TVL can be nested or reused through DeFi composability, so market-share percentages are not additive and may sum above 100%.", "Repository activity and TVL do not imply endorsement or security."],
  },
  sources: [
    { name: "ethereum.org apps", url: "https://ethereum.org/apps/", purpose: "curated Ethereum application discovery" },
    { name: "DefiLlama Ethereum", url: "https://defillama.com/chain/ethereum", purpose: "Ethereum protocol discovery and TVL" },
    { name: "DefiLlama API", url: "https://api.llama.fi/protocols", purpose: "machine-readable Ethereum TVL" },
    { name: "GitHub REST API", url: "https://docs.github.com/en/rest/repos/repos#get-a-repository", purpose: "canonical repository metadata and activity timestamps" },
  ],
  ethereum_tvl_denominator_usd: Math.round(ethereumTotal),
  count: dapps.length,
  dapps,
};

await writeFile(OUTPUT, `${JSON.stringify(document, null, 2)}\n`);
console.log(`Wrote ${dapps.length} dapps to ${OUTPUT.pathname}`);
