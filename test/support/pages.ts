import { once } from "node:events";
import { createServer } from "node:http";

import { onTestFinished } from "vite-plus/test";
import * as z from "zod";

const AddressSchema = z.object({ port: z.number().int() });

export const PAGE_SERVICES = [
  "frontend",
  "synapse",
  "backend",
  "synapse_backend",
  "mail",
] as const;

export type PageService = (typeof PAGE_SERVICES)[number];

const listen = async () => {
  const server = createServer((_request, response) => {
    response.writeHead(404);
    response.end();
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const { port } = AddressSchema.parse(server.address());

  return { port, server };
};

/** Serves a page for each page service, each on a port of its own, until the test ends. */
export const servePages = async () => {
  const listening = await Promise.all(
    PAGE_SERVICES.map(async () => await listen())
  );

  onTestFinished(() => {
    for (const { server } of listening) {
      server.closeAllConnections();
      server.close();
    }
  });

  return new Map(
    PAGE_SERVICES.map((service, index) => [
      service,
      listening[index]?.port ?? 0,
    ])
  );
};

/** A port nothing listens on. */
export const silentPort = async () => {
  const { port, server } = await listen();

  server.close();
  await once(server, "close");

  return port;
};

export const portsVariable = (ports: ReadonlyMap<string, number>) =>
  [...ports].map(([service, port]) => `${service}=${port}`).join(" ");

export const urlOf = (
  ports: ReadonlyMap<string, number>,
  service: PageService
) => `http://localhost:${ports.get(service) ?? 0}`;
