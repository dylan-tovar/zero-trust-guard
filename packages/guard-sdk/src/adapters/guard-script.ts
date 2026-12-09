/**
 * Atomic guard script. Kept as a string (not a .lua file) so `tsc` ships it
 * with the package without a copy step.
 *
 * KEYS: 1 block ip, 2 block sid, 3 jti, 4 rate, 5 score, 6 heartbeat, 7 account restriction
 * ARGV: 1 window (s), 2 limit, 3 jti ttl (s), 4 use jti (0|1), 5 use sid (0|1), 6 use sub (0|1)
 *
 * Single Redis instance only: in Redis Cluster the keys would land in
 * different slots and the script would fail.
 */
export const GUARD_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 1 then return {'blocked_ip'} end
if ARGV[5] == '1' and redis.call('EXISTS', KEYS[2]) == 1 then return {'blocked_sid'} end
if ARGV[4] == '1' and redis.call('EXISTS', KEYS[3]) == 1 then return {'replay'} end
local n = redis.call('INCR', KEYS[4])
if n == 1 or redis.call('TTL', KEYS[4]) == -1 then redis.call('EXPIRE', KEYS[4], ARGV[1]) end
if n > tonumber(ARGV[2]) then return {'rate'} end
if ARGV[4] == '1' then redis.call('SET', KEYS[3], '1', 'EX', ARGV[3]) end
local score = ''
if ARGV[5] == '1' then score = redis.call('GET', KEYS[5]) or '' end
local cap = ''
if ARGV[6] == '1' then cap = redis.call('GET', KEYS[7]) or '' end
return {'ok', score, redis.call('EXISTS', KEYS[6]), cap}
`;
