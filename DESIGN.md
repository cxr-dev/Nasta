---
name: "Nästa"
description: "Stockholm SL commuter departures; explicit light and dark palettes"
colors:
  bg: "#F7F7F5"
  surface: "#FFFFFF"
  surface-emphasis: "#F0F0ED"
  surface-elevated: "#FFFFFF"
  surface-hover: "#F3F3F0"
  surface-pressed: "#EDEDE9"
  accent: "#171717"
  accent-subtle: "rgba(23,23,23,0.08)"
  text: "#171717"
  text-secondary: "#4F4F4B"
  text-muted: "#6B6B66"
  text-ghost: "#8A8A84"
  text-decorative: "#8A8A84"
  text-on-accent: "#FFFFFF"
  text-bg: "#171717"
  text-secondary-bg: "#4F4F4B"
  text-muted-bg: "#6B6B66"
  border: "#D8D8D3"
  border-strong: "#B9B9B2"
  border-subtle: "#D8D8D3"
  shadow-tint: "rgba(23,23,23,0.10)"
  status-on-time: "#171717"
  status-on-time-bg: "transparent"
  status-delayed: "#956B12"
  status-delayed-bg: "#FFF7E2"
  status-cancelled: "#A94848"
  status-cancelled-bg: "#FFF0EF"
  status-info: "#356A86"
  status-info-bg: "#EEF7FA"
  journey-primary: "#2563EB"
  journey-on-primary: "#FFFFFF"
  journey-map-bg: "#EEF2F3"
  journey-map-water: "#DCECF4"
  journey-map-road: "#C7D0D1"
  journey-map-quiet: "#AAB6B8"
  journey-secondary: "#16815A"
  dark-bg: "#111211"
  dark-surface: "#1B1C1A"
  dark-surface-emphasis: "#252622"
  dark-surface-elevated: "#2A2B27"
  dark-surface-hover: "#242521"
  dark-surface-pressed: "#2B2C28"
  dark-accent: "#F5F5F0"
  dark-accent-subtle: "rgba(245,245,240,0.12)"
  dark-text: "#F5F5F0"
  dark-text-secondary: "#C2C3BB"
  dark-text-muted: "#A7A89F"
  dark-text-ghost: "#82837C"
  dark-text-decorative: "#82837C"
  dark-text-on-accent: "#111211"
  dark-text-bg: "#F5F5F0"
  dark-text-secondary-bg: "#C2C3BB"
  dark-text-muted-bg: "#A7A89F"
  dark-border: "#3A3B36"
  dark-border-strong: "#565850"
  dark-border-subtle: "#3A3B36"
  dark-shadow-tint: "rgba(0,0,0,0.35)"
  dark-status-on-time: "#F5F5F0"
  dark-status-on-time-bg: "transparent"
  dark-status-delayed: "#D5AD55"
  dark-status-delayed-bg: "#302817"
  dark-status-cancelled: "#D47A76"
  dark-status-cancelled-bg: "#321F1E"
  dark-status-info: "#8DB8CC"
  dark-status-info-bg: "#1E2B30"
  dark-journey-primary: "#78A9FF"
  dark-journey-on-primary: "#111211"
  dark-journey-map-bg: "#202522"
  dark-journey-map-water: "#253C45"
  dark-journey-map-road: "#454B45"
  dark-journey-map-quiet: "#69716A"
  dark-journey-secondary: "#7AC9A4"
  page-work: "#2563EB"
  page-home: "#059669"
typography:
  title:
    fontFamily: "'Neue Machina', sans-serif"
    fontSize: "30px"
    fontWeight: 900
    lineHeight: 1.15
    letterSpacing: "-1px"
  countdown:
    fontFamily: "'Neue Machina', sans-serif"
    fontSize: "34px"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "clamp(-1.8px, -0.04em, -1.2px)"
  station-countdown:
    fontFamily: "'Neue Machina', sans-serif"
    fontSize: "clamp(32px, 4vw, 40px)"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "clamp(-1.8px, -0.04em, -1.2px)"
  headline:
    fontFamily: "'Neue Machina', sans-serif"
    fontSize: "22px"
    fontWeight: 700
    letterSpacing: "-0.02em"
  label:
    fontFamily: "'Satoshi', 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "12px"
    fontWeight: 600
  search-input:
    fontFamily: "'Satoshi', 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "16px"
rounded:
  sm: "8px"
  md: "12px"
  lg: "14px"
  full: "999px"
