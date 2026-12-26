# Blood Red

A small web framework for [Blood](https://github.com/anomalyco/blood), modelled on Rails and
[Loco](https://loco.rs). *Red* is Spanish for network, and the color of rubies. This is an
independent project, not part of Blood.

**This is a proof of concept** on a language that hasn't reached 1.0. It has one example, the Rails
blog demo with live updates, and does only what that example and
[Red Ballroom](https://github.com/rubys/red-ballroom) need. Red Ballroom serves part of a production
Rails app, [showcase](https://github.com/rubys/showcase), from that app's own databases. Don't put
Blood Red in production.
Claude wrote most of the code.

## Run the blog

Needs Blood 0.0.22 and Clang 16 or later.

```sh
blood pkg lock
blood test
blood build --dev blog.main -o examples/blog/bin/blog
cd examples/blog && bin/blog        # http://localhost:3000
```

Start it from `examples/blog`, because it reads `public/` and writes `storage/` in the current
directory. The first start creates the tables and adds three articles.

| Variable | Default | |
|---|---|---|
| `PORT` | `3000` | |
| `DATABASE` | `storage/app.sqlite3` | The SQLite file |
| `SECRET_KEY_BASE` | made up once, in `storage/secret_key` | Signs live update topics |

## What an app looks like

A model is a struct. The derive writes its finders, validations and live updates:

```blood
@derive(sql.Row, red.Model, Eq, Show)
@red.Model(table: "comments", broadcasts_to: "article_{article_id}_comments")
pub struct Comment {
    pub id: i64,
    @red.Model(belongs_to: true) pub article_id: i64,
    @red.Model(presence: true) pub commenter: str,
    @red.Model(presence: true) pub body: str,
}
```

An action matches on what was asked for. `create` hands back either the new row or what was wrong
with it:

```blood
.Create => {
    let draft = Article.params(c)
    match Article.create(draft)? {
        .Ok(a) => red.redirect("/articles/${a.id}", "Article was successfully created."),
        .Err(errors) => http.Response.html(422, article_new(draft, errors)),
    }
}
```

Mistakes in a model, such as an unknown field in `broadcasts_to` or a missing partial, are compile
errors.

| Rails | Here |
|---|---|
| `resources :articles`, `root` | `red.resources`, `red.root` (`red/app.blood`) |
| Controllers, `params`, custom routes, `redirect_to`, `flash` | `red.Site`, `red.Context`, `red.redirect` (`red/app.blood`) |
| Active Record, `validates`, `belongs_to` | `@derive(red.Model)` (`red/model.blood`) |
| `where`, `find_by`, `count`, `includes` | `red.all_where`, `red.find_by`, `red.count_where`, `red.Table` (`red/table.blood`) |
| `render json:`, `index_by(&:id)`, `as_json(methods:)` | `red.render_json`, `red.Keyed`, `@std.Json(flatten)` (`red/json.blood`) |
| `broadcasts_to`, `turbo_stream_from` | `broadcasts_to:`, `red.turbo_stream_from` (`red/turbo.blood`) |
| Action Cable, or the `turbo_cable` gem | `red.Cable` and `red.CableHub` (`red/cable.blood`) |
| ERB | `html"..."`, which escapes what goes into it (`html/`) |
| `link_to`, `button_to`, `pluralize`, `truncate` | the same, except `red.delete_button` (`red/helpers.blood`) |
| Puma, `config/` | `red.serve`, `red.Config` (`red/serve.blood`) |

The browser side is Turbo from the `turbo-rails` gem, unchanged.

## Compare it with Rails

The blog's pages, refused forms and live updates match those of the app that
`examples/blog/reference/create-blog` generates. To check the pages (needs Rails, made with 8.1.4.1):

```sh
cd examples/blog
(cd reference && ./create-blog rails-blog && cd rails-blog && bin/rails db:prepare)
(cd reference/rails-blog && bin/rails server -p 4100)     # leave running

DATABASE=storage/compare.sqlite3 bin/blog                 # once, to create the tables; then stop it
bin/copy-rails-rows
DATABASE=storage/compare.sqlite3 bin/blog                 # leave running
bin/compare
```

Known differences: every redirect after a change is a 303, JSON is read-only, and destroying an
article with comments doesn't also broadcast a `replace` for the article that is gone.

## Benchmark

[`bench/`](bench/README.md) runs the blog against the same blog in Rails, in production mode, and
times how long an edit takes to reach the page and the tests.

## Limitations

**Speed and scale**

- Everything runs on one event loop, so a slow query holds up every other request. Blood's `http` has
  worker threads and its SQLite layer has a pool of reading connections, but worker threads can't
  use `sql.Db` until [blood#3807](https://github.com/anomalyco/blood/issues/3807) is done.
- SQLite takes one write at a time, so writes will queue even with worker threads.
- Live updates are kept in memory. Run one server process: browsers on another wouldn't be told.

**Live updates**

- A page that loses its connection reconnects, but isn't sent what it missed until it's reloaded.
- There is only Turbo's stream channel: no custom channels, and no messages from the browser.
- `/cable` compares `Origin` with `Host`, so a proxy must pass `Host` through.
- Once there are worker threads, two edits to one row at the same moment could be broadcast in the
  wrong order.

**Models**

- A field that people set must be `str`. A model can have one `belongs_to`, and a count of its
  children is the only other association it declares. Other associations are looked up in
  preloaded tables (`red.Table` by id, `red.Index` by a foreign key), as `includes` would load
  them; nothing loads an association lazily.
- The only validations are `presence` and `min_length`.
- Creating a row reads it back with a second query.
- Tables and migrations are SQL that you write, and nothing checks them against the structs.

**Security**

- Changes are protected by the browser's `Sec-Fetch-Site` and `Origin` headers, not form tokens.
- There is no login, session or HTTPS. Nothing here has had a security review.

## To do

These come from porting Red Ballroom, and each would remove code that it repeats.

- [ ] **Typed path parameters in `@derive(red.Routes)`.** Let an operation take `judge: i64` or
  `heat: f64` as well as `str`, and have the derive parse them. Handlers now read segments by
  position with `c.segment(n)` and parse them in three different ways. Parse the way Rails' `to_i`
  does, so `16-x` is 16, rather than answering 404.
- [ ] **One call for a write transaction and its broadcasts.** Every write is now
  `provide { red.Cable.Held } { sql.tx_write(...)? }`. Leave out the outer part and the broadcasts
  go out before the commit, or after a rollback.
- [ ] **Response helpers:** `redirect(location)`, `.no_store()`, and bytes with a content type.
- [ ] **Ask Blood for a way to use `http.Api`.** It does what `red.Routes` does, but every failure
  must implement `http.Status`, `sql.Error` doesn't, and an app can't add that. There is also no
  hook for the app's own error page. Search the issues first.
- [ ] **Models generated from a Rails `schema.rb`**, once more models are ported.
- [ ] **The offline scoring sync, made general**, once a second use shows which parts are general.

Each route is written twice, in the service and in the layer that answers it. Blood declares
services and their layers apart, so this isn't on the list.

## Next steps

1. Worker threads and reading connections, with counts in `red.Config`, once blood#3807 is done.
2. More field types, validations and associations, then migrations derived from the structs.
3. A form builder. Forms are the longest part of the blog's views.
4. Grow from what Red Ballroom needs: it shows which parts of this are general and which are only
   the blog.
5. A `create-blog` style generator, when the shape of an app has settled.
6. Background jobs, mail and login.
7. PostgreSQL, and live updates across more than one process.

`examples/blog/public/assets/tailwind.css` is the reference app's compiled stylesheet, so a class
that no Rails view uses isn't in it.

## License

[MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), at your option.

Included from other projects: `turbo.min.js` (Turbo, © 37signals, MIT), `tailwind.css` (generated by
Tailwind CSS, MIT), and the icons that `rails new` creates. `create-blog` comes from
[Ruby2JS](https://github.com/ruby2js/ruby2js).
