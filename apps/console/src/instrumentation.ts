// Next calls this once per server start. A failure here stops the server, which is the point: a console
// with a bad environment or an unmigrated database must not look healthy.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { boot } = await import('./server/boot.ts');
  await boot();
}
