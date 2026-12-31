# UI redesign plan — S.B. Shah Daily Expense Ledger

## Direction
Refine the existing static ledger into a premium, calm finance workspace while retaining the S.B. Shah navy, gold, and white identity. Keep the current routes, controls, copy intent, data flow, exports, and print sheet. Improve hierarchy, spacing, affordances, responsive behavior, and visual consistency across sign-in, daily ledger, monthly summary, receipt/expense forms, and preview dialog.

## Implementation
1. Audit the current markup and styles against the existing token system and responsive breakpoints.
2. Tune shared design tokens for a more polished surface, typography scale, radii, shadows, and spacing while preserving brand colors.
3. Refine the auth experience, app header/navigation, date/day selection, cash position, ledger tables, filters, forms, monthly summary, toast, and dialog styles in place.
4. Add responsive and accessibility refinements for narrow screens, keyboard focus, reduced motion, and readable financial data.
5. Review the resulting diff and verify the app behavior and layout at desktop and mobile sizes without changing application logic.

## Expected files
- `tokens.css` — shared UI tokens only.
- `styles.css` — application visual system and responsive refinements.
- `index.html` — accessible daily-ledger disclosure controls and filter grouping.
- `app.js` — disclosure state, visible record count, and responsive row labels only.

## Out of scope
- `js/*`, Supabase/schema/security files, export calculations, and print document content.
- Deleting or replacing routes, components, or production files.
- New dependencies or fabricated metrics/content.

## Review notes
- Preserve all existing IDs and event hooks.
- Maintain navy/gold brand direction and export-sheet styling.
- Do not add or run tests unless requested.

## Completed
- Refined shared paper, neutral, control-border, radius, and shadow tokens in `tokens.css`.
- Added a unified app-surface layer in `styles.css` for authentication, navigation, day selection, cash position, receipt entry/list, daily and monthly ledgers, expense entry, empty states, and export preview.
- Improved focus visibility, file-picker controls, hover/pressed affordances, and reduced-motion handling without changing app logic or markup hooks.
- Browser-reviewed the daily and monthly workspaces at 320, 375, 414, and 768 px. Document/body widths matched each viewport; monthly view also checked at 320 px. No browser page errors were reported.
- Only `tokens.css` and `styles.css` were changed for the UI implementation. No production files were removed.

## Daily ledger usability pass
- Wrapped cash receipts and the expense editor in native disclosure controls. Receipt and expense edit actions open their section automatically; resetting after save/cancel closes it.
- Kept quick search visible and moved payer selection into a compact filter disclosure. Added a derived visible-entry count.
- Added semantic labels to daily expense cells and styled them as complete, readable record cards on small screens; desktop/tablet retains the spreadsheet layout.
- Reviewed a representative local-only row at 390 px and 320 px and confirmed the row changes to a grid card without page overflow. At 768 px the table retains its desktop structure. Disclosure toggles opened correctly and the browser reported no page errors.
- Added `index.html` and `app.js` to this pass; no database, calculation, export, or print logic changed.

## Open-surface design pass
- Added `design.md` as the shared app system: modern-minimal ledger workbench, S.B. Shah navy/gold, report-style figures, thin-rule dividers, and small-screen record rows. Included token exports for Tailwind v4, DTCG, and shadcn/ui.
- Tuned `tokens.css` toward cool-tinted paper and ink with compact corners.
- Consolidated the workspace styling around open surfaces: removed the repeated rounded-card look, made cash figures a ruled report strip, made the ledger the primary document surface, and kept only semantically useful containment (sign-in, disclosures, table viewport, print sheet).
- Preserved daily and monthly layouts, responsive record cards, existing IDs, auth, forms, exports, and document styling.
- Browser-reviewed with local-only sample row content at 320, 375, 414, 768, and 1280 px. Page and body widths matched each viewport; mobile uses grid record rows while tablet/desktop retain the table. No browser page errors were reported.

## UI polish follow-up — pending review

### Direction
Polish the complete app as a coherent operational finance workspace using the existing `design.md` and Hallmark app rules. The current implementation already has a strong open-ledger language, useful semantic disclosures, responsive record rows, and navy/gold identity. Focus this pass on visual consistency and the small details that make frequent daily work calmer: spacing, hierarchy, contrast, focus, touch targets, and responsive navigation/forms. Preserve all current content, IDs, data flows, exports, and print output.

### Feedback and evaluation
- Read-only peer review confirms the open-ledger direction, ruled cash report, navy/gold restraint, native disclosures, and labeled mobile expense rows are working well.
- Reviewer found three concrete polish targets: several final overrides shrink `.day-tab`, `.table-action`, and `.disclosure-action` below the system's 44px touch target; daily mobile rows deserve a 320px long-content check; and overlapping responsive/component overrides make the cascade harder to reason about.
- Keep the monthly table in its labeled internal scroll region and ensure its keyboard focus and scroll affordance remain clear.
- Compare reviewer findings against the existing design system and only carry forward changes that improve the real ledger workflow, accessibility, or responsive behavior.
- Evaluate sign-in, daily ledger, monthly summary, disclosures/forms, and preview dialog as one product rather than introducing unrelated page themes.

### Implementation plan
1. Reconcile the peer review with Hallmark's multi-page redesign guidance and record concrete visual issues to address.
2. Refine shared spacing, surface, border, type, and interaction tokens only where current UI needs a system-level correction.
3. Tune existing styles in place for a clearer header and navigation, stronger date and period context, more legible report figures and ledger rows, balanced form density, and consistent dialog/tooling affordances.
4. Check keyboard focus, 44px touch targets, 320/375/414/768px layouts, table scrolling, reduced motion, and preservation of the print/export surface.
5. Review the final diff and summarize the feedback adopted, visual changes, and any remaining limits.

