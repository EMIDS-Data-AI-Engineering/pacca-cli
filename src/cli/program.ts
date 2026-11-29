import { Command } from "@commander-js/extra-typings";

import pkg from "../../package.json" with { type: "json" };

export const program = new Command("pacca").version(pkg.version);
