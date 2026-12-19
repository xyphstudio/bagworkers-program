/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/bagworkers_pay.json`.
 */
export type BagworkersPay = {
  "address": "BGWWoqDkU1K23wswwvh9dwSBJqhJkhHigLwqUERoPFXE",
  "metadata": {
    "name": "bagworkersPay",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Bagworkers service payments: every $BGW paid is burned"
  },
  "instructions": [
    {
      "name": "initialize",
      "docs": [
        "Fixes the $BGW mint for good and makes the caller the admin.",
        "",
        "Only the program's upgrade authority can call it, so nobody can claim a",
        "fresh deployment before its owner does."
      ],
      "discriminator": [
        175,
        175,
        109,
        31,
        13,
        152,
        155,
        237
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint",
          "docs": [
            "The $BGW mint. Classic SPL Token and Token-2022 mints both work."
          ]
        },
        {
          "name": "program",
          "address": "BGWWoqDkU1K23wswwvh9dwSBJqhJkhHigLwqUERoPFXE"
        },
        {
          "name": "programData"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "pay",
      "docs": [
        "Burns `amount` $BGW (in base units) from the payer and records the",
        "payment of `order_id`.",
        "",
        "The receipt's address is derived from the payer and the order, so an",
        "order can be paid only once per wallet and nobody can take over someone",
        "else's order. `expires_at` is the end of the quote in unix seconds: a",
        "payment that lands later fails instead of burning tokens for a stale",
        "quote."
      ],
      "discriminator": [
        119,
        18,
        216,
        65,
        192,
        117,
        122,
        220
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint",
          "writable": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "payerToken",
          "docs": [
            "The payer's own $BGW account. The tokens are burned from here."
          ],
          "writable": true
        },
        {
          "name": "receipt",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  99,
                  101,
                  105,
                  112,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "payer"
              },
              {
                "kind": "arg",
                "path": "orderId"
              }
            ]
          }
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "orderId",
          "type": {
            "array": [
              "u8",
              16
            ]
          }
        },
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "expiresAt",
          "type": "i64"
        }
      ]
    },
    {
      "name": "setAdmin",
      "docs": [
        "Hands the admin role to `new_admin`. Both sign, so a mistyped address",
        "can't lose the role."
      ],
      "discriminator": [
        251,
        163,
        0,
        52,
        91,
        194,
        187,
        92
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "newAdmin",
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "setPaused",
      "docs": [
        "Stops or resumes payments. Admin only."
      ],
      "discriminator": [
        91,
        60,
        125,
        192,
        176,
        225,
        166,
        218
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "paused",
          "type": "bool"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "receipt",
      "discriminator": [
        39,
        154,
        73,
        106,
        80,
        102,
        145,
        153
      ]
    }
  ],
  "events": [
    {
      "name": "paid",
      "discriminator": [
        240,
        193,
        17,
        238,
        238,
        210,
        129,
        235
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "notUpgradeAuthority",
      "msg": "Only the program's upgrade authority can initialize it"
    },
    {
      "code": 6001,
      "name": "notAdmin",
      "msg": "Only the admin can do this"
    },
    {
      "code": 6002,
      "name": "paused",
      "msg": "Payments are paused"
    },
    {
      "code": 6003,
      "name": "zeroAmount",
      "msg": "The amount must be more than zero"
    },
    {
      "code": 6004,
      "name": "quoteExpired",
      "msg": "The quote has expired"
    },
    {
      "code": 6005,
      "name": "wrongMint",
      "msg": "That is not the $BGW mint"
    },
    {
      "code": 6006,
      "name": "overflow",
      "msg": "A counter overflowed"
    }
  ],
  "types": [
    {
      "name": "config",
      "docs": [
        "Settings, and running totals anyone can read."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "docs": [
              "Can pause payments and hand the role over. Nothing else."
            ],
            "type": "pubkey"
          },
          {
            "name": "mint",
            "docs": [
              "The $BGW mint, set once by `initialize`."
            ],
            "type": "pubkey"
          },
          {
            "name": "paused",
            "docs": [
              "While true, `pay` fails."
            ],
            "type": "bool"
          },
          {
            "name": "totalBurned",
            "docs": [
              "All $BGW burned through this program, in base units."
            ],
            "type": "u64"
          },
          {
            "name": "payments",
            "docs": [
              "Number of payments."
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "docs": [
              "Room for later settings without resizing the account."
            ],
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          }
        ]
      }
    },
    {
      "name": "paid",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "orderId",
            "type": {
              "array": [
                "u8",
                16
              ]
            }
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "paidAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "receipt",
      "docs": [
        "Proof that `payer` paid `amount` for `order_id`.",
        "",
        "Layout after the 8-byte discriminator: payer (32), order_id (16),",
        "amount (u64 LE), paid_at (i64 LE), bump (1). The site parses these bytes,",
        "and a test pins them."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "orderId",
            "type": {
              "array": [
                "u8",
                16
              ]
            }
          },
          {
            "name": "amount",
            "docs": [
              "Burned, in base units."
            ],
            "type": "u64"
          },
          {
            "name": "paidAt",
            "docs": [
              "Unix seconds, from the cluster clock."
            ],
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    }
  ]
};
