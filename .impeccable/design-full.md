# Design System: Nästa

## Overview

**Creative North Star: "The Departure Board"**

Nästa takes its cue from a departure board: clear service identity, a dominant countdown, and calm status information. The interface is mobile-first and deliberately restrained. Light, Dark, and System are supported; System follows the operating system. Flat transit cards use borders and tonal separation, while dialogs and feedback surfaces have their own documented depth treatment.

**Key Characteristics:**
- Departure times lead the hierarchy; secondary information stays subordinate.
- Light and dark use hand-authored semantic palettes, not inverted or generated colors.
- Phone layouts stack content; tablet layouts widen the shell and can use two columns.
- State changes preserve readable content and respect reduced-motion preferences.

This is the detailed reference linked from root DESIGN.md, not a frozen historical backup. Root frontmatter owns the token snapshot; this file explains its application. Source styles and runtime theme values supply implementation evidence. PRODUCT.md and .impeccable.md retain the explicit product and visual constraints. Known differences below describe current implementation without approving new exceptions.

## Colors

### Primary

Ink in Light and near-white in Dark provide the accent and primary text. Primary buttons use accent with text-on-accent. Never assume an accent-filled control has white text in both themes.

### Secondary

Journey blue and green distinguish journey information; map background, water, road, and quiet-detail colors have their own theme pairs. page-work and page-home are separate static route indicators declared in App.svelte, not aliases for the theme-aware journey colors.

### Tertiary

Delayed, cancelled, and informational states use status-* foreground/background pairs. On-time departures remain neutral. The --color-warning aliases map to status-delayed; --color-critical and --color-error map to status-cancelled; --color-info maps to status-info; --color-success maps to the neutral on-time pair. The -bg and -subtle aliases use the corresponding status background.

### Neutral

Use bg for the page; surface, surface-emphasis, surface-elevated, surface-hover, and surface-pressed for their named contexts. Text, secondary, muted, ghost, and decorative values are distinct roles. Border, border-strong, and border-subtle separate surfaces and emphasis. Shadow-tint is theme-specific.

**The Semantic Palette Rule.** Use CSS variables from src/themes.ts. Unsuffixed frontmatter colors describe Light; dark-prefixed colors describe Dark. Apply the same semantic role in both themes.

All runtime palette keys in src/themes.ts have matching Light and dark-prefixed entries in root DESIGN.md. Dark prefixes are documentation keys, not new runtime CSS variable names: colors.dark-text describes --text when Dark is active. Component frontmatter is a compact snapshot; the CSS-variable-based sidecar previews and source components show dynamic states. Tonal ramps in the sidecar are illustrative, not additional production tokens.

## Typography

**Display Font:** Neue Machina, sans-serif. **Body Font:** Satoshi, DM Sans, -apple-system, BlinkMacSystemFont, sans-serif. These are the implemented font stacks; rendered fallback depends on font loading.

| Role | Implemented use |
|---|---|
| Title | Current SegmentDepartures page title: 30px, 900 weight, 1.15 line-height, -1px tracking. At 768px and wider: clamp(30px, 4vw, 38px); landscape overrides it to 24px. |
| Route countdown | DepartureRow: 34px, 900 weight, line-height 1, tabular numerals. At 768px and wider: clamp(34px, 5vw, 44px). |
| Station countdown | StationDepartureCard: clamp(32px, 4vw, 40px), 900 weight, line-height 1; unit text is 14px Satoshi, 700 weight. |
| Route identity | DepartureRow: 19px, 900 weight, 1.2 line-height; tablet uses clamp(19px, 2.5vw, 24px). |
| Destination and metadata | Route variant uses 13px/600 stop text and 12px/500 destination text; station variant leads with a 16px/700 destination. Clock times use 11px tabular numerals. |
| Empty state | 22px/700 heading and 15px supporting copy, with the copy constrained to 240px. |
| Controls | Search input uses 16px; confirm uses 16px/600; empty-state primary action uses 15px/600; station notice label uses 12px/600. |

Countdown tracking uses clamp(-1.8px, -0.04em, -1.2px). Do not reinstate the former fixed -1.5px specification. PageHeader.svelte still exists but its centered title and circular navigation arrows are not the active saved-departures header; do not use that legacy component as the default current pattern.

