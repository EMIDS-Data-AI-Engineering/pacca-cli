import { retry } from "../utils/retry.ts";
import type { Page } from "./results.ts";
import type { Stack } from "./stack.ts";

export const PAGES = [
  { label: "Cortex UI", service: "frontend" },
  { label: "Synapse UI", service: "synapse" },
  { label: "Cortex API", service: "backend" },
  { label: "Synapse API", service: "synapse_backend" },
  { label: "Mail (dev)", service: "mail" },
] as const satisfies readonly {
  readonly label: string;
  readonly service: string;
}[];

export const pagesOf = ({ services }: Stack) =>
  PAGES.flatMap(({ label, service }) => {
    const port = services.find(({ name }) => name === service)?.ports[0];

    return port === undefined
      ? []
      : [{ label, service, url: `http://localhost:${port}` } satisfies Page];
  });

/**
 * The note for each page whose service the compose config lacks, since
 * nothing can check that such a page answers.
 */
export const missingPageNotes = ({ services }: Stack) =>
  PAGES.flatMap(({ label, service }) =>
    services.some(({ name }) => name === service)
      ? []
      : [
          `the compose file has no service ${service}, so nothing checks that ${label} answers. Update the page table in pacca`,
        ]
  );

/** How many times `up` asks a page, and how long it waits between asks. */
export const PAGE_TRIES = 20;

export const PAGE_WAIT_MS = 1000;

/**
 * Asks a page until it answers, up to `PAGE_TRIES` times, waiting
 * `PAGE_WAIT_MS` between asks. Gives whether it answered.
 */
export const waitForPage = async (
  ask: () => Promise<boolean>,
  sleep: (ms: number) => Promise<void>
) => {
  const tried = await retry(
    async () =>
      (await ask())
        ? ({ ok: true, value: null } as const)
        : ({ failure: null, ok: false } as const),
    {
      sleep,
      delaysMs: Array.from({ length: PAGE_TRIES - 1 }, () => PAGE_WAIT_MS),
      shouldRetry: () => true,
    }
  );

  return tried.ok;
};
