import * as anchor from "@anchor-lang/core";
import { BN, Program } from "@anchor-lang/core";
import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createMint,
  getAccount,
  getMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { expect } from "chai";
import { randomBytes } from "crypto";
import idl from "../target/idl/bagworkers_pay.json";
import type { BagworkersPay } from "../target/types/bagworkers_pay";

// The suite runs once per token program. BGW_TOKEN_PROGRAM=token2022 switches
// the test mint to Token-2022, since $BGW may launch on either.
const USE_2022 = process.env.BGW_TOKEN_PROGRAM === "token2022";
const TOKEN_PROGRAM = USE_2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
const DECIMALS = 6;
const bgw = (n: number) => BigInt(Math.round(n * 10 ** DECIMALS));

const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const confirmed = { commitment: "confirmed" as const };

/** Awaits a transaction that must fail, and checks the reason. */
async function expectFailure(attempt: Promise<unknown>, reason: RegExp) {
  let error: unknown;
  try {
    await attempt;
  } catch (caught) {
    error = caught;
  }
  expect(error, "the transaction should have failed").to.exist;
  const e = error as {
    message?: string;
    logs?: string[];
    transactionLogs?: string[];
    error?: { errorCode?: { code?: string } };
  };
  const text = [
    e.error?.errorCode?.code,
    e.message,
    ...(e.logs ?? []),
    ...(e.transactionLogs ?? []),
  ].join("\n");
  expect(text).to.match(reason);
}

