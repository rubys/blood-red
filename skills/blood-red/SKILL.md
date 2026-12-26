---
name: blood-red
description: Build or change a web app on Blood Red, the small Rails-like framework for Blood (routes, models, Turbo live updates, SQLite). Use when a package depends on `red` or `html` from rubys/blood-red, when porting a Rails app or part of one to Blood, or when changing Blood Red itself (`red/`, `html/`, `examples/blog`).
---

# Blood Red

A proof of concept on Blood 0.0.22, which has no backward compatibility before 1.0. Apps pin it by
commit in `package.blood`. Don't put it in production.

**Read Blood's own skill first** (`skills/blood/SKILL.md` in anomalyco/blood, or `blood guide`).
This one covers only what Blood Red adds; the language's rules and traps are there.

- **Inner loop:** edit, then `blood test` (here: `blood test red`, about 8 s).
- **Finish gate:** `blood check` and `blood lint`, plus `blood build` for a binary.
- **The patterns below compile.** Each block is copied from `red/skill_tests.blood` or
  `examples/blog/src/`, which `blood test` runs. Change a block and its source together.

## Rails, here

| Rails | Blood Red |
|---|---|
| `resources :articles`, `root` | `red.resources(mut b, ARTICLES, "articles", json: true)?`, `red.root` in a `red.Site` layer's `draw` |
| A custom route, `get "/scores/:judge/heatlist"` | an operation of a `@derive(red.Routes)` service: `@red.get(path: "/scores/{judge}/heatlist")` |
| Controller action | `red.Site.act(c)` matching `c.action`, or the operation a `Routes` service binds |
| `params[:id]`, `params[:article][:title]` | `c.id()?`, `c.parent_id()?`, `c.segment(back)`, `c.field("article[title]")`, `c.query("x")` |
| `request.body` as JSON | `c.decode<T>()` into a `@derive(std.Json)` struct |
| `render json: value` | `red.render_json(200, value)` of a `@derive(std.Json)` struct, with Rails' content type |
| `rows.index_by(&:id)` in JSON, `as_json(methods: :x)`, `only:` | a `red.Keyed<T>` field: `red.by_id(models)`, `red.Keyed.by(rows, { r => r.id })`, or `red.Keyed { rows: pairs }` for other keys; `@std.Json(flatten) row: T` with the extra fields after it; a struct of just the fields `only:` names |
| `redirect_to path, notice:` | `red.redirect(path, "notice")` (always 303); on the next request pass `c.notice` to the page and answer with `c.page(...)`, which clears it |
| Active Record, `validates :presence`, `length: { minimum: }`, `belongs_to` | `@derive(sql.Row, red.Model)` with `@red.Model(table: ...)`, `presence`, `min_length`, `belongs_to` |
| `Article.all`, `find`, `create`, `update`, `destroy` | the same names, written by the derive; `create`/`update` return `Result<T, Vec<FieldError>>` |
| `Person.where(...)`, `find_by`, `.count` | `red.all_where<Person>("type = ?", [sql.text("Judge")])?`, `red.find_by<T>(...)` (an `Option`), `red.count_where<T>(...)` |
| `includes`, then `heat.entry.lead` | `red.Table.load<Entry>()?` and `entries.get(id)` (`find` for an `Option` id, `only(ids)` for several); `has_many`/`has_one` are `table.index({ f => .Some(f.solo_id) })`, then `.many(id)` or `.one(id)`; `red.ids_of(rows, key)` collects what to look up |
| `self.inheritance_column`, a column named `type` | `@red.Model(column: "type") kind: Option<str>` |
| `counter_cache` | `@red.Model(count_of: "comments.article_id")` on an `i64` field |
| `broadcasts_to`, `turbo_stream_from` | `broadcasts_to: "article_{article_id}_comments"` plus `impl red.Partial`; `red.turbo_stream_from(topic)` in the page |
| `after_save` broadcasts, sent after commit | `provide { red.Cable.Held } { sql.tx_write(...)? }` |
| `Turbo::StreamsChannel.broadcast_*` | `red.broadcast(topic, red.turbo_stream("replace", target, html"..."))` |
| ERB, `<%= %>` | `html"..."` and `html"""..."""`, which escape `$x` and `${expr}`; `http.SafeHtml.raw_trusted(s)` for HTML you trust |
| `link_to`, `button_to`, `pluralize`, `truncate` | `red.link_to`, `red.delete_button`, `red.pluralize`, `red.truncate` |
| `Time.now` stored, `as_json` times | `red.db_now()`, `red.json_time(stored)` |
| `protect_from_forgery` | `Sec-Fetch-Site` and `Origin` checks on every non-GET; there are no form tokens |
| Puma, `config/` | `red.serve(config, hub)`, `red.Config.from_env()` (`PORT`, `DATABASE`, `SECRET_KEY_BASE`) |
| Action Cable, or the `turbo_cable` gem | `red.Cable.Live(hub)` with `red.CableHub.new(secret)` or `red.CableHub.turbo_cable()` |
| Controller and model tests | `test` blocks that `provide` the whole app with `sql.sqlite.Memory` and `red.Cable.Log`, then `http.call` |

