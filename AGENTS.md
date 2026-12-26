# Working on Blood Red

Blood Red is a small Rails-like web framework for [Blood](https://github.com/anomalyco/blood): routes,
models, Turbo live updates and SQLite. It is a proof of concept, and it grows only when an app needs
something: today that's the blog in `examples/blog` and
[Red Ballroom](https://github.com/rubys/red-ballroom), which serves part of a production Rails app.

This file is for changing Blood Red itself. To write an app on it, read
`skills/blood-red/SKILL.md` instead.

## Read first

1. Blood's skill: `skills/blood/SKILL.md` in anomalyco/blood (or `blood guide`).
2. `skills/blood-red/SKILL.md` here: the patterns apps use, which a change must keep working.
3. `README.md`: what the framework does, its limits, and the to-do list.

## Build and test

Needs Blood 0.0.22 (`~/.blood/bin/blood` if it isn't on `PATH`) and Clang 16 or later.

```sh
blood pkg lock
blood test                     # the framework (red, html) and the blog; `blood test red` alone takes ~8 s
blood check && blood lint      # once, before committing
blood build --dev blog.main -o examples/blog/bin/blog
```

- **The blog against Rails:** `examples/blog/bin/compare`, after the setup in the README's "Compare
  it with Rails". The blog's pages, refused forms and live updates must match the Rails blog
  that `examples/blog/reference/create-blog` generates; the README lists the known differences.
- **Speed:** `bench/` (see `bench/README.md`). Run it when a change could affect requests per
  second, latency or memory.

## What belongs here

- **Something any app would need**, found by an app that needed it. What's specific to one app
  stays in that app. The README's to-do list records needs found but not yet met.
- **Rails' behaviour, unless there's a reason not to.** The apps are compared with Rails apps.
  A deliberate difference goes in the README with its reason.
- **Mistakes caught at compile time where possible.** A derive that can refuse a bad attribute,
  a missing partial or a route without a handler should refuse it.
- **Problems in Blood go upstream** as issues on anomalyco/blood, which takes issues but not
  pull requests. Name the issue where you work around it, in code or README.

## When you change something

- **Public API changed:** run `skills/blood-red/sync` to regenerate the skill's signatures, and
  update the README's Rails table if a Rails feature now has a counterpart.
- **A pattern apps use changed or was added:** change `red/skill_tests.blood` and the skill's
  block together. The skill's code is copied from that file (or from `examples/blog/src/`) so
  that `blood test` catches a stale example.
- **A new feature:** add tests in the matching `red/*_tests.blood`, using the whole app in memory
  (`sql.sqlite.Memory`, `red.Cable.Log`, `http.call`) as the existing tests do.
- **Apps pin a commit.** After pushing, an app picks the change up by putting the new commit in each
  `rev` of its `package.blood` files (Red Ballroom has two: the root and `worker/`) and running
  `blood pkg lock` there. To try an unpushed change from an app, commit it locally and point each
  `url` at `file:///path/to/blood-red` with that commit as `rev`, then run `blood pkg lock` and
  every `blood` command with `BLOOD_PKG_ALLOW_LOCAL=1` (`red` reaches `html` through the same local
  URL). `.Path` needs both packages in one workspace, and Blood has no local override that leaves
  the manifest alone ([blood#7707](https://github.com/anomalyco/blood/issues/7707)), so put the
  `https://` URL back before pushing the app.

## Layout

- `red/app.blood`: `Site`, `Context`, resource routes, redirects and the flash, and the `App`
  layer that serves a Site.
- `red/routes.blood`: `@derive(red.Routes)`, routes bound to a service's operations.
- `red/model.blood`, `red/model_derive.blood`: `@derive(red.Model)`.
- `red/table.blood`: preloaded tables (`red.Table`, `red.Index`), for associations.
- `red/json.blood`: JSON responses (`red.render_json`, `red.Keyed`).
- `red/cable.blood`, `red/turbo.blood`: live updates (Action Cable and the `turbo_cable`
  protocol), `Cable.Held`, `Cable.Log`, Turbo Streams.
- `red/helpers.blood`: view helpers. `red/serve.blood`: `Config` and `serve`.
- `html/`: the `html"..."` literal, which escapes what goes into it.
- `examples/blog/`: the Rails blog demo, the script that generates its Rails reference, and the
  comparison.
- `bench/`: the benchmark against Rails.
- `skills/blood-red/`: the skill for app authors and its `sync` script.
