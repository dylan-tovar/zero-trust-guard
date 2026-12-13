---
title: Why a Bearer token is not enough
description: The weakness of bearer tokens and what binding a token to a key changes.
sidebar:
  order: 2
---

`Bearer` means what it says: whoever **bears** the token may use it. It works like cash. The API cannot tell the owner from someone who copied it out of a log, a proxy or a browser extension.

## Shorter lifetimes help, but do not fix it

A token that expires in five minutes limits the damage to five minutes. Inside that window the thief is still indistinguishable from the user.

## Binding the token to a key

Instead of cash, think of a card that needs a signature each time:

1. The client creates a key pair. The private key never leaves it.
2. At login, the server writes the fingerprint of the public key into the token (`cnf.jkt`).
3. On every request, the client signs a small proof with the private key.
4. The server checks that the proof was signed by the key named in the token.

Copying the token is now useless without the private key. That is [DPoP](/zero-trust-guard/concepts/dpop/).

## Where the browser keeps the key

`localStorage` only holds text, so a key saved there can be read by any script on the page and copied to another machine.

IndexedDB can store the `CryptoKey` object itself. `DpopClient.persistent()` creates it as non-extractable: your code can sign with it, but no script can read its bytes. It also survives page reloads.

```ts
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

const client = await DpopClient.persistent({ name: 'my-app' });
```

This does not protect against XSS: an injected script can still sign requests while it runs on your page. It just cannot take the key with it.

## Good and bad practice

| Do | Don't |
| --- | --- |
| Keep the private key non-extractable, as `DpopClient` does by default | Store a private key where scripts can read its bytes |
| Send a bound token with the `DPoP` scheme | Accept a bound token as `Bearer`. The guard rejects it, because that would undo the binding |
| Keep checking ownership in your controllers | Treat a valid proof as permission to read any record |
