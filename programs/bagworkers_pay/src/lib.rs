//! Bagworkers service payments.
//!
//! Bagworkers sells site services priced in dollars and paid in $BGW. A buyer
//! pays by burning $BGW through this program:
//!
//! 1. The site creates an order and quotes it in $BGW.
//! 2. The buyer signs `pay`, which burns the quoted amount from the buyer's
//!    own token account and writes a receipt for that order.
//! 3. The site reads the receipt at the address derived from the buyer and the
//!    order, checks the amount and the time, and starts the service.
//!
//! Every token paid is burned. The program never holds tokens, so there is
//! nothing in it to drain, and it can only burn what the buyer signed for.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, BurnChecked, Mint, TokenAccount, TokenInterface};

use crate::program::BagworkersPay;

declare_id!("BGWWoqDkU1K23wswwvh9dwSBJqhJkhHigLwqUERoPFXE");

/// Seed of the single config account.
pub const CONFIG_SEED: &[u8] = b"config";
/// Seed prefix of a receipt, whose address is `["receipt", payer, order_id]`.
pub const RECEIPT_SEED: &[u8] = b"receipt";

#[program]
pub mod bagworkers_pay {
    use super::*;

    /// Fixes the $BGW mint for good and makes the caller the admin.
    ///
    /// Only the program's upgrade authority can call it, so nobody can claim a
    /// fresh deployment before its owner does.
    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        ctx.accounts.config.set_inner(Config {
            admin: ctx.accounts.authority.key(),
            mint: ctx.accounts.mint.key(),
            paused: false,
            total_burned: 0,
            payments: 0,
            bump: ctx.bumps.config,
            reserved: [0; 64],
        });
        Ok(())
    }

    /// Burns `amount` $BGW (in base units) from the payer and records the
    /// payment of `order_id`.
    ///
    /// The receipt's address is derived from the payer and the order, so an
    /// order can be paid only once per wallet and nobody can take over someone
    /// else's order. `expires_at` is the end of the quote in unix seconds: a
    /// payment that lands later fails instead of burning tokens for a stale
    /// quote.
    pub fn pay(ctx: Context<Pay>, order_id: [u8; 16], amount: u64, expires_at: i64) -> Result<()> {
        require!(!ctx.accounts.config.paused, PayError::Paused);
        require!(amount > 0, PayError::ZeroAmount);
        let now = Clock::get()?.unix_timestamp;
        require!(now <= expires_at, PayError::QuoteExpired);

        token_interface::burn_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                BurnChecked {
                    mint: ctx.accounts.mint.to_account_info(),
                    from: ctx.accounts.payer_token.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;

        let config = &mut ctx.accounts.config;
        config.total_burned = config
            .total_burned
            .checked_add(amount)
            .ok_or(PayError::Overflow)?;
        config.payments = config.payments.checked_add(1).ok_or(PayError::Overflow)?;

        let payer = ctx.accounts.payer.key();
        ctx.accounts.receipt.set_inner(Receipt {
            payer,
            order_id,
            amount,
            paid_at: now,
            bump: ctx.bumps.receipt,
        });

        emit!(Paid {
            payer,
            order_id,
            amount,
            paid_at: now,
        });
        Ok(())
    }

    /// Stops or resumes payments. Admin only.
    pub fn set_paused(ctx: Context<SetPaused>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        Ok(())
    }

    /// Hands the admin role to `new_admin`. Both sign, so a mistyped address
    /// can't lose the role.
    pub fn set_admin(ctx: Context<SetAdmin>) -> Result<()> {
        ctx.accounts.config.admin = ctx.accounts.new_admin.key();
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init,
        payer = authority,
        space = 8 + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump,
    )]
    pub config: Account<'info, Config>,

    /// The $BGW mint. Classic SPL Token and Token-2022 mints both work.
    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ PayError::NotUpgradeAuthority,
    )]
    pub program: Program<'info, BagworkersPay>,

    #[account(
        constraint = program_data.upgrade_authority_address == Some(authority.key())
            @ PayError::NotUpgradeAuthority,
    )]
    pub program_data: Account<'info, ProgramData>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(order_id: [u8; 16])]
pub struct Pay<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = mint @ PayError::WrongMint,
    )]
    pub config: Account<'info, Config>,

    #[account(mut, mint::token_program = token_program)]
    pub mint: InterfaceAccount<'info, Mint>,

    /// The payer's own $BGW account. The tokens are burned from here.
    #[account(
        mut,
        token::mint = mint,
        token::authority = payer,
        token::token_program = token_program,
    )]
    pub payer_token: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init,
        payer = payer,
        space = 8 + Receipt::INIT_SPACE,
        seeds = [RECEIPT_SEED, payer.key().as_ref(), order_id.as_ref()],
        bump,
    )]
    pub receipt: Account<'info, Receipt>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetPaused<'info> {
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ PayError::NotAdmin,
    )]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct SetAdmin<'info> {
    pub admin: Signer<'info>,

    pub new_admin: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ PayError::NotAdmin,
    )]
    pub config: Account<'info, Config>,
}

/// Settings, and running totals anyone can read.
#[account]
#[derive(InitSpace)]
pub struct Config {
    /// Can pause payments and hand the role over. Nothing else.
    pub admin: Pubkey,
    /// The $BGW mint, set once by `initialize`.
    pub mint: Pubkey,
    /// While true, `pay` fails.
    pub paused: bool,
    /// All $BGW burned through this program, in base units.
    pub total_burned: u64,
    /// Number of payments.
    pub payments: u64,
    pub bump: u8,
    /// Room for later settings without resizing the account.
    pub reserved: [u8; 64],
}

/// Proof that `payer` paid `amount` for `order_id`.
///
/// Layout after the 8-byte discriminator: payer (32), order_id (16),
/// amount (u64 LE), paid_at (i64 LE), bump (1). The site parses these bytes,
/// and a test pins them.
#[account]
#[derive(InitSpace)]
pub struct Receipt {
    pub payer: Pubkey,
    pub order_id: [u8; 16],
    /// Burned, in base units.
    pub amount: u64,
    /// Unix seconds, from the cluster clock.
    pub paid_at: i64,
    pub bump: u8,
}

#[event]
pub struct Paid {
    pub payer: Pubkey,
    pub order_id: [u8; 16],
    pub amount: u64,
    pub paid_at: i64,
}

#[error_code]
pub enum PayError {
    #[msg("Only the program's upgrade authority can initialize it")]
    NotUpgradeAuthority,
    #[msg("Only the admin can do this")]
    NotAdmin,
    #[msg("Payments are paused")]
    Paused,
    #[msg("The amount must be more than zero")]
    ZeroAmount,
    #[msg("The quote has expired")]
    QuoteExpired,
    #[msg("That is not the $BGW mint")]
    WrongMint,
    #[msg("A counter overflowed")]
    Overflow,
}
