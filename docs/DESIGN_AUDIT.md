# Design audit

The web app was built against two checks:

- **Taste Skill** (`Leonxlnx/taste-skill`, skill `design-taste-frontend`, script `consistency.mjs`), run on every screen at 1440px and 390px: the landing page, live demo, runs, a run's evidence pack, query and docs.
- **Lighthouse**, run on the main screens with the mobile and desktop presets.

Screenshots of the final screens are in [`docs/screenshots/`](screenshots/).

## Lighthouse

The app was served with `vite preview` (no gzip) in front of `blackbox serve`. Lighthouse used its default throttling: slow 4G and a 4× CPU slowdown on mobile. Scores are performance, accessibility, best practices and SEO.

| Screen | Mobile | Desktop |
|---|---|---|
| Home `/` | 94 · 100 · 100 · 100 (CLS 0.066) | 100 · 100 · 100 · 100 |
| Live demo `/demo` | 97 · 100 · 100 · 100 (CLS 0.001) | 100 · 100 · 100 · 100 (CLS 0.007) |
| Runs `/runs` | 96 · 100 · 100 · 100 | 100 · 100 · 100 · 100 |
| Query `/query` | 95 · 100 · 100 · 100 | 100 · 100 · 100 · 100 |

The targets were accessibility 95+ and performance 90+. The JS bundle is about 104 KB gzipped.

Fixes that came from Lighthouse:

- **Layout shift on /demo and /runs (CLS 0.49 → under 0.01).** The footer jumped once data arrived. Loading states now hold the page's height, and the demo's graph area keeps a fixed minimum height on desktop.

## Taste Skill

### Fixed

| Check | Finding | Fix |
|---|---|---|
| button-contrast | Dark ink on the orange button was 4:1 | A deeper action orange (`#b93d0b`) with white text, and a lighter orange with dark text in dark mode. |
| button styles | Three different button looks | Two: primary (filled) and ghost (outlined). |
| focus-visible | One control removed its focus ring | Focus rings are visible on every control. |
| cut-text, overlap-text (390px) | The hero's run graph cut its labels on phones | On phones the hero shows the run as an 8-step list with a link to the full graph. |
| heading-scale | Section headings varied in size, and stat figures competed with them | One h2 size across the site. Stat figures are set smaller than h2. |
| cut-text (390px) | Run tables cut text in narrow columns | Low-value columns hide below the tablet width, and tables no longer force a minimum width. |
| cut-text | Long hashes and code ran out of their boxes | Hashes and code wrap anywhere. |
| overlap-text, cut-text (Query) | Results overlapped the side panel at 1440px | Saved questions sit in a grid above full-width results. The grammar moved into a collapsible section. |
| tap-size | Table links and small controls under 44px | 44px hit areas on table links and controls. |
| copy-headline | The h1 was long and abstract | "A flight recorder for AI agents". |
| graph | Lines between steps crossed over step boxes | Lines are routed through the gaps between lanes. |

### Not applicable to an audit tool

Taste Skill is written for marketing landing pages. Several of its checks test landing-page structure: a full-screen hero, one heading per section, a picture in every section and a call to action closing every page. Blackbox's app screens are data tools, and following those rules would make them worse. These checks were reviewed screen by screen and left as they are:

| Check | Why it doesn't apply |
|---|---|
| section-height, one-section, hero-screen, one-heading | App screens are panels of data, not full-height sections with one heading each. |
| cta, copy-headline, copy-length, copy-buttons, copy-headings, moment-none | Headings name things, such as "Safety checks" or a run's title. Buttons say what they do, such as "Run the agent" or "Check the seal". |
| no-visual, text-only, card-visual | The visuals are the data: the run graph, timeline, day chart, tables and status icons. There are no photographs. |
| section-gaps, off-grid | The checker reads two panels placed side by side as overlapping sections. They share one grid. |
| container-edges | The page reserves a stable scrollbar gutter, which the checker measures as a 15px offset from the margin. |
| row-lines, flush | Tables scroll sideways on narrow screens by design, and KPI grids sit inside padded panels. |
| fold-cut | Long ledgers and evidence lists scroll. Cutting them to fit the screen would hide records. |

After the fixes, the Query and Runs screens were audited again: overlap-text, cut-text, tap-size, contrast and every focus check pass at both widths.

## Rules the screens follow

- **Palette.** Warm paper (`#f3f0e8`) with one signal colour, flight-recorder orange. A dark "night shift" theme follows the system setting until the user picks one.
- **Type.** Source Serif 4 for headings, Public Sans for text and JetBrains Mono (ligatures off) for hashes, ids and code.
- **Colour only for status.** Pass, flag and block always carry an icon and a word too.
- **Plain language.** Steps are described the way a person would say them ("Checked the supplier's bank details"), with the technical name one click away.
- 44px tap targets on phones.
- Times are shown in Dubai time, with the time zone named.
- Reduced motion turns off the active-step pulse and smooth scrolling.
- Keyboard navigable, with a skip link and visible focus.
- The evidence pack has its own print layout, without the site chrome.
