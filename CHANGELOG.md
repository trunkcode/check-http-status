# check-http-status changelog

## 2.3.1 - Dec 31, 2026

### Changed

- `parse5` is now the only dependency (plus its own `entities`). It replaces `cheerio`, and Excel reports are written without `exceljs`. Installs are much smaller and large Excel reports are saved faster

### Fixed

- Security: clears the `npm audit` alerts for `cheerio`, `exceljs` and their dependencies in apps too, so the `overrides` suggested for 2.2.1 and 2.3.0 are no longer needed
- Very deeply nested pages no longer overflow the call stack
- Works on Node.js 18 again: new installs crashed because `cheerio` required Node.js 20

## 2.3.0 - Dec 28, 2026

### New

- CI test reports: `-o link-report.xml` saves JUnit XML and `-o gl-code-quality-report.json` saves a GitLab Code Quality report (`junit` and `codequality` formats). Broken links show up as failed tests or Code Quality issues, with the pages they were found on
- Docker image for running the CLI without Node.js: `docker run --rm ghcr.io/trunkcode/check-http-status <url>`, for amd64 and arm64
- Ready-to-copy GitLab CI, Bitbucket Pipelines, Jenkins, Azure Pipelines and CircleCI jobs in `ci/` that fail on broken links and keep the reports as artifacts. A workflow tests each one against a test site

### Fixed

- Security: this repo and the Docker image use `parse5` 8, `css-what` 8 and `unzipper` 0.12 (used by `cheerio` and `exceljs`), and `undici` 7.30.5. npm doesn't pass `overrides` on to apps, so apps can add the same ones to clear the alerts

## 2.2.2 - Dec 9, 2026

### Changed

- Published from GitHub Actions with npm trusted publishing, so each version carries a provenance statement linking it to the commit it was built from
- The package author is listed without an email address

## 2.2.1 - Oct 20, 2026

### Fixed

- HTML report: the selected filter and warning badges now meet WCAG AA colour contrast in light and dark mode
- Website: main landmark, keyboard-scrollable code panels and options table, and readable buttons in dark mode
- Security: this repo forces `uuid` 11.1.1 or newer (used by `exceljs`). npm doesn't pass `overrides` on to apps, so apps can add `"overrides": { "uuid": "^11.1.1" }` to clear the alert

## 2.2.0 - Oct 19, 2026

### New

- Crawled pages record the first `h1`, the number of H1s (`h1Count`) and the `metaDescription`
- Assets record where they came from (`assetType`: `image`, `script`, `stylesheet`, `icon`, `media` or `iframe`)
- Images record their `alt` texts and `title` attributes, per page and in total, and `missingAlt` when an `<img>` has no `alt` attribute
- Excel and CSV reports have Asset Type, H1, # H1, Meta Description, Alt Text, Image Title and Missing Alt columns
- HTML report: filters for images, scripts, stylesheets, missing title, missing or multiple H1, missing meta description and missing alt text

### Fixed

- HTML report: search only looked inside the selected filter (*All issues* by default), so a URL without an issue was never found. Filter counts now follow the search, and a search with no matches in the selected filter offers to show all matches
- HTML report: every value is now HTML-escaped, including status codes and counts, so an edited or crafted JSON report can't inject markup
- HTML report: search no longer matches every link on a page whose URL contains the search text; it looks in the URL, redirect, title, H1, link text and alt text

## 2.1.0 - Oct 2, 2026

### New

- `onPageLimit` option: when `maxPages` is reached, ask whether to keep crawling instead of stopping (for apps built on the library)

### Changed

- `maxPages` (`--max-pages`) now defaults to 5000 instead of 1000

## 2.0.1 - Oct 2, 2026

### Fixed

- README parameters table rendering

## 2.0.0 - Oct 2, 2026

### New

- Crawl a whole website (`crawl`) and report every link's status with the pages it was found on and the link text
- Command line tool: `npx check-http-status <url>` with `crawl` and `check` commands
- Include / exclude rules (substring, wildcard or regex). Excluded URLs are listed and checked, but not crawled
- External links are checked but never crawled
- Sitemap index (`<sitemapindex>`) and gzipped sitemap (`.xml.gz`) support
- Orphan page detection (pages in the sitemap that aren't linked from anywhere)
- Optional asset checks (images, scripts, stylesheets, icons, iframes)
- New report formats: interactive HTML and JSON; reports list every URL found once (URL, Found On, Redirect To, Status, …); Excel report has Summary, All URLs, Issues and External Links sheets
- `maxPages`, `maxDepth`, `concurrency`, `maxRedirects`, `subdomains`, `ignoreQuery`, `onProgress` options
- `--fail` flag to fail CI builds when broken links are found
- Upload reports to Google Drive (`--drive` / `googleDrive`), with Excel/CSV converted to Google Sheets; `drive-login` command; service account support for CI
- Upload reports to OneDrive (`--onedrive` / `oneDrive`), personal or work/school; `onedrive-login` command
- Public "anyone with the link" sharing for uploads (`--public`, `--drive-public`, `--onedrive-public`)
- Retries for 429/502/503/504 and dropped connections, honouring `Retry-After` (`retries`, `retryDelay`)
- `delay` between requests to the same site, and a custom `userAgent`
- For apps built on the library: `signal` (stop a crawl), `onResult` (live results), `recheck()` and `writeReport()`
- Optional robots.txt support (`--respect-robots` / `respectRobots`), including Crawl-delay
- Config file (`check-http-status.config.json` or `--config <file>`) with a JSON Schema; `loadConfig()` / `findConfig()`
- TypeScript type definitions
- Bot-protection challenges (Cloudflare, DataDome, Akamai, PerimeterX, Sucuri) are reported as `Blocked` instead of broken links
- The terminal lists issues even when reports are saved with `-o`
- `checkHttpStatus()` returns `{ summary, results }`

### Fixed

- Requests ran in batches of 10 that waited for the slowest request; now a worker pool keeps every slot busy
- Redirect loops caused infinite recursion
- Relative `Location` headers (e.g. `/new-page`) were reported as errors
- Sitemap index files crashed the sitemap reader
- Progress output crashed when stdout was not a terminal (CI, pipes)
- De-duplicating large sitemaps was O(n²)
- HTTP Basic auth credentials are no longer sent to external sites
- Export location no longer requires a trailing slash

### Breaking

- Requires Node.js 18.17+
- Throws errors instead of calling `process.exit()`
- Excel/CSV columns changed (one row per URL with its full redirect chain)
- Replaced `axios`, `columnify` and `xml2js` with built-in `fetch` and `cheerio`

## 1.3.0 - Oct 15, 2021

### Enhancement

- Allow Sitemap(s) and particular URL(s) together
- Limit Promise to max. 10 concurrent requests
- Show progress of the HTTP Status list

## 1.2.0 - May 21, 2021

### Enhancement

- Allow to add multiple sitemap URLs to fetch the list of pages.

## 1.1.0 - May 18, 2021

### Enhancement

- Skipping the URLs from the list that are returning HTTP code `200` to reduce the length of the list.

## 1.0.0 - Apr 22, 2021

- Initial Release
