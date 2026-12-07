-- Demo data. Everything here is synthetic. The risk engine keeps its own schema.

CREATE TABLE demo.users (
  id            uuid PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  display_name  text NOT NULL,
  password_hash text NOT NULL,
  -- The simulated attacker is a valid user on purpose (see PRD 2).
  is_attacker   boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL
);

CREATE TABLE demo.accounts (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES demo.users (id),
  balance_cents bigint NOT NULL CHECK (balance_cents >= 0),
  currency      char(3) NOT NULL DEFAULT 'USD'
);
CREATE INDEX accounts_user_id_idx ON demo.accounts (user_id);

CREATE TABLE demo.products (
  id          integer PRIMARY KEY,
  name        text NOT NULL,
  price_cents integer NOT NULL CHECK (price_cents > 0)
);

-- Sequential ids on purpose: purple-bench simulates enumeration over them.
CREATE TABLE demo.orders (
  id          bigint PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES demo.users (id),
  total_cents integer NOT NULL CHECK (total_cents > 0),
  status      text NOT NULL CHECK (status IN ('pending', 'paid', 'shipped')),
  created_at  timestamptz NOT NULL
);
CREATE INDEX orders_user_id_idx ON demo.orders (user_id);

CREATE TABLE demo.transfers (
  id              uuid PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES demo.users (id),
  from_account_id uuid NOT NULL REFERENCES demo.accounts (id),
  to_account_id   uuid NOT NULL REFERENCES demo.accounts (id),
  amount_cents    bigint NOT NULL CHECK (amount_cents > 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (from_account_id <> to_account_id)
);

-- One row per issued refresh token. `family_id` is the session id (`sid`).
-- Only the hash is stored: a database leak does not leak usable tokens.
CREATE TABLE demo.refresh_tokens (
  id          uuid PRIMARY KEY,
  family_id   uuid NOT NULL,
  user_id     uuid NOT NULL REFERENCES demo.users (id),
  token_hash  text NOT NULL UNIQUE,
  jkt         text NOT NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_family_id_idx ON demo.refresh_tokens (family_id);
