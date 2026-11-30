import { listOf } from "./format.ts";
import type { MigrateResult } from "./results.ts";

/** The result line `pacca migrate` prints on stdout. */
export const renderMigrate = ({ migrations }: MigrateResult) =>
  migrations.length === 0
    ? "No service has migrations\n"
    : `Migrated ${listOf(migrations.map(({ service }) => service))}\n`;