## Which kind of route

- **The seven resource actions** on a model: `red.resources` and a `red.Site` that matches
  `c.resource` and `c.action`. See `examples/blog/src/app.blood`.
- **Anything else** (custom paths, JSON APIs, several path parameters): a `@derive(red.Routes)`
  service. A route with no answer is a compile error, and each `str` parameter gets the path
  parameter of its name.
- `red.route(..., custom)` with `.Custom(n)` is the older way to do the second. Don't start new
  code with it.

## Patterns

### A model

A struct that is a row. `str` fields are what a person may set; `i64`, `f64`, `bool` and `Option`s
are read but never set by a draft, so a model can describe a table another program owns.

```blood
@derive(sql.Row, red.Model, Eq, Show)
@red.Model(table: "comments", broadcasts_to: "article_{article_id}_comments")
pub struct Comment {
    pub id: i64,
    @red.Model(belongs_to: true) pub article_id: i64,
    @red.Model(presence: true) pub commenter: str,
    @red.Model(presence: true) pub body: str,
}

impl red.Partial for Comment {
    fn render(c: Self) -> http.SafeHtml { comment_card(c) }
}
```

The table needs `id INTEGER PRIMARY KEY` and `created_at`/`updated_at` text columns; you write
the SQL (`examples/blog/src/schema.blood`). Nothing checks it against the struct.

### A resource action

```blood
.Create => {
    let draft = Article.params(c)
    match Article.create(draft)? {
        .Ok(a) => red.redirect("/articles/${a.id}", "Article was successfully created."),
        .Err(errors) => http.Response.html(422, article_new(draft, errors)),
    }
}
```

### Routes bound to operations

```blood
@derive(Routes)
priv service Marks {
    @red.get(path: "/heats/{heat}/marks")
    fn index(heat: str) -> http.Response fails { sql.Error, std.NotFound }

    @red.post(path: "/heats/{heat}/marks")
    fn create(c: Context, heat: str) -> http.Response fails { sql.Error, std.NotFound }
}

priv layer MarksSite: Site needs { Cable, sql.Db, std.sys.Clock } {
    fn draw(mut b: http.RouterBuilder) fails { http.RouteConflict } { Marks.draw(mut b)? }
    fn act(c: Context) -> http.Response fails { sql.Error, std.NotFound } {
        provide { Marks.Live } { Marks.act(c)? }
    }
    fn error_page(title: str, text: str) -> http.SafeHtml { html"<h1>$title</h1><p>$text</p>" }
}
```

(Inside `namespace red` these are `Routes`, `Site`, `Cable`, `Context`; in an app, `red.Routes`,
`red.Site`, `red.Cable`, `red.Context`.) Each route is written twice, in the service and in the
`Marks.Live` layer that answers it; Blood declares services and layers apart. Path parameters
arrive as `str`: parse them yourself, and decide what a bad one answers.

