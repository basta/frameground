---
name: feedback
description: Act on the comments a person pinned to frames on the Frameground canvas. Reads each open comment thread, finds the element it points at in the frame's HTML, makes the change, and replies in the thread. Use when the user says to address, fix or go through the canvas comments or feedback.
argument-hint: "[project] [optional frame id]"
allowed-tools: Read Write Edit Bash(curl *) Bash(ls *) Bash(date *) Glob
---

# Act on canvas comments

People leave comments on the canvas by pinning them to a spot on a frame ("the button is too small"). Each comment thread is a JSON file; your job is to apply what each open thread asks for, in the frame's HTML, and reply in the thread so the person can check the result and resolve it.

## Step 1: Find the project

```bash
curl -s http://localhost:5173/api/workspace
```

The first token of `$ARGUMENTS` is the project name; use the matching `path`. If it's missing or unknown, ask which project to use. An optional second token limits the work to one frame id. If the server isn't running, ask the user for the project directory.

## Step 2: Read the open threads

```bash
curl -s http://localhost:5173/api/projects/<project>/comments
```

or read `<project-path>/.opendesign/comments/*.json` directly. A thread looks like:

```json
{
  "frameId": "home",
  "x": 68, "y": 170,
  "resolved": false,
  "createdAt": "2026-12-10T18:02:11.000Z",
  "target": { "selector": "#pay", "tag": "button", "text": "Pay now" },
  "messages": [
    { "id": "m-…", "author": "user", "text": "Make the pay button bigger", "createdAt": "…" }
  ]
}
```

- Skip threads with `"resolved": true`, and threads whose last message is already yours with no reply after it.
- Skip threads whose `frameId` isn't in `frames.json` (the frame was deleted; leave the file alone).
- `x`, `y` are CSS pixels inside the frame's content area, from its top-left corner (the frame's iframe viewport). The frame's size is in `.opendesign/layout.json` (`w`, `h`).
- `target` describes what was under the pin when it was placed: a CSS `selector`, the `tag`, and the start of its `text`. It is a hint taken at that moment: the HTML may have changed since.

## Step 3: Find the element

Open the frame's file (`file` in `frames.json` for that `frameId`). Locate what the comment is about, in this order:

1. `target.selector` still matches an element whose text starts with `target.text` → that's it.
2. Otherwise, search for `target.text` in the HTML.
3. Otherwise, use `x`, `y` and the frame's layout to work out which element sits there.
4. If you still can't tell, don't guess: reply in the thread asking the person to point at it again, and move on.

Read the whole thread: later messages may narrow or change the request.

## Step 4: Make the change

Edit the frame's HTML with Edit. Follow `DESIGN.md` and `FEEL.md`: use the project's tokens and keep the frame self-contained (inline CSS/JS). Change only what the comment asks for; if it implies a design-wide change (a token, a shared component), say so in your reply instead of changing every frame. The canvas reloads the frame when the file is written.

## Step 5: Reply in the thread

Reply through the API so the canvas updates:

```bash
curl -s -X POST http://localhost:5173/api/projects/<project>/comments/<thread-id>/messages \
  -H 'Content-Type: application/json' \
  -d '{"author": "agent", "text": "Done: padding 8px → 14px, font-size 14px → 16px on #pay."}'
```

The thread id is the file name without `.json`. If the server isn't running, append a message to the file's `messages` array instead (`id`, `author`, `text`, `createdAt` as an ISO date) and keep every other field as it is.

Say concretely what changed, or why you didn't change anything. **Don't resolve threads**: the person resolves a thread after checking your change on the canvas.

## Step 6: Report

Tell the user which threads you addressed, which you asked about, and which you skipped and why.