spacing:
  page-gutter: "16px"
  page-gutter-tablet: "24px"
  transit-card-padding-inline: "14px"
  sheet-padding-inline: "16px"
components:
  departure-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
  departure-card-dark:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-text}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.text-on-accent}"
    rounded: "{rounded.sm}"
    padding: "14px 24px"
  button-primary-dark:
    backgroundColor: "{colors.dark-accent}"
    textColor: "{colors.dark-text-on-accent}"
    rounded: "{rounded.sm}"
    padding: "14px 24px"
  button-confirm:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.text-on-accent}"
    rounded: "{rounded.md}"
    padding: "14px"
  notice-bar:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-secondary}"
    rounded: "10px"
    padding: "9px 12px"
  header-action:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    size: "44px"
  surface-control:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    size: "44px"
  search-input:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "12px 14px"
  disruption-pill:
    backgroundColor: "{colors.status-delayed}"
    textColor: "{colors.text-on-accent}"
    rounded: "{rounded.md}"
    padding: "2px 7px"
  station-card:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    padding: "12px 14px"
  skeleton:
    rounded: "{rounded.sm}"
---

# Design System: Nästa

<!-- impeccable:design-map -->

## Overview

**Creative North Star: "The Departure Board"**

Nästa takes its cue from a departure board: clear service identity, a dominant countdown, and calm status information. The interface is mobile-first and deliberately restrained. Light, Dark, and System are supported; System follows the operating system. Flat transit cards use borders and tonal separation, while dialogs and feedback surfaces have their own documented depth treatment.

## Colors

Use CSS variables from src/themes.ts. Unsuffixed frontmatter colors describe Light; dark-prefixed colors describe Dark. Apply the same semantic role in both themes. Dark prefixes are documentation names; runtime CSS keeps the same semantic variable names. Source: src/themes.ts. page-work/page-home are static indicators from App.svelte. Sidecar ramps are illustrative.

## Typography

The primary departure countdown is the largest number within its card. Keep secondary clock times and service labels smaller; preserve the documented route and station variants. Current page title: 30px/900; route countdown: 34px/900, growing on tablets; station countdown: clamp(32px, 4vw, 40px). Neue Machina display, Satoshi body. PageHeader.svelte is a legacy variant, not the active header.

## Layout

Phone: 480px maximum shell, 16px gutter, stacked sections. At 768px: 820px shell, 24px gutter, two-column section grid. Tablet landscape page titles are 24px. Shared Sheet: full-height phone surface, centered tablet dialog.

## Elevation & Depth

Standard departure cards rest on a surface with a thin border and no drop shadow. Floating dialogs and feedback surfaces use their documented exceptions. Stack: sticky 100, overlay 300, dialog 400, toast 500. See full reference and sidecar for actual shadows and reduced-motion behavior.

## Shapes

Shared scale: 8/12/14px and full. Notice bars use 10px; desktop shared Sheet uses 28px. These exceptions do not change standard card radii.

## Components

Use the current SegmentDepartures header, DepartureRow route grid, StationDepartureCard station variant, and shared Sheet/SurfaceControl. Status uses semantic aliases and words/icons. Inputs and buttons have component-specific sizes, radii, focus, disabled, and press states. Reduced motion removes spatial effects where supported while retaining short fades. Existing exceptions are observations, not new permissions.

## Do's and Don'ts

- Do use semantic CSS variables for backgrounds, text, status, borders, and interactive states in both themes.
- Do use --text-on-accent for text on accent-filled controls, including Dark mode.
- Do keep status meaning visible in words or icons as well as color.
- Do preserve visible keyboard focus and the actual component-specific touch targets.
- Do verify phone and tablet layouts in both themes after changing shared tokens or components.
- Do keep reduced-motion feedback short and remove spatial movement where the component provides a reduced-motion path.
- Don't use gradient text, decorative side-stripe borders, or decorative glass.
- Don't copy literal Light palette colors into theme-aware component CSS.
- Don't use --text-primary; the existing primary foreground token is --text.
- Don't add --radius-xl; use the established scale or an explicitly documented component-specific radius.
- Don't turn existing visual exceptions into permission for new decorative styles.
- Don't gate useful content behind an entrance animation or class-triggered visibility transition.
- Don't present loading, stale, error, and empty data as equivalent states.

Full: .impeccable/design-full.md (read the relevant section for component states, source evidence, and existing exceptions).
