#!/usr/bin/env bash
# Builds once, then runs the suite against a classic SPL Token mint and against
# a Token-2022 mint, each on a fresh solana-test-validator.
set -euo pipefail
anchor test --validator legacy
BGW_TOKEN_PROGRAM=token2022 anchor test --skip-build --validator legacy
