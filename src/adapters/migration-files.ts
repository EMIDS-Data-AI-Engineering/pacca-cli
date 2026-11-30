import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import {
  migrationCommand,
  revisionOf,
  scriptLocationOf,
} from "../domain/migrations.ts";
import { statOf, unlessGone } from "./files.ts";

const isFileIn = async (dir: string, name: string) => {
  const stats = await statOf(path.join(dir, name));

  return stats?.isFile() === true;
};

/** What runs the migrations of a service built from `context`, or null. */
export const migrationIn = async (context: string) => {
  const [migratePy, alembicIni] = await Promise.all([
    isFileIn(context, "migrate.py"),
    isFileIn(context, "alembic.ini"),
  ]);

  return migrationCommand({ alembicIni, migratePy });
};

/**
 * Each revision the alembic migrations in `dir` define, with the revisions it
 * follows, or null when `dir` has no `alembic.ini` that names where they are.
 */
export const revisionsIn = async (dir: string) => {
  const ini = await unlessGone(
    readFile(path.join(dir, "alembic.ini"), "utf-8")
  );

  const location = ini === null ? null : scriptLocationOf(ini);

  if (location === null) {
    return null;
  }

  const versions = path.join(dir, location, "versions");
  const names = (await unlessGone(readdir(versions))) ?? [];

  const texts = await Promise.all(
    names
      .filter((name) => name.endsWith(".py"))
      .map(
        async (name) =>
          await unlessGone(readFile(path.join(versions, name), "utf-8"))
      )
  );

  return new Map(
    texts.flatMap((text) => {
      const revision = text === null ? null : revisionOf(text);

      return revision === null ? [] : [[revision.id, revision.downs] as const];
    })
  );
};
