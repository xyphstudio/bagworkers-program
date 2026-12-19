// Pays one order against the program deployed on devnet, with a test mint the
// dev wallet controls, and prints explorer links to check the burn by eye.
// The first run also creates the test mint and initializes the config.
//
//   bash scripts/wsl.sh node scripts/devnet-smoke.js
const anchor = require("@anchor-lang/core");
const { Connection, Keypair, PublicKey, SystemProgram } = require("@solana/web3.js");
const {
  TOKEN_PROGRAM_ID,
  createMint,
  getMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} = require("@solana/spl-token");
const { randomBytes } = require("crypto");
const fs = require("fs");
const path = require("path");
const idl = require("../target/idl/bagworkers_pay.json");

const RPC = process.env.DEVNET_RPC_URL || "https://api.devnet.solana.com";
const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const DECIMALS = 6;
const confirmed = { commitment: "confirmed" };

const root = path.join(__dirname, "..");
const loadKey = (file) =>
  Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(root, file), "utf8"))));
const explorer = (kind, id) => `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;

async function main() {
  const wallet = loadKey(".keys/dev-wallet.json");
  const mintKey = loadKey(".keys/devnet-bgw-mint.json");
  const mint = mintKey.publicKey;
  const connection = new Connection(RPC, "confirmed");
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(wallet), confirmed);
  const program = new anchor.Program(idl, provider);
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);

  if (!(await connection.getAccountInfo(mint))) {
    await createMint(connection, wallet, wallet.publicKey, null, DECIMALS, mintKey, confirmed, TOKEN_PROGRAM_ID);
    console.log("test mint created:", explorer("address", mint.toBase58()));
  }

  if (!(await connection.getAccountInfo(config))) {
    const [programData] = PublicKey.findProgramAddressSync([program.programId.toBuffer()], UPGRADEABLE_LOADER);
    const signature = await program.methods
      .initialize()
      .accountsStrict({
        authority: wallet.publicKey,
        config,
        mint,
        program: program.programId,
        programData,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    console.log("config initialized:", explorer("tx", signature));
  }

  const payerToken = (
    await getOrCreateAssociatedTokenAccount(connection, wallet, mint, wallet.publicKey, false, "confirmed", confirmed, TOKEN_PROGRAM_ID)
  ).address;
  await mintTo(connection, wallet, mint, payerToken, wallet, 100n * 10n ** BigInt(DECIMALS), [], confirmed, TOKEN_PROGRAM_ID);

  const orderId = randomBytes(16);
  const amount = 1_234_567n; // 1.234567 test BGW
  const expiresAt = Math.floor(Date.now() / 1000) + 10 * 60;
  const [receipt] = PublicKey.findProgramAddressSync(
    [Buffer.from("receipt"), wallet.publicKey.toBuffer(), orderId],
    program.programId,
  );

  const supplyBefore = (await getMint(connection, mint, "confirmed", TOKEN_PROGRAM_ID)).supply;
  const signature = await program.methods
    .pay(Array.from(orderId), new anchor.BN(amount.toString()), new anchor.BN(expiresAt))
    .accountsStrict({
      payer: wallet.publicKey,
      config,
      mint,
      payerToken,
      receipt,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  const supplyAfter = (await getMint(connection, mint, "confirmed", TOKEN_PROGRAM_ID)).supply;

  const paid = await program.account.receipt.fetch(receipt);
  const totals = await program.account.config.fetch(config);
  console.log("payment:", explorer("tx", signature));
  console.log("receipt:", explorer("address", receipt.toBase58()));
  console.log("receipt amount:", paid.amount.toString(), "paid at:", new Date(paid.paidAt.toNumber() * 1000).toISOString());
  console.log("supply went down by:", (supplyBefore - supplyAfter).toString());
  console.log("program totals:", totals.totalBurned.toString(), "burned over", totals.payments.toString(), "payments");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
