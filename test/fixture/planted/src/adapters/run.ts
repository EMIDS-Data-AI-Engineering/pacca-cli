import { spawn } from "node:child_process";

import { up } from "../actions/up.ts";

export const s = spawn;
export const u = up;