### A JSON body, and a write whose broadcasts wait for the commit

```blood
fn create(c: Context, heat: str) -> http.Response fails { sql.Error, std.NotFound } {
    let n = std.num.parse_i64(heat) ?? fail std.NotFound {}
    // `decode` fails with the 422 to give; `act` can't fail that way, so answer with it here.
    let mark = match try { c.decode<MarkIn>()? } { .Ok(m) => m, .Err(a) => return a.answer }
    let id = provide { Cable.Held } {
        sql.tx_write(|mut tx: sql.Tx| -> i64 {
            let t: u64 = tx.id()
            provide { sql.InTx(t) } { add_mark(n, mark)? }
        })?
    }
    http.Response.json(201, MarkRow { id, heat: n, value: mark.value })
}

/// The transaction's work: plain `sql.*` calls, which `sql.InTx` puts inside it.
priv fn add_mark(heat: i64, mark: MarkIn) -> i64 needs { Cable, sql.Db, std.sys.Clock } fails { sql.Error } {
    let id = sql.scalar<i64>("INSERT INTO marks (heat, value, updated_at) VALUES (?, ?, ?) RETURNING id",
        [sql.int(heat), mark.value.to_val()?, sql.text(db_now())])?
    broadcast("heat_$heat", turbo_stream("append", "marks", html"<li id=\"mark_$id\">${mark.value ?? ""}</li>"))
    id
}
```

A struct can derive both `sql.Row` and `std.Json`: the row a query returns is then the JSON you
send, and the JSON you receive is the struct you write from. `Option<T>.to_val()` binds `NULL`
for `.None`. A missing `Option` field decodes as `.None`; use `std.FieldPatch<T>` to tell a
missing key from `null`. `std.Json` has no attribute to leave a field out, so where the JSON has
fewer fields than the model, write a struct of just those.

### Side effects that every caller should see

Put a model's callbacks in named functions whose `needs` say what they do, and route every write
through functions that call them, as Red Ballroom's `src/score.blood` does for showcase's
`Score#after_save`. The `needs { red.Cable }` then shows in every handler that writes, so none
can forget to broadcast, and `red.Cable.Held` around the transaction sends after commit.

### Tests: the whole app, in memory

```blood
test "skill: a JSON post is decoded, written in a transaction, and broadcast after it commits" {
    provide { std.sys.Host, sql.sqlite.Memory, Cable.Log, MarksSite, App } {
        skill_tables()?
        let made = http.call(.Post, "/heats/3/marks", JSON, r#"{"value":"GH"}"#)
        assert made.status == 201
        assert body_of(made) == r#"{"id":1,"heat":3,"value":"GH"}"#
        let sent = Sent.take()
        assert sent.len() == 1 && sent[0].0 == "heat_3" && sent[0].1.contains("<li id=\"mark_1\">GH</li>")
        assert body_of(http.call(.Get, "/heats/3/marks")) == r#"[{"id":1,"heat":3,"value":"GH"}]"#
    }
}
```

`red.Cable.Log` keeps broadcasts; `red.Sent.take()` reads them back. `std.sys.Host` already
provides a clock, so adding `std.sys.Clock.Fixed` beside it is `ambiguous_provider`; tests that
need a fixed clock and no HTTP provide `Clock.Fixed` without `Host`, as `red/model_tests.blood`
does.

### The server

```blood
pub fn main() fails { std.sys.IoError, http.RouteConflict, sql.Error, std.NotFound } {
    provide { std.sys.Host } {
        let config = red.Config.from_env()?
        let hub = red.CableHub.new(config.secret)
        defer hub.release()
        provide { std.tasks.Tasks = std.tasks.PoolTasks, sql.sqlite.Open(config.database, busy_ms: 2_000), red.Cable.Live(hub), Blog, red.App } {
            migrate()?
            seed()?
            red.serve(config, hub)?
        }
    }
}
```

