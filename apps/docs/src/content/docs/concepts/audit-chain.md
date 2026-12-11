---
title: Audit chain
description: How tampering with the audit log is detected.
sidebar:
  order: 7
---

A security system makes decisions people may later dispute: who was blocked, who unblocked them, who changed the rules. A normal database table can be edited without a trace.

## Each record seals the previous one

`hash = SHA-256(previous hash + this record)`

```mermaid
flowchart LR
    A["Record 1<br/>hash A"] --> B["Record 2<br/>includes A"] --> C["Record 3<br/>includes B"]
    C -.copy.-> D["Append-only file<br/>on another volume"]
```

Edit record 2 and its hash changes, so record 3 no longer matches.

## Why a copy outside the database

Someone with full database access could rewrite **every** hash, or cut records off the end, and the chain would still look consistent. The latest hash is therefore copied to an append-only file on its own volume, and verification compares both.

| Tampering | Detected |
| --- | --- |
| A record is altered, deleted or reordered | Yes |
| The whole chain is recomputed | Yes, by the copy |
| Records are cut from the end | Yes, by the copy |
| Records written after the last copy | Only by the chain itself |

Verify it with `pnpm audit:verify` in the risk engine.

A record is written in the same transaction as the change it describes, so it exists if and only if the change does.
