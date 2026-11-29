<!-- Generated from src/diagnostics/catalog.ts. `vp test` rewrites it when it is out of date. Do not edit it by hand. -->

# pacca error codes

Each section is one code that pacca prints when a run ends with an error. pacca links each error to its section.

## PACCA_UNEXPECTED

- Why: pacca stopped on an error it did not expect
- Fix: report it as a bug in pacca, with all of this output

Example:

```text
[PACCA_UNEXPECTED] pacca stopped on an error it did not expect
╰▶ fix: report it as a bug in pacca, with all of this output
```

## PACCA_USAGE

- Why: unknown option '--colour'
- Fix: run `pacca --help` to see the commands and options

Example:

```text
[PACCA_USAGE] unknown option '--colour'
╰▶ fix: run `pacca --help` to see the commands and options
```