### Expected files
- `tokens.css` — only shared design tokens that need adjustment.
- `styles.css` — app visual polish and responsive/accessibility refinements.
- `.agents/tasks/PLAN.md` — this plan and final implementation notes.

### Explicit boundaries
- No markup or JavaScript changes are planned; existing event hooks and workflows stay intact.
- No files will be deleted, no dependencies added, and no backend/export/print logic changed.
- Preserve all unrelated pre-existing working-tree changes.
- The requested Impeccable skill is not installed in the available skill paths or present in the workspace. Apply the available Hallmark skill and project design system; do not claim an Impeccable review.
- Do not add or run tests unless requested.

### Status
- Added the shared `--target-min: 44px` token and applied it to day tabs and ledger actions. Removed later duplicate minimum-height overrides and the mobile-only disclosure-height override so those controls keep one shared target size.
- Kept the daily mobile record layout's two-column `minmax(0, 1fr)` grid, full-width long fields/actions, and `overflow-wrap: anywhere` behavior. The 320px layout was reviewed in source; long dynamic content could not be browser-rendered in this workspace.
- Strengthened internal table scroll affordance with a visible themed scrollbar, contained inline overscroll, and retained the existing keyboard focus ring.
- Created the requested feature branch attempt, but Git could not write under `.git/refs/heads` because repository metadata is read-only; continued in the existing worktree without changing branches.
- The installed `agent-browser` CLI could not start because its session lock under `C:\Users\AbdulBasit\.agent-browser` is outside the writable workspace. The local server responds, but a browser-based viewport review is blocked by that filesystem permission.
- Static CSS review confirms the shared 44px token and responsive wrapping/scroll rules. `git diff --check` reported no whitespace errors (only Git's existing LF-to-CRLF normalization notice for `styles.css`). No application tests were added or run.

## Cash received disclosure and dashboard color pass

### Feedback
- The second read-only review found the screenshot issue was a real missing affordance: the native marker is hidden, while the custom indicator had no border width or generated content and therefore painted nothing. The summary also lacked a cursor/action cue.
- The later open-surface rules make the dashboard mostly white. The reviewer recommended restrained token-backed color on the cash-received disclosure and closing balance, with long receipt totals allowed to wrap on mobile.

### Changes
- `index.html`: add explicit Show details / Hide details wording inside the native summary; retain the native `<details>` interaction and all existing IDs.
- `styles.css`: make the whole receipt summary a 56px+ navy-accented click target with a visible outlined action and plus/minus indicator, open/closed states, hover and focus treatment, and mobile wrapping.
- `styles.css`: tint the available-cash and closing-balance cells with the existing pale navy and pale gold brand tokens.
- `styles.css`: give internal table regions visible themed scrollbars and keep keyboard focus styling.
- `tokens.css`: use the shared 44px minimum target token for day tabs and ledger actions.

### Review limits
- The `agent-browser` session still cannot start because its lock path is outside the writable workspace. Review is based on source and CSS cascade inspection; no claim of rendered viewport verification.
- Impeccable is absent from the installed skill directories and plugin catalog search. Hallmark and the project design system remain the available design guidance.
- Post-change peer review confirms the summary is a visible full-row disclosure, and source layout arithmetic shows the title/total should wrap within the 320px viewport without horizontal overflow. The receipt summary's smaller label/icon are visual cues inside the full-size native summary target.

## Full premium UI pass

### Direction
Polish all existing product surfaces as one premium ledger workbench: sign-in, header/navigation, day selector, cash report, receipt disclosure, ledger and filters, entry form, monthly summary, and preview dialog. Keep the established product truth, single sans-serif system, open-table structure, and S.B. Shah navy/gold identity. Use pale navy, pale gold, and existing success/warning colors to carry hierarchy and status across the app. Keep controls familiar and the working data dense enough for daily use.

### Implementation
- Refine sign-in brand panel and access panel using the existing navy, gold, and paper tokens.
- Improve header, navigation, date rail, cash report, table, receipt rows, filters, expense form, month toolbar/totals, empty states, and preview toolbar with consistent surfaces, borders, type, and interaction states.
- Preserve daily mobile labeled rows, monthly table scrolling, all IDs and JavaScript hooks, print and export surfaces, auth, and data behavior.
- Remove hover-only visual state on touch and remove decorative one-sided table/receipt stripes; use full tint/border states instead.
- Review complete changes with a read-only design reviewer and inspect source-level responsive rules. Browser-rendered QA remains blocked by the agent-browser session lock location outside the writable workspace.

### Files
- `styles.css` — shared premium app-surface finish and responsive details.
- `index.html` — already contains the receipt disclosure's visible Show/Hide details state copy from the prior step.
- `.hallmark/log.json` — record the app-level visual pass (ignored by the repository's existing `.gitignore`).
- `.agents/tasks/PLAN.md` — record scope, review, and validation limits.

### Skill availability
- Hallmark is available locally and applied with the locked `design.md`, token system, interaction, and responsive rules.
- Impeccable is not installed locally and no plugin matches that name. Its upstream skill documentation was found and consulted online for Operate-mode polish/color guidance; the local script/context loader and rendered screenshot workflow remain unavailable.
- Read-only design review caught and resolved the active-nav contrast regression (navy text on pale blue) and the missing visible border on `.empty-expenses`. Reviewer found no further critical source-level regressions.
- The disclosure icon is drawn with CSS lines rather than a Unicode glyph. Receipt and expense rows use full borders/tints instead of one-sided decorative stripes.
- Kept the receipt container open to its contents so keyboard focus outlines on inner form controls are not clipped.
- Final source review confirms the updated plus/minus state, pale-blue active-tab contrast, gold empty-state rule, and no remaining first-cell hover/focus stripe.
