# Hospital portal regression tests

Run from the workspace root:

```sh
pnpm --filter @workspace/egy-doctors run test:tenant
pnpm --filter @workspace/api-server run test:tenant
```

Both commands are isolated and require no database credentials or running
services. Neither suite reads or writes development or production data.

The frontend suite mounts the real application, portal router, hospital context,
HTTP client, home/search listings, provider cards, and both detail pages in
jsdom. Only HTTP responses and browser-only facilities are fixtures; the
notification component is replaced with a cache observer. Two hospital fixtures
each have their own affiliated doctor.

Coverage includes client-side hospital switches, identical query keys with
infinitely fresh data, marketplace caches, home-page and search links,
provider/booking details, fresh application mounts at listing and detail URLs
(the application lifecycle on reload), direct foreign-provider URLs, conflicting
query selectors, missing portals, and a delayed response from the previous
hospital. These are DOM integration tests, not a browser-engine reload or
production custom-domain test.

The server suite exercises the real doctor router and tenant resolver through
HTTP requests. An in-memory query adapter applies actual compiled Drizzle
equality predicates to fixtures; it does not select responses from request
slugs. It verifies affiliation filtering, own-provider details, foreign-provider
404s, legacy portal aliases, marketplace access, and verified-host precedence.

Fixtures, query caches, globals, and mounted components are reset after each
test. The API database module is mocked before the router is imported, so the
focused server command cannot open a database connection. Avoid substituting
the unrestricted server `test` command when database isolation is required:
unrelated existing wallet integration tests use a real database.