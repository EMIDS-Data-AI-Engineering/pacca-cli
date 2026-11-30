import { describe, expect, it } from "vite-plus/test";

import { PaccaError } from "../domain/problems.ts";
import { checkPages } from "./up.ts";

const CORTEX_UI = {
  label: "Cortex UI",
  service: "frontend",
  url: "http://localhost:3015",
};

const MAIL = {
  label: "Mail (dev)",
  service: "mail",
  url: "http://localhost:1080",
};

const pagesAnswering = (answering: ReadonlySet<string>) => {
  const events: string[] = [];

  return {
    events,
    input: {
      missingEnvFiles: [],
      pages: [CORTEX_UI, MAIL],
      variant: "up",
      ask: async (url: string) => {
        events.push(`ask ${url}`);

        return await Promise.resolve(answering.has(url));
      },
      showLog: async (services: readonly string[]) => {
        events.push(`log ${services.join(" ")}`);
        await Promise.resolve();
      },
      wait: async () => {
        await Promise.resolve();
      },
    } as const,
  };
};

const problemsOf = async (run: Promise<void>) => {
  try {
    await run;
  } catch (error) {
    if (error instanceof PaccaError) {
      return error.problems;
    }

    throw error;
  }

  return [];
};

describe(checkPages, () => {
  it("asks each page once when every page answers, and shows no log", async () => {
    const { events, input } = pagesAnswering(
      new Set([CORTEX_UI.url, MAIL.url])
    );

    await expect(checkPages(input)).resolves.toBeUndefined();
    expect(events.toSorted()).toStrictEqual([
      `ask ${MAIL.url}`,
      `ask ${CORTEX_UI.url}`,
    ]);
  });

  it("stops on a page that never answers, after showing its service's log, and names its service and address", async () => {
    const { events, input } = pagesAnswering(new Set([CORTEX_UI.url]));

    const problems = await problemsOf(checkPages(input));

    expect(problems).toStrictEqual([
      {
        code: "PACCA_PAGE_SILENT",
        missingEnvFiles: [],
        pages: [MAIL],
        tries: 20,
        variant: "up",
      },
    ]);
    expect(events.filter((event) => event === `ask ${MAIL.url}`)).toHaveLength(
      20
    );
    expect(events.at(-1)).toBe("log mail");
  });
});