**The Dominant Countdown Rule.** The primary departure countdown is the largest number within its card. Keep secondary clock times and service labels smaller; preserve the documented route and station variants.

## Layout

App.svelte centers the app shell. Below 768px it caps width at 480px with a 16px page gutter. At 768px and wider it caps at 820px and uses a 24px gutter. SegmentDepartures stacks sections on phones; the tablet card-list is a two-column grid with a 24px gap, and a lone section spans both columns. Saved page controls live beside a left-aligned title. The phone-only SL ticket control hides when viewport width reaches 768px, including wide phone landscape viewports.

Transit cards use 14px horizontal padding. Route-card rows use 10px vertical padding on phones and 12px on tablets. Station rows use 12px vertical padding. Header actions and SurfaceControl use 44px boxes. Local spacing is component-specific; the former generic 4/6/10/14/20 scale was not a global CSS spacing-token contract.

Safe-area insets are applied to relevant page and sheet edges. Shared Sheet is full-height and centered within a 480px maximum on phones. On tablets it is a centered dialog, width min(760px, 100vw - 48px), height min(780px, 100dvh - 48px), with a 24px overlay gutter.

## Elevation & Depth

**The Flat Transit Card Rule.** Standard departure cards rest on a surface with a thin border and no drop shadow. Floating dialogs and feedback surfaces use their documented exceptions.

| Surface | Current depth treatment |
|---|---|
| Departure card | 1px border, surface background, no box shadow. Expanded cards use accent-subtle for the border; disrupted cards retain a border. |
| Shared desktop Sheet | Outer 0 24px 80px rgba(0,0,0,0.18) shadow plus inset 0 1px 0 rgba(255,255,255,0.32), a thin border, and 28px corners. |
| Snackbar | 0 8px 28px rgba(0,0,0,0.16). |
| Update banner | 0 8px 24px rgba(0,0,0,0.14). |

The global stack is --z-sticky: 100, --z-overlay: 300, --z-dialog: 400, --z-toast: 500. These are structural CSS tokens, not a supported top-level frontmatter group. Other source components have local shadows; the old claim that shadows exist in exactly two places was incorrect.

## Shapes

The shared radius scale is sm/md/lg/full, as recorded in root frontmatter. Standard departure cards use md. The empty-state primary button uses sm; the direction confirmation button uses md. Notice bars use a local 10px radius, header icon actions are circular, and SurfaceControl uses sm. Desktop shared Sheet has a component-specific 28px radius. Do not treat that dialog radius as a new card radius or add an undefined radius-xl token.

## Components

### Buttons and navigation

The active saved-departures header is SegmentDepartures page-chrome, with a left-aligned title and transparent circular 44px actions. Hover uses accent-subtle; active feedback uses scale(0.965) and opacity 0.9. SurfaceControl is a 44px square control with sm corners, a 20px inline SVG, accent-subtle hover, and scale(0.96) on press. Its overlay variant is a local dark filled control.

Primary actions are component-specific. The empty-state action uses 14px 24px padding and sm corners. DirectionSelector confirmation uses 14px padding and md corners; disabled opacity is 0.5 and enabled press scales to 0.98. Neither is a general hover-lift button. Page dots are 6px circles, 6px apart; the active dot uses text and scales to 1.3. The old floating action bar is not a documented current primitive.

### Departure cards and status

DepartureRow uses a three-column grid: transport badge, service metadata, right-aligned time. There is no decorative left rail. Station grouping uses StationDepartureCard: destination first, service identity and clock time below, countdown in a right-hand rail; the compact preview is a separate small row.

Affected/cancelled countdowns and badges use semantic warning/critical aliases; status is also expressed through labels, dots, and the disclosure strip. The strip has a top border mixed from 20% status color and the normal border, and an 8% status-color surface tint. Its pill uses md corners and 9px/700 uppercase text with 2px 7px padding. Pill foreground is text-on-accent in the current component. Disrupted cards keep the outer border; do not reintroduce the retired transparent-border instruction.

### Notices and fields

