# Benchmark

Compares the Blood blog with the Rails one it copies. It runs on macOS and Linux, and
needs Node, Python 3, `sqlite3`, [`wrk`](https://github.com/wg/wrk), Rails (made with 8.1.4.1) and
Blood 0.0.22. If `blood` isn't on your `PATH`, set `BLOOD` to its full path.

```sh
bench/setup          # builds both apps in bench/work, with the same rows
node bench/pages.mjs # requests per second, latency and memory
bench/edits          # time from an edit to the page, and to the test results
```

`pages.mjs` runs each setup twice: Blood with one process, then Rails with 1 and with 12 processes of
three threads. Each page gets `wrk` with 32 connections for 2 seconds, after a warm-up. Comments are
1,500 form posts, 16 at a time.

Rails uses its generated production settings and YJIT, with the database paths filled in and logging
reduced to warnings. The load comes from the same machine, so it competes with the 12 Rails processes
for cores. Large tables, slow queries, PostgreSQL and open live-update connections aren't
covered.

Memory is measured differently on each system. Linux divides shared memory among the processes that
share it; macOS's `footprint` may count it more than once. On Linux, also try Rails with
`RAILS_MAX_THREADS=1`, which was about a third faster for us.

`bench/edits` changes the copies in `bench/work`, never your own files. The two test suites it times
are different: the Blood one also covers the framework.
