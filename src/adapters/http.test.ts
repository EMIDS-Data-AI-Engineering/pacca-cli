import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

import { describe, expect, it, onTestFinished } from "vite-plus/test";
import * as z from "zod";

import { answers } from "./http.ts";

const AddressSchema = z.object({ port: z.number().int() });

const serve = async (
  handle: (request: IncomingMessage, response: ServerResponse) => void
) => {
  const server = createServer(handle);

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });

  const { port } = AddressSchema.parse(server.address());

  return `http://127.0.0.1:${port}/`;
};

describe(answers, () => {
  it.each([
    { name: "a page", status: 200 },
    { name: "a missing page", status: 404 },
    { name: "a method the page refuses", status: 405 },
    { name: "a redirect, which it does not follow", status: 302 },
  ])("counts $name as an answer, asked with HEAD", async ({ status }) => {
    const methods: string[] = [];

    const url = await serve((request, response) => {
      methods.push(request.method ?? "");
      response.writeHead(status, { Location: "http://127.0.0.1:1/" });
      response.end();
    });

    expect({ methods, answered: await answers(url) }).toStrictEqual({
      answered: true,
      methods: ["HEAD"],
    });
  });

  it("says a page that does not answer in time does not answer", async () => {
    const held: IncomingMessage[] = [];

    const url = await serve((request) => {
      held.push(request);
    });

    expect({
      answered: await answers(url, 100),
      held: held.length,
    }).toStrictEqual({
      answered: false,
      held: 1,
    });
  });

  it("says a port nothing listens on does not answer", async () => {
    expect({ answered: await answers("http://127.0.0.1:1/") }).toStrictEqual({
      answered: false,
    });
  });
});
