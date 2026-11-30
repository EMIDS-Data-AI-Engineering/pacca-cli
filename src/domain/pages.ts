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
      : [{ label, service, url: `http://localhost:${port}` }];
  });
