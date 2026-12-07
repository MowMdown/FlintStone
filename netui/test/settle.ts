// Let pending reads land and render, for checks that something does NOT
// appear. Waits outside act() (inside it, Preact holds renders until the end).
import { act } from '@testing-library/preact';

export async function settle(ms = 1000): Promise<void> {
  await new Promise<void>((r) => setTimeout(r, ms));
  await act(async () => {});
}
