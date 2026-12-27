# Design system

Before touching files here, read this file and the ancestor RULES.md files. Create and read rules in any new subfolder first.

Use the shared measured dark tokens and Motion with reduced-motion support. Keep controls reusable and accessible. Inject data and event handlers. Keep fixtures in gallery files.

Keep each file focused on one responsibility. Match adjacent conventions. Use Prettier with single quotes, no semicolons and a print width of 110 for TypeScript.

For each new component, consider these four Motion (motion/react) moments and preview the relevant ones in the gallery.

- First render. Reveal content once with a short fade or small movement. Keep the layout stable.
- Work in progress. Connect feedback to actual pending work. Stop it on completion or failure. Never delay real actions for animation.
- State changes. Show what moved, changed or closed. Preserve focus and make success and errors available to screen readers.
- Hover and keyboard focus. Give both clear feedback without shifting nearby controls. Keep a visible focus ring.

Use shared motion patterns when possible. Respect reduced motion by removing travel, stagger and looping indicators. Keep static text and state cues. Leave resting surfaces still.