StationNoticeBar is a bordered surface with 10px corners, 9px 12px collapsed-row padding, and a 40px minimum row height. Its count uses accent/text-on-accent, a pill radius, and 11px/700 text. Expansion adds an inline detail panel and rotates the chevron.

SegmentSearch uses a 16px input on bg, a 1.5px border, md corners, and 12px 14px padding plus the safe-area bottom adjustment. Focus changes its border to accent. Direction choices are stacked radio rows, not pills: 16px padding, 1.5px borders, md corners; selection uses accent border and accent-subtle background. The hidden native radio has a visible focus indicator on the adjacent circle.

### Sheets, loading, and feedback

Shared Sheet supplies responsive dialog layout, focus handling, header, and close control. Settings uses that shell and offers System, Light, and Dark theme choices. Snackbar and UpdateBanner are floating feedback surfaces; they are not transit-card templates.

Skeleton uses a surface/border/surface shimmer with a 1.7s ease-in-out CSS animation. Under reduced motion it is static with opacity 0.4. Departure loading/error/retry, empty schedules, sleeping services, and stale cached data are separate component states; retain their existing labels and recovery controls rather than substituting a decorative skeleton indefinitely.

### Motion and accessibility

Global button feedback uses 120ms opacity/background/border-color transitions and active opacity 0.9. Components can override this (for example SurfaceControl and DirectionSelector). Sheet/page-swipe motion uses the interruptible frame-driven motionSpring/pageSwipe helpers; other disclosures still use GSAP. There is no single exclusive animation engine.

Global focus-visible is a 2px accent outline with 2px offset. Reduced-motion CSS uses 0.01ms animation durations and 160ms color/opacity-family transitions, excluding transform from that global transition list. Components add their own reduced-motion behavior; Sheet jumps spatial movement and retains short overlay fading. Do not promise every state change is literally instantaneous. Verify contrast for each actual foreground/background pairing; token tests cover named pairs, not every component or full WCAG compliance.

### Existing exceptions and verification limits

The explicit bans on gradient text, decorative glass, and decorative side stripes remain. The current implementation has local styles outside the flat-card rule: notably the desktop Sheet border-plus-shadow treatment. Onboarding also has a fixed light gray gradient backdrop even in Dark, and index.html has a separate launch palette/font treatment. These are existing implementation details to review separately, not precedent for new decoration. This documentation update does not redesign those surfaces or claim all components are compliant.

Verification snapshot (2026-11-20): all 36 runtime palette keys per theme matched root frontmatter and rendered CSS variables at phone (390px) and tablet landscape (1024px) widths. Actual Settings controls switched Light/Dark; System followed both emulated OS preferences. Shell, header, route countdown, card shape, and shared Sheet measurements matched the descriptions above. Ten isolated component previews were checked in both themes at both widths, including keyboard focus, disabled confirmation, and reduced-motion skeleton behavior. Mounted DepartureRow components verified normal/affected/critical colors and pill foreground/background pairs in both themes; mounted direction choices verified selection and confirmation enablement. Screenshots were inspected after finite transitions settled. These Chromium checks are a documentation comparison, not a claim of full cross-browser, physical-device, or accessibility coverage. Recheck the relevant sources and rendered states after future style changes.

## Do's and Don'ts

### Do:
- Do use semantic CSS variables for backgrounds, text, status, borders, and interactive states in both themes.
- Do use --text-on-accent for text on accent-filled controls, including Dark mode.
- Do keep status meaning visible in words or icons as well as color.
- Do preserve visible keyboard focus and the actual component-specific touch targets.
- Do verify phone and tablet layouts in both themes after changing shared tokens or components.
- Do keep reduced-motion feedback short and remove spatial movement where the component provides a reduced-motion path.

### Don't:
- Don't use gradient text, decorative side-stripe borders, or decorative glass.
- Don't copy literal Light palette colors into theme-aware component CSS.
- Don't use --text-primary; the existing primary foreground token is --text.
- Don't add --radius-xl; use the established scale or an explicitly documented component-specific radius.
- Don't turn existing visual exceptions into permission for new decorative styles.
- Don't gate useful content behind an entrance animation or class-triggered visibility transition.
- Don't present loading, stale, error, and empty data as equivalent states.
