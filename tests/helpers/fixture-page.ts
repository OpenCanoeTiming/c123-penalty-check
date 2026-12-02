import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

const FIXTURE_DIR = new URL('../fixtures/synthetic/', import.meta.url);

type Step = { observedAt: string };

/** The observedAt of every step of fixture `id`, the hydration step first. */
function stepTimes(id: string): number[] {
  const file = JSON.parse(readFileSync(new URL(`${id}.json`, FIXTURE_DIR), 'utf-8')) as { steps: Step[] };
  return file.steps.map((s) => Date.parse(s.observedAt));
}

/**
 * Opens the tablet on fixture `id` (`?source=fixture`) with the page's clock under test control, then
 * plays the first `steps` steps after the hydration step. The fixture source waits each step's gap on
 * the page clock, so a state is reached by a step count, never by waiting in wall time.
 */
export async function openFixture(page: Page, id: string, steps = 0): Promise<{ playTo(step: number): Promise<void> }> {
  const times = stepTimes(id);
  const start = times[0];
  // Install the clock and freeze it before the page loads: from then on it moves only by playTo.
  // The page loads one second after the hydration step; each step then fires one second after its observedAt.
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1000);
  await page.goto(`/?source=fixture&fixture=${id}`);
  await expect(page.getByRole('grid', { name: 'Penalty grid' })).toBeVisible();

  let played = 0;
  const playTo = async (step: number) => {
    if (step > times.length - 1) throw new Error(`fixture ${id} has ${times.length - 1} steps after hydration`);
    if (step === played) return;
    if (step < played) throw new Error('a fixture only plays forward');
    // A millisecond over per step: the fake clock takes a zero gap as 1 ms (the fixture gaps are whole seconds).
    await page.clock.runFor(times[step] - times[played] + (step - played));
    played = step;
  };
  await playTo(steps);
  return { playTo };
}