Start it from the app's directory: it serves `public/` and writes `storage/` relative to it.

## Write this, not that

| Write | Not | Why |
|---|---|---|
| A named function inside `provide { sql.InTx(t) } { f()? }`, in `sql.tx_write` | queries written in the `tx_write` block itself, or a helper that takes a block | A block keeps the services of where it was written, so its queries go around the transaction ([blood#2557](https://github.com/anomalyco/blood/issues/2557)) |
| `provide { red.Cable.Held } { sql.tx_write(...)? }` | broadcasting inside a bare transaction | Otherwise pages hear of changes before the commit, or of ones rolled back |
| Callbacks as named functions with `needs { red.Cable }` | a trait whose methods broadcast | Traits can't declare `needs` |
| A `@derive(red.Routes)` service and its layer | handlers kept as closures or function pointers | Blood can't keep a closure, and a function pointer can't use services |
| `match try { c.decode<T>()? } { .Ok(v) => v, .Err(a) => return a.answer }` | `c.decode<T>()?` in an action | `Site.act` fails only with `sql.Error` and `std.NotFound`; `http.Answered` must be answered |
| `c.decode<T>()` with a derived struct | walking a `std.json.Value` key by key | Typed, and a body that doesn't fit gets a 422 naming the field |
| A response built as `@derive(std.Json)` structs, `red.Keyed` for hashes | `std.json.Writer` field by field | The struct says what the JSON holds, and model rows go in whole |
| `c.segment(0)` for the **last** `{name}` of the path | counting from the front | It counts from the end; `""` if there's no such segment |
| `sql.Db.run(sql.TxScope.Auto, sql.BatchKind.Exec, insert, vals, stmt_id)` for many rows | `sql.exec` in a loop | `exec` prepares the statement each time; a statement id reuses one |
| `PRAGMA journal_mode = DELETE` right after `sql.sqlite.Open`, when Rails shares the file | leaving it in WAL | `Open` switches to WAL, and Rails then fails with `database is locked` ([blood#4261](https://github.com/anomalyco/blood/issues/4261)) |
| `@derive(red.Model)` struct fields that Rails owns typed as `i64`/`Option<...>` | `str` for every column | `str` fields are the ones a form may set |
| An `ORDER BY` with a tie-breaker (`..., id`) when matching Rails' output | trusting SQLite's row order | Indexes change the order rows come back in |

## Verify against a reference

Blood Red exists to match Rails, so the strongest check is Rails itself, queried live:

- `examples/blog/bin/compare` fetches the same pages from a running Rails blog and from this one,
  and compares them. The Rails blog isn't in the repo: `examples/blog/reference/create-blog`
  generates it (the README's "Compare it with Rails" has the steps).
- Red Ballroom's `bin/compare-*` do the same against showcase, over hundreds of real databases,
  copying each one first and comparing pages, JSON, written rows and broadcasts.

When you port a Rails action, write the comparison before the code, and record each difference
you keep, with its reason, in the app's README.

## Changing Blood Red

Keep app-specific code in the app; put what any app would need in Blood Red. To try a change before
pushing it, commit it locally and point each `url` at `file:///path/to/blood-red` with that commit as `rev`,
then run `blood pkg lock` and every `blood` command with `BLOOD_PKG_ALLOW_LOCAL=1` (`red` reaches
`html` through the same local URL). `.Path` needs both packages in one workspace, and Blood has no
local override that leaves the manifest alone
([blood#7707](https://github.com/anomalyco/blood/issues/7707)), so put the `https://` URL back
before pushing the app. Then push Blood Red, put the commit in each `rev` (an app may have more
than one `package.blood`), and run `blood pkg lock`. Report problems in Blood
itself as issues on anomalyco/blood, which takes issues but not outside pull requests.

After changing a public signature, run `skills/blood-red/sync` to regenerate the list below.

## Limits

- One event loop: a slow query holds up every request. One server process: live updates are in
  memory.
- Models: settable fields are `str`; one `belongs_to`; `presence` and `min_length` only.
  Associations are looked up in preloaded tables (`red.Table`, `red.Index`), not declared on the
  model, and nothing loads them lazily.
- No login, sessions or HTTPS, and no security review.

## Signatures

<!-- BEGIN GENERATED: signatures -->
```text
html/html.blood:
  pub struct Builder
  pub fn Builder.finish(move b: Builder) -> http.SafeHtml
  pub fn Builder.lit(mut b: Builder, s: str)
  pub fn Builder.val<T: ToHtml>(mut b: Builder, x: T)
  pub trait ToHtml
  pub fn begin(_holes: u64, static_bytes: u64) -> Builder
  pub fn empty() -> http.SafeHtml
red/app.blood:
  pub enum Action
  pub layer App: http.App needs { Site, std.sys.Fs, std.sys.Stdio }
  pub struct Context
  pub fn Context.body(c: Context) -> str
  pub fn Context.decode<T: std.Json>(c: Context) -> T fails { http.Answered }
  pub fn Context.field(c: Context, name: str) -> str
  pub fn Context.id(c: Context) -> i64 fails { std.NotFound }
  pub fn Context.page(c: Context, move body: http.SafeHtml) -> http.Response
  pub fn Context.parent_id(c: Context) -> i64 fails { std.NotFound }
  pub fn Context.query(c: Context, name: str) -> str
  pub fn Context.segment(c: Context, back: u64) -> str
  pub const MAX_CUSTOM: u32
  pub const MAX_RESOURCE: u32
  pub struct ResourceOptions
  pub service Site
  pub fn redirect(path: str, notice: str = "") -> http.Response
  pub fn resources(mut b: http.RouterBuilder, resource: u32, name: str, o: ResourceOptions = ResourceOptions {}) fails { http.RouteConflict } requires resource <= MAX_RESOURCE
  pub fn root(mut b: http.RouterBuilder, resource: u32) fails { http.RouteConflict } requires resource <= MAX_RESOURCE
  pub fn route(mut b: http.RouterBuilder, method: http.Method, path: str, resource: u32, custom: u32) fails { http.RouteConflict } requires resource <= MAX_RESOURCE && custom <= MAX_CUSTOM
red/cable.blood:
  pub shareable service Cable
  pub layer Cable.Live(hub: CableHub): Cable needs { std.sys.Net }
  pub struct CableHub
  pub fn CableHub.new(secret: str) -> CableHub
  pub fn CableHub.release(move hub: CableHub)
  pub fn CableHub.run(hub: CableHub) needs { std.sys.Net, std.sys.Poll, std.sys.Clock } fails { std.sys.IoError }
  pub fn CableHub.stop(hub: CableHub)
  pub fn CableHub.turbo_cable() -> CableHub
  pub enum CableProtocol
  pub layer CableRoutes: http.Exchange needs { http.App, Cable }
  pub fn sign_topic(secret: str, topic: str) -> str
  pub fn verified_topic(secret: str, signed: str) -> Option<str>
red/helpers.blood:
  pub fn char_count(s: str) -> u64
  pub fn db_now() -> str needs { std.sys.Clock }
  pub fn delete_button(text: str, action: str, class: str, form_class: str = "button_to") -> http.SafeHtml
  pub fn field_wrapper(errors: Vec<FieldError>, field: str, inner: http.SafeHtml) -> http.SafeHtml
  pub fn humanize(name: str) -> str
  pub fn is_blank(s: str) -> bool
  pub fn json_time(stored: str) -> str
  pub fn link_to(text: str, href: str, class: str) -> http.SafeHtml
  pub fn pluralize(n: i64, noun: str) -> str
  pub fn truncate(s: str, length: u64) -> str requires length >= 3
red/json.blood:
  impl<T: std.Json> std.Json for red.Keyed<T>
  pub struct Keyed<T>
  pub fn Keyed.by<T: Clone>(rows: [T], key: |T| -> i64) -> Keyed<T>
  pub fn Keyed.len<T>(x: Keyed<T>) -> u64
  pub fn by_id<T: Model + Clone>(rows: [T]) -> Keyed<T>
  pub fn render_json<T: std.Json>(status: u16, value: T) -> http.Response
red/model.blood:
  pub struct FieldError
  pub fn FieldError.sentence(e: FieldError) -> str
  pub trait Model
  pub struct ModelAttrs
  pub trait Partial
  pub struct Rule
  pub fn all_where<T: sql.Row + Model>(condition: str, params: [sql.Val]) -> Vec<T> needs { sql.Db } fails { sql.Error }
  pub fn broadcast_removed<T: Model>(gone: Vec<T>) needs { Cable }
  pub fn child<T: sql.Row + Model>(parent: i64, id: i64) -> T needs { sql.Db } fails { sql.Error, std.NotFound }
  pub fn children<T: sql.Row + Model>(parent: i64) -> Vec<T> needs { sql.Db } fails { sql.Error }
  pub fn count_where<T: Model>(condition: str, params: [sql.Val]) -> i64 needs { sql.Db } fails { sql.Error }
  pub fn find_by<T: sql.Row + Model>(condition: str, params: [sql.Val]) -> Option<T> needs { sql.Db } fails { sql.Error }
  pub fn refresh<T: sql.Row + Model + Partial>(id: i64) needs { Cable, sql.Db } fails { sql.Error, std.NotFound }
red/model_derive.blood:
red/routes.blood:
  pub trait Routes
  pub trait delete
  pub trait get
  pub trait patch
  pub trait post
  pub trait put
red/serve.blood:
  pub struct Config
  pub fn Config.from_env() -> Config needs { std.sys.Env, std.sys.Fs, std.sys.Random } fails { std.sys.IoError }
  pub fn serve(config: Config, hub: CableHub) needs { std.sys.Host, std.tasks.Tasks, http.App, Cable } fails { std.sys.IoError, http.RouteConflict }
red/table.blood:
  pub struct Index<T>
  pub fn Index.has<T>(x: Index<T>, id: i64) -> bool
  pub fn Index.many<T: Clone>(x: Index<T>, id: i64) -> Vec<T>
  pub fn Index.one<T: Clone>(x: Index<T>, id: i64) -> Option<T>
  pub struct Table<T>
  pub fn Table.find<T: Clone>(t: Table<T>, id: Option<i64>) -> Option<T>
  pub fn Table.get<T: Clone>(t: Table<T>, id: i64) -> Option<T>
  pub fn Table.has<T>(t: Table<T>, id: i64) -> bool
  pub fn Table.index<T: Clone>(t: Table<T>, key: |T| -> Option<i64>) -> Index<T>
  pub fn Table.len<T>(t: Table<T>) -> u64
  pub fn Table.load<T: sql.Row + Model>() -> Table<T> needs { sql.Db } fails { sql.Error }
  pub fn Table.load_where<T: sql.Row + Model>(condition: str, params: [sql.Val]) -> Table<T> needs { sql.Db } fails { sql.Error }
  pub fn Table.of<T: Model>(move rows: Vec<T>) -> Table<T>
  pub fn Table.only<T: Clone>(t: Table<T>, ids: [i64]) -> Vec<T>
  pub fn ids_of<T>(rows: [T], key: |T| -> Option<i64>) -> Vec<i64>
  pub fn index_rows<T: Clone>(rows: [T], key: |T| -> Option<i64>) -> Index<T>
red/turbo.blood:
  pub layer Cable.Held: Cable needs { Cable }
  pub layer Cable.Log: Cable, Sent
  pub service Sent
  pub fn broadcast(topic: str, move message: http.SafeHtml) needs { Cable }
  pub fn turbo_stream(action: str, target: str, content: http.SafeHtml) -> http.SafeHtml
  pub fn turbo_stream_from(topic: str) -> http.SafeHtml needs { Cable }
  pub fn turbo_stream_remove(target: str) -> http.SafeHtml
```
<!-- END GENERATED: signatures -->