describe(`bagworkers_pay with a ${USE_2022 ? "Token-2022" : "classic SPL Token"} mint`, () => {
  const env = anchor.AnchorProvider.env();
  const connection = new Connection(env.connection.rpcEndpoint, "confirmed");
  const provider = new anchor.AnchorProvider(connection, env.wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);
  const program = new Program<BagworkersPay>(idl as BagworkersPay, provider);
  // The provider wallet deployed the program, so it is the upgrade authority.
  const authority = (provider.wallet as anchor.Wallet).payer;

  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const [programData] = PublicKey.findProgramAddressSync(
    [program.programId.toBuffer()],
    UPGRADEABLE_LOADER,
  );
  const receiptOf = (payer: PublicKey, orderId: Buffer) =>
    PublicKey.findProgramAddressSync(
      [Buffer.from("receipt"), payer.toBuffer(), orderId],
      program.programId,
    )[0];
  const inMinutes = (minutes: number) => new BN(Math.floor(Date.now() / 1000) + minutes * 60);

  const alice = Keypair.generate();
  const bob = Keypair.generate();
  const stranger = Keypair.generate();
  let mint: PublicKey;
  let otherMint: PublicKey;
  let aliceToken: PublicKey;
  let bobToken: PublicKey;
  let aliceOtherToken: PublicKey;

  const tokenBalance = async (account: PublicKey) =>
    (await getAccount(connection, account, "confirmed", TOKEN_PROGRAM)).amount;
  const supply = async () => (await getMint(connection, mint, "confirmed", TOKEN_PROGRAM)).supply;

  function pay(
    payer: Keypair,
    orderId: Buffer,
    amount: bigint,
    options: { expiresAt?: BN; payerToken?: PublicKey; mint?: PublicKey } = {},
  ) {
    return program.methods
      .pay(Array.from(orderId), new BN(amount.toString()), options.expiresAt ?? inMinutes(10))
      .accountsStrict({
        payer: payer.publicKey,
        config,
        mint: options.mint ?? mint,
        payerToken: options.payerToken ?? (payer === alice ? aliceToken : bobToken),
        receipt: receiptOf(payer.publicKey, orderId),
        tokenProgram: TOKEN_PROGRAM,
        systemProgram: SystemProgram.programId,
      })
      .signers([payer])
      .rpc();
  }

  function initialize(signer: Keypair, mintAddress: PublicKey) {
    return program.methods
      .initialize()
      .accountsStrict({
        authority: signer.publicKey,
        config,
        mint: mintAddress,
        program: program.programId,
        programData,
        systemProgram: SystemProgram.programId,
      })
      .signers(signer === authority ? [] : [signer])
      .rpc();
  }

  function setPaused(admin: Keypair, paused: boolean) {
    return program.methods
      .setPaused(paused)
      .accountsStrict({ admin: admin.publicKey, config })
      .signers(admin === authority ? [] : [admin])
      .rpc();
  }

  function setAdmin(admin: Keypair, next: Keypair) {
    return program.methods
      .setAdmin()
      .accountsStrict({ admin: admin.publicKey, newAdmin: next.publicKey, config })
      .signers([admin, next].filter((k) => k !== authority))
      .rpc();
  }

  before(async () => {
    // SOL for receipt rent and account creation.
    const funding = new Transaction();
    for (const wallet of [alice, bob, stranger]) {
      funding.add(
        SystemProgram.transfer({
          fromPubkey: authority.publicKey,
          toPubkey: wallet.publicKey,
          lamports: LAMPORTS_PER_SOL,
        }),
      );
    }
    await provider.sendAndConfirm(funding);

    mint = await createMint(connection, authority, authority.publicKey, null, DECIMALS, undefined, confirmed, TOKEN_PROGRAM);
    otherMint = await createMint(connection, authority, authority.publicKey, null, DECIMALS, undefined, confirmed, TOKEN_PROGRAM);

    const tokenAccount = async (mintAddress: PublicKey, owner: PublicKey) =>
      (
        await getOrCreateAssociatedTokenAccount(
          connection,
          authority,
          mintAddress,
          owner,
          false,
          "confirmed",
          confirmed,
          TOKEN_PROGRAM,
        )
      ).address;
    aliceToken = await tokenAccount(mint, alice.publicKey);
    bobToken = await tokenAccount(mint, bob.publicKey);
    aliceOtherToken = await tokenAccount(otherMint, alice.publicKey);

    for (const [mintAddress, account] of [
      [mint, aliceToken],
      [mint, bobToken],
      [otherMint, aliceOtherToken],
    ] as const) {
      await mintTo(connection, authority, mintAddress, account, authority, bgw(1000), [], confirmed, TOKEN_PROGRAM);
    }
  });

  it("refuses to initialize for anyone but the upgrade authority", async () => {
    await expectFailure(initialize(stranger, mint), /NotUpgradeAuthority/);
  });

  it("initializes with the $BGW mint and the deployer as admin", async () => {
    await initialize(authority, mint);
    const state = await program.account.config.fetch(config);
    expect(state.admin.toBase58()).to.equal(authority.publicKey.toBase58());
    expect(state.mint.toBase58()).to.equal(mint.toBase58());
    expect(state.paused).to.equal(false);
    expect(state.totalBurned.toString()).to.equal("0");
    expect(state.payments.toString()).to.equal("0");
  });

  it("cannot be initialized again, so the mint stays fixed", async () => {
    await expectFailure(initialize(authority, otherMint), /already in use/);
    const state = await program.account.config.fetch(config);
    expect(state.mint.toBase58()).to.equal(mint.toBase58());
  });

  it("burns the payment and writes a receipt", async () => {
    const orderId = randomBytes(16);
    const amount = bgw(12.5);
    const balanceBefore = await tokenBalance(aliceToken);
    const supplyBefore = await supply();

    const signature = await pay(alice, orderId, amount);

    expect(await tokenBalance(aliceToken)).to.equal(balanceBefore - amount);
    expect(await supply()).to.equal(supplyBefore - amount);

    const receipt = await program.account.receipt.fetch(receiptOf(alice.publicKey, orderId));
    expect(receipt.payer.toBase58()).to.equal(alice.publicKey.toBase58());
    expect(Buffer.from(receipt.orderId).equals(orderId)).to.equal(true);
    expect(receipt.amount.toString()).to.equal(amount.toString());
    expect(Math.abs(receipt.paidAt.toNumber() - Date.now() / 1000)).to.be.lessThan(120);

    const state = await program.account.config.fetch(config);
    expect(state.totalBurned.toString()).to.equal(amount.toString());
    expect(state.payments.toString()).to.equal("1");

    // The event an indexer can read from the transaction's logs.
    const tx = await connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    const parser = new anchor.EventParser(program.programId, program.coder);
    const events = [...parser.parseLogs(tx?.meta?.logMessages ?? [])];
    expect(events).to.have.length(1);
    expect(events[0].name.toLowerCase()).to.equal("paid");
    expect(events[0].data.amount.toString()).to.equal(amount.toString());
    expect(events[0].data.payer.toBase58()).to.equal(alice.publicKey.toBase58());
  });

  it("lays the receipt out the way the site reads it", async () => {
    const orderId = randomBytes(16);
    const amount = bgw(3.25);
    await pay(alice, orderId, amount);

    const account = await connection.getAccountInfo(receiptOf(alice.publicKey, orderId));
    expect(account?.owner.toBase58()).to.equal(program.programId.toBase58());
    const data = account!.data;
    const discriminator = idl.accounts.find((a) => a.name === "Receipt")!.discriminator;

    expect(data.length).to.equal(73);
    expect([...data.subarray(0, 8)]).to.deep.equal(discriminator);
    expect(new PublicKey(data.subarray(8, 40)).toBase58()).to.equal(alice.publicKey.toBase58());
    expect(data.subarray(40, 56).equals(orderId)).to.equal(true);
    expect(data.readBigUInt64LE(56)).to.equal(amount);
    expect(Math.abs(Number(data.readBigInt64LE(64)) - Date.now() / 1000)).to.be.lessThan(120);
  });

  it("refuses a second payment for the same order", async () => {
    const orderId = randomBytes(16);
    await pay(alice, orderId, bgw(1));
    const balanceBefore = await tokenBalance(aliceToken);

    await expectFailure(pay(alice, orderId, bgw(2)), /already in use/);
    expect(await tokenBalance(aliceToken)).to.equal(balanceBefore);
  });

  it("keeps the same order number apart for each wallet", async () => {
    const orderId = randomBytes(16);
    await pay(alice, orderId, bgw(1));
    // Bob can't block or fill Alice's order: his payment gets its own receipt.
    await pay(bob, orderId, bgw(1));

    const aliceReceipt = await program.account.receipt.fetch(receiptOf(alice.publicKey, orderId));
    const bobReceipt = await program.account.receipt.fetch(receiptOf(bob.publicKey, orderId));
    expect(aliceReceipt.payer.toBase58()).to.equal(alice.publicKey.toBase58());
    expect(bobReceipt.payer.toBase58()).to.equal(bob.publicKey.toBase58());
  });

  it("refuses any token but $BGW", async () => {
    await expectFailure(
      pay(alice, randomBytes(16), bgw(1), { mint: otherMint, payerToken: aliceOtherToken }),
      /WrongMint/,
    );
  });

  it("burns only from the payer's own account", async () => {
    const bobBefore = await tokenBalance(bobToken);
    await expectFailure(
      pay(alice, randomBytes(16), bgw(1), { payerToken: bobToken }),
      /ConstraintTokenOwner/,
    );
    expect(await tokenBalance(bobToken)).to.equal(bobBefore);
  });

  it("refuses a payment after the quote expires", async () => {
    await expectFailure(
      pay(alice, randomBytes(16), bgw(1), { expiresAt: inMinutes(-5) }),
      /QuoteExpired/,
    );
  });

  it("refuses a zero amount", async () => {
    await expectFailure(pay(alice, randomBytes(16), 0n), /ZeroAmount/);
  });

  it("refuses more than the payer holds", async () => {
    const held = await tokenBalance(aliceToken);
    await expectFailure(pay(alice, randomBytes(16), held + 1n), /insufficient funds/i);
    expect(await tokenBalance(aliceToken)).to.equal(held);
  });

  it("lets only the admin pause payments", async () => {
    await expectFailure(setPaused(stranger, true), /NotAdmin/);

    await setPaused(authority, true);
    await expectFailure(pay(alice, randomBytes(16), bgw(1)), /Paused/);

    await setPaused(authority, false);
    await pay(alice, randomBytes(16), bgw(1));
  });

  it("hands the admin role over only when both wallets sign", async () => {
    const next = Keypair.generate();
    await expectFailure(setAdmin(stranger, next), /NotAdmin/);

    await setAdmin(authority, next);
    expect((await program.account.config.fetch(config)).admin.toBase58()).to.equal(
      next.publicKey.toBase58(),
    );
    await expectFailure(setPaused(authority, true), /NotAdmin/);

    await setAdmin(next, authority);
    expect((await program.account.config.fetch(config)).admin.toBase58()).to.equal(
      authority.publicKey.toBase58(),
    );
  });

  it("keeps the totals in step with every burn", async () => {
    const state = await program.account.config.fetch(config);
    // 12.5 and 3.25, then 1 each from the repeated order, Alice and Bob's
    // shared order number, and the payment after the pause.
    expect(state.totalBurned.toString()).to.equal(bgw(19.75).toString());
    expect(state.payments.toString()).to.equal("6");
  });
});
