# Bagworkers Pay

The Solana program behind paid services on [Bagworkers](https://bagworkers-iota.vercel.app). Services are priced in dollars and paid in $BGW, and **every $BGW paid is burned**.

Program id: `BGWWoqDkU1K23wswwvh9dwSBJqhJkhHigLwqUERoPFXE`

## How a payment works

1. The site creates an order and quotes it in $BGW. The quote holds for 30 minutes.
2. The buyer signs `pay(order_id, amount, expires_at)` in their own wallet. The program burns `amount` from the buyer's token account and writes a receipt.
3. The site reads the receipt for the signed-in wallet and that order. The service starts if the receipt belongs to this program, covers the quote, and landed before the quote expired.

A receipt sits at the address derived from `["receipt", payer, order_id]`, and that address can be created only once. So an order can't be paid twice, and nobody can pay into, or block, someone else's order.

## What the program can do

- Burn $BGW from the payer's own account, and only the amount the payer signed for.
- Accept only the $BGW mint fixed by `initialize`. Classic SPL Token and Token-2022 mints both work.
- Refuse a payment that lands after its quote expired, so nobody burns tokens for a stale order.
- Let the admin pause payments, or hand the admin role to another wallet (both wallets sign). The admin can do nothing else.

It cannot hold, move or withdraw tokens. It has no vault, no fee and no treasury.

The program is upgradeable: whoever holds its upgrade authority can replace it. `solana program show BGWWoqDkU1K23wswwvh9dwSBJqhJkhHigLwqUERoPFXE` shows who that is.

## Accounts

| Account | Address seeds | Holds |
| --- | --- | --- |
| `Config` | `["config"]` | admin, mint, paused, total burned, number of payments |
| `Receipt` | `["receipt", payer, order_id]` | payer, order id, amount, time paid |

A `Receipt` is 73 bytes: the 8-byte discriminator, then payer (32), order_id (16), amount (u64, little-endian), paid_at (i64, little-endian, unix seconds) and bump (1). The buyer pays its rent, about 0.0005 SOL at December 2026 rates. Each payment also emits a `Paid` event with the same fields.

## Build and test

| Tool | Version |
| --- | --- |
| Agave CLI (`solana`, `solana-test-validator`) | 4.5.0 |
| `cargo-build-sbf` | 4.6.0 |
| Anchor CLI | 1.2.2 |
| Rust on the host | 1.89 or later |
| Node | 22.6 or later |

Since Agave 4.5, `cargo-build-sbf` no longer comes with the Agave release. Install it with `cargo install cargo-build-sbf --version 4.6.0 --locked`, which needs Rust 1.95. On first use, `anchor build` fetches platform-tools v1.57, whose own rustc 1.95 compiles the program. The host's Rust only builds the IDL.

```sh
anchor build
bash scripts/test-all.sh   # the suite with a classic SPL Token mint, then with a Token-2022 mint
```

`anchor build` makes an SBPF v3 program. Since December 2026 that is the only kind devnet and mainnet accept for new deploys and upgrades (SIMD-0500). For a v3 build, `readelf -h target/deploy/bagworkers_pay.so` shows `Flags: 0x3`. Solana 2.x and Anchor 0.31 build v0 programs, and their deploys fail at the last step.

The tests run on `solana-test-validator` (`anchor test --validator legacy`) instead of Surfpool, the validator anchor 1.x uses by default.

On Windows, run them through WSL with `scripts/wsl.sh`. It builds on WSL's own disk, because building on `/mnt/c` is slow. When the versions above are unpacked in `~/.cache/bagworkers-toolchain`, it puts them first on PATH, so the solana, anchor and node used by other projects stay as they are:

```sh
bash scripts/wsl.sh anchor build
bash scripts/wsl.sh bash scripts/test-all.sh
```

## Keys

`.keys/` is never committed. It holds:

- `program-keypair.json`: gives the program its address. It only matters until the first deploy on a cluster.
- `dev-wallet.json`: a throwaway wallet that pays for local and devnet work, and holds the devnet upgrade authority.
- `devnet-bgw-mint.json`: the test mint used on devnet.

## Devnet

Deployed on 19 December 2026, with the dev wallet as upgrade authority:

| | |
| --- | --- |
| Program | [`BGWWoqDkU1K23wswwvh9dwSBJqhJkhHigLwqUERoPFXE`](https://explorer.solana.com/address/BGWWoqDkU1K23wswwvh9dwSBJqhJkhHigLwqUERoPFXE?cluster=devnet) |
| Test mint | [`2jS6BLUFDEb18nW91uGXMJJRqwkVRm8tZRdLSX4dm5ha`](https://explorer.solana.com/address/2jS6BLUFDEb18nW91uGXMJJRqwkVRm8tZRdLSX4dm5ha?cluster=devnet), 6 decimals |
| First payment | [1.234567 test BGW burned](https://explorer.solana.com/tx/oBbPHTQ3sHdmQGsrCcmN9Z9evt1D26QQJfrdd2gTE5BMg6sbvtu3nFgQEihigPtQuAhQy9UhFaZZPnHKg6XB7ps?cluster=devnet), with its [receipt](https://explorer.solana.com/address/6zgbgH9ezGwb4C6ta4DHZePUXNsfyGtU75moy6pgWtoF?cluster=devnet) |

A payment uses about 14,500 compute units.

To deploy or upgrade it, the dev wallet needs about 0.63 SOL. The command-line faucet is often rate-limited, so fund it at [faucet.solana.com](https://faucet.solana.com) if `solana airdrop` fails.

```sh
solana program deploy target/deploy/bagworkers_pay.so \
  --url devnet --keypair .keys/dev-wallet.json \
  --program-id .keys/program-keypair.json
node scripts/devnet-smoke.js
```

`solana program deploy` uses the upgradeable loader, which `initialize` relies on to find the upgrade authority. The smoke script creates the test mint and the config on its first run, pays one order, and prints explorer links to the payment and its receipt.

## Mainnet

The project owner deploys from their own wallet, which becomes the upgrade authority, and then calls `initialize` with the real $BGW mint.

```sh
solana program deploy target/deploy/bagworkers_pay.so \
  --url mainnet --keypair <owner wallet> \
  --program-id .keys/program-keypair.json
```

The program is about 243 KB. At December 2026 rates, deploying it takes about 0.63 SOL from the owner's wallet. About 0.0012 SOL of that is transaction fees. The rest is rent: it stays locked in the program's account and comes back if the program is ever closed. While the upload runs, the rent sits in a temporary buffer, which is refunded at the end when the program's account is funded.

The deploy doesn't publish the IDL. To let explorers decode the program's instructions, publish it with `anchor idl init -f target/idl/bagworkers_pay.json --provider.cluster mainnet --provider.wallet <owner wallet>`.
