import { listOf } from "./format.ts";
import type { MissingEnvFile } from "./results.ts";

/**
 * What pacca says about an env file nothing makes, given the file as it is to
 * be shown.
 */
export const missingEnvFileText = (
  { services }: MissingEnvFile,
  shown: string
) =>
  `${shown} does not exist, and ${listOf(services)} ${services.length === 1 ? "reads" : "read"} it. pacca does not make it`;
