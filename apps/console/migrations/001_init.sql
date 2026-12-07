-- The console's own storage. The schema `console` is created by the migrator; the engine uses `engine`.

-- The people who can sign in. There is no sign-up: an administrator creates operators from the command line.
CREATE TABLE console.operators (
  id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      text        NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{3,32}$'),
  password_hash text        NOT NULL,
  active        boolean     NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Server-side sessions. Only the SHA-256 of the token is stored, so a leaked table cannot be replayed.
CREATE TABLE console.sessions (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash   char(64)    NOT NULL UNIQUE,
  operator_id  bigint      NOT NULL REFERENCES console.operators (id) ON DELETE CASCADE,
  -- Every form carries it and every action checks it (CSRF).
  csrf_token   text        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  ip           text,
  user_agent   text
);
CREATE INDEX sessions_operator_idx ON console.sessions (operator_id);
CREATE INDEX sessions_expires_idx ON console.sessions (expires_at);

-- Every sign-in attempt, to slow down guessing.
CREATE TABLE console.login_attempts (
  id        bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username  text        NOT NULL,
  ip        text        NOT NULL,
  succeeded boolean     NOT NULL,
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_lookup_idx ON console.login_attempts (username, ip, at DESC);
