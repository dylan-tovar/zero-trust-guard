/** Placeholder body of a screen whose data arrives in a later step. */
export function ComingSoon({ requirement }: { requirement: string }) {
  return (
    <div className="rounded-lg border border-dashed border-line-strong bg-surface p-6 text-sm text-muted">
      This screen is not connected to the engine yet ({requirement}).
    </div>
  );
}
