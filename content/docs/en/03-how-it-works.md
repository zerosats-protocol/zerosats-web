---
id: design
number: "3"
title: How it works
---

This chapter explains how Zerosats keeps a private ledger on top of a public chain, and what each party can and cannot verify.

## 3.1 Notes

A ZSAT balance is a set of notes. A note records an amount, an owner key and a random value. On chain, only a commitment to the note is published: a hash that reveals nothing about its contents. All commitments form a Merkle tree, and every node keeps the same tree.

When a note is spent, its owner publishes its nullifier: a value derived from the note and the owner's secret key. Each note has exactly one nullifier, so a second spend of the same note is rejected. Nobody else can link a nullifier to the commitment it came from.

## 3.2 Proofs

To spend, a holder proves in zero knowledge that:

- the input notes exist in the commitment tree;
- the holder owns them;
- their nullifiers are computed correctly;
- inputs and outputs balance exactly.

The proof reveals none of the amounts, owners or input positions. Zerosats uses Groth16 proofs over the BN254 curve, generated in the browser and verified by every node. MINT needs no proof, since its inputs are public bitcoin payments; every other transaction that spends ZSAT does.

## 3.3 Writing to Bitcoin

Each Zerosats transaction is carried by Bitcoin transactions. The encrypted payload sits in Taproot witness data; the Bitcoin outputs carry any payments, such as a mint price or a market sale. Because Bitcoin enforces that an output can be spent only once, a market sale and its ZSAT transfer settle together or not at all.

## 3.4 Nodes and the state root

A node reads every Bitcoin block from the mint start height, applies the rules and updates the ledger state: the commitment tree, spent nullifiers, listings, stakes and vouchers. The whole state is summarized in a single hash, the state root. Two honest nodes that have processed the same blocks always compute the same root.

Nodes do not vote and cannot outvote the rules. A node that computes a different root is simply wrong, and anyone can show it by replaying the chain with the validator. You can also compare the state roots that several nodes report.

## 3.5 Signed checkpoints (DIGEST)

Every staked node publishes a signed checkpoint, a DIGEST, at least once every {{const:STATUS_DIGEST_INTERVAL_BLOCKS}} blocks. It is written to Bitcoin and binds the node's key to a block height, that block's hash and the state root at that height.

Once mined, a DIGEST cannot be changed or withdrawn. A node therefore cannot show different roots to different users without leaving public evidence.

The wallet asks several nodes and compares their state roots at the highest block all of them have reached. Nodes that do not answer are not counted. A root is agreed when at least two thirds of the nodes that answered report it: the wallet then reads only from those nodes and warns about any node with a different root. When no root has two thirds behind it, the wallet uses none of them, and nothing can be signed until they agree. No node is preferred, the project's own included.

> [!NOTE]
> With a single node, a user's only independent check is to run a node and compare roots. Anyone can do so.

## 3.6 Trusted setup

Groth16 needs a one-time setup ceremony for each circuit. The setup is secure as long as at least one participant destroyed their secret contribution. Before mainnet, Zerosats runs a public multi-party ceremony. Contributions, transcripts and the final keys will be published, and the hash of each verification key is fixed in the consensus parameters.

<!-- signet-only -->
The signet test network currently uses development proving keys that did not come from a ceremony. Test coins have no value, so this does not affect testing; mainnet will use keys produced by the ceremony.
<!-- /signet-only -->

<!-- rehearsal-only -->
The rehearsal network uses a separate set of proof keys. The project made them alone, without a public multi-party ceremony, so the project could forge proofs on this network. Rehearsal coins have no value and are void when the rehearsal ends. Mainnet will not use these keys; it will use keys produced by the ceremony.
<!-- /rehearsal-only -->

## 3.7 What stays public

Zerosats hides balances, amounts and who pays whom in ZSAT. It does not hide:

- the Bitcoin side: addresses that pay for mints, purchases or the fees of semi-privacy transactions;
- transaction types and timing;
- market listings: lot sizes and prices are public so buyers can take them.
