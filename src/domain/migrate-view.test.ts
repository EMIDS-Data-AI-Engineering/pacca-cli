import { describe, expect, it } from "vite-plus/test";

import { renderMigrate } from "./migrate-view.ts";

describe(renderMigrate, () => {
  it("names the services it migrated", () => {
    expect(
      renderMigrate({
        databases: [{ schemas: ["synapse"], service: "postgres" }],
        migrations: [
          { command: ["python", "migrate.py"], ms: 2100, service: "backend" },
          {
            command: ["alembic", "upgrade", "head"],
            ms: 900,
            service: "synapse_backend",
          },
        ],
      })
    ).toBe("Migrated backend and synapse_backend\n");
  });

  it("says when no service has migrations", () => {
    expect(renderMigrate({ databases: [], migrations: [] })).toBe(
      "No service has migrations\n"
    );
  });
});
