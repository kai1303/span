[← Span](../README.md)

# Using Span

Practice with the [example workspace](http://localhost:5186/?example). Changes persist separately from your personal records.

[Working with records](#working-with-records) · [Local data](#local-data)

## Working with records

Open the [command menu](http://localhost:5186/components.html#commands) with Command-K or Ctrl-K to search titles and notes, navigate to a page or create a record. Use the arrow keys to move, Enter to choose and Escape to close. In Span, press C for a new task, N then P for a project, N then D for a document, or G then P to open Projects.

Open a record with a click or Enter. Press Space on a focused row to preview it, then Enter to open it or Space to close it. Escape closes the current editor, menu or preview first. On the detail page, Escape or the back arrow returns to the originating list, preserving its layout, filters, focus and scroll position while the page remains mounted.

Right-click or press Shift+F10 for row actions. Shift-click two rows to select a range. Use Cmd-click or Ctrl-click to toggle individual rows. Selected records can be pinned together. Status changes are available when all selected records have workflows. Bulk actions save sequentially and report partial failures.

Edit the title or description directly. Changes save on blur or after 450 ms of inactivity. Use the panel icon to show properties on a narrow screen. Send a local comment with Cmd+Enter or Ctrl+Enter. A failed save keeps the draft in memory for retry or discard. Finish unsaved edits before reloading.

## Local data

Keep this single-user app on loopback. The data directory and generated credential live under `~/Library/Application Support/Workspace-EM/`. Personal records use the `changes` table. Example records use `example_changes` and a sample clock. Older browser records can be imported from the same origin. The app only removes the old key after verifying the saved copy. The optional [ingestion CLI](../server/ingestion/README.md) runs separately.
