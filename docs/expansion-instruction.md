# Expansion instruction

When a user expands a node, `/api/expand` sends the model the
assembled context and then one trailing `user` message. This
file defines that trailing message: the fixed instruction that
says what to produce, the optional direction the user types to
steer the expansion, and the session's preferences. It is the
spec for issue #52. Decision 12 and Part 4 come from #102.

Context assembly (`docs/context-assembly-cases.md`) adds no
instruction text. Everything the model is told to do comes from
this file.

**Review status:** Cole accepted decisions 1 to 11 on
2026-10-23. Decisions 12 to 15 are proposed and wait for Cole.

## Decisions

| #   | Decision            | Choice                                                                                                                                                                                                                                | Status   |
| --- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 1   | Branch count        | Exactly 3 ideas per expansion, as today (`CHILD_COUNT`). The text below is written for 3. Changing the count means changing the text.                                                                                                 | Accepted |
| 2   | Idea shape          | The prompt asks for one sentence of at most 25 words, a statement with no numbering, label or question. Only the length limit is enforced.                                                                                            | Accepted |
| 3   | Hard length limit   | An idea longer than 300 characters is a malformed answer. The expansion fails with 502 and writes nothing.                                                                                                                            | Accepted |
| 4   | Variety             | The prompt asks for ideas that differ from each other and from the context. Two ideas that are equal ignoring case are a malformed answer.                                                                                            | Accepted |
| 5   | Repeated expansions | The instruction lists up to 20 of the newest live children the target already has and tells the model not to repeat them.                                                                                                             | Accepted |
| 6   | User direction      | The request body takes an optional `instruction` string. It is added to the same trailing `user` message, after the fixed text.                                                                                                       | Accepted |
| 7   | Direction limits    | Trimmed. Missing, `null`, empty or only whitespace means no direction. Longer than 500 characters, or any other type, answers 400.                                                                                                    | Accepted |
| 8   | Format wins         | The fixed answer format comes before the direction and the direction is told to keep it. A direction cannot change the count or the JSON form.                                                                                        | Accepted |
| 9   | Storage             | The direction is not stored. The children it produced carry its effect. No migration.                                                                                                                                                 | Accepted |
| 10  | Single source       | The text below is the source of truth. A test reads it from this file and checks that the code builds the same text.                                                                                                                  | Accepted |
| 11  | Tuning              | Wording and model settings such as temperature are tuned in the second PR. Each change is recorded in the tuning log below.                                                                                                           | Accepted |
| 12  | Preferences         | Part 4 lists the session's preferences last, as constraints on every idea. It keeps the format, as in decision 8. The system message stays.                                                                                           | Proposed |
| 13  | Several nodes       | With two to four selected nodes (#73, #114), the text for several selected nodes replaces Part 1. It names every selected idea, oldest first, because the context does not mark which ideas are selected. Parts 2 to 4 are unchanged. | Proposed |
| 14  | Repeat list         | The list in Part 2 holds the live children of any selected node, each one once, still capped at 20 newest.                                                                                                                            | Proposed |
| 15  | Selection cap       | A user selects and combines at most 4 nodes (`MAX_SELECTED` in `lib/node-selection.js`). The canvas, `/api/expand` and `/api/chat` share the cap. See the 2026-12-02 tuning log entry.                                                | Proposed |

## Interface

- The route validates `instruction` and passes the trimmed
  direction to `expandNode(sessionId, nodeIds, direction)`.
  `nodeIds` is one id or a list of ids. It passes `""` when
  there is no direction.
- `lib/expand.js` exports
  `buildInstruction(children, direction, preferences, selected)`,
  which returns the trailing message text. `children` are the
  child node rows of the selected nodes. `buildInstruction`
  filters, orders and caps them, and collapses whitespace.
  `preferences` are the session's preference rows. It defaults
  to `[]`. `selected` is the rows of the selected nodes and
  defaults to `[]`. With more than one, Part 1 is the text for
  several selected nodes, built by `multiNodeInstruction`
  (#114).
- `expandNode` passes the `preferences` from
  `getExpansionInputs` to `buildInstruction`. It also passes
  them to `assembleContext`, which still adds them as the first
  `system` message (case 4 of `docs/context-assembly-cases.md`).
- The `INSTRUCTION` constant is removed. Part 1 is exported as
  `BASE_INSTRUCTION`.
- The existing test "ends on the instruction when the target is
  the root" changes. In its graph the root has a live child `A`,
  so the trailing message now includes Part 2 listing `Idea A`.
- Lengths are JavaScript string lengths (`.length`).

## Instruction text

The trailing message is built from up to four parts, joined by
one blank line. The test for decision 10 takes the first
` ```text ` block after each `### Part` heading. In those blocks
`{child}`, `{direction}` and `{preference}` are placeholders.
The Part 2 line with `{child}` repeats once per listed child.
The Part 4 line with `{preference}` repeats once per preference.

### Part 1: always present

```text
Suggest 3 new ideas that build on the last message above. Each idea has a title of 3 to 6 words and a description of one sentence of at most 25 words. Make the 3 ideas clearly different from each other and from every idea above. Write each title as a short noun phrase and each description as a statement. Do not number the ideas and do not write questions. Answer with JSON only, in the form {"ideas": [{"title": "...", "description": "..."}, ...]}, with exactly 3 objects.
```

### Part 2: only when the target has live children

```text
These ideas already branch from the last message, so do not repeat them:
- {child}
```

### Part 3: only when the user gave a direction

```text
The user wants this direction: {direction}
Follow it, but keep the answer format above.
```

### Part 4: only when the session has preferences

```text
The user set these preferences for the whole session:
- {preference}
Every new idea must follow all of them, even where the ideas above do not. Keep the answer format above.
```

### Several selected nodes (replaces Part 1)

When the user selects two to four nodes (#73, #114), this text
takes the place of Part 1. The test for decision 10 checks it
against `multiNodeInstruction`. `{count}` is the number of
selected nodes. The line with `{idea}` repeats once per selected
node, oldest first by `created_at`, then `id`, with each run of
whitespace collapsed to one space.

The context holds the selected nodes and their ancestors, and
nothing in it marks which ideas are selected. The text therefore
names each selected idea. Before #114, the two-node text said
only "The last message above is one of them", which does not
identify three or four ideas.

```text
Suggest 3 new ideas that combine all {count} of these ideas the user selected above:
- {idea}
Each idea has a title of 3 to 6 words and a description of one sentence of at most 25 words. Make the 3 ideas clearly different from each other and from every idea above. Write each title as a short noun phrase and each description as a statement. Do not number the ideas and do not write questions. Answer with JSON only, in the form {"ideas": [{"title": "...", "description": "..."}, ...]}, with exactly 3 objects.
```

## Rules

1. The message list sent to the model is the assembled context
   followed by exactly one `user` message built from the parts
   above.
2. Part 1 is always first.
3. Part 2 is present only when the target has at least one live
   child. A child with a `deleted_at` value is not listed.
4. Part 2 lists at most the 20 newest live children by
   `created_at`, then `id`. It prints them oldest first.
5. In Parts 2, 3 and 4, each run of whitespace, newlines
   included, becomes one space.
6. Part 3 is present only when the trimmed direction is not
   empty.
7. When Part 2 and Part 3 are both present, Part 2 comes first.
8. The route answers 400 when `instruction` is not a string,
   `null` or missing, or is longer than 500 characters after
   trimming. Nothing is sent to the model.
9. A missing, `null` or blank `instruction` behaves as no
   direction.
10. The answer must be JSON with an `ideas` array of exactly 3
    objects, each with a `title` and a `description` (#90).
    After trimming, a title must be non-empty and at most 60
    characters. A description must be non-empty and at most 300
    characters, and no two descriptions may be equal ignoring
    case. Otherwise the expansion fails with 502 and nothing is
    written. The title is stored with the node and is never sent
    to the model.
11. The direction is never passed to `addChildren`.
12. Part 4 is present only when the session has at least one
    preference. It lists every preference, oldest first by
    `created_at`, then `id`.
13. Part 4 is always last when it is present.
14. With two to four selected nodes, the text for several
    selected nodes replaces Part 1. Parts 2, 3 and 4 follow the
    same rules as with one node.
15. With two to four selected nodes, Part 2 lists the live
    children of any selected node, each one once.
16. The route answers 400 when `nodeIds` has more than 4 ids.
    Nothing is sent to the model.

## Cases

### Case 1: no children, no direction

Target `A` has no children. The body has no `instruction`.

Expected: the trailing message is Part 1 only.

### Case 2: live children, no direction

Target `A` has children `C1` (`t1`) and `C2` (`t2`), both live.

Expected: Part 1, a blank line, then Part 2 listing `C1` then
`C2`.

### Case 3: deleted children

As case 2, but `C1` has a `deleted_at` value.

Expected: Part 2 lists `C2` only.

If both children are deleted, Part 2 is absent.

### Case 4: direction, no children

Target `A` has no children. `instruction` is
`"  cheaper options  "`.

Expected: Part 1, a blank line, then Part 3 with the direction
`cheaper options`.

### Case 5: children and direction

As case 2, with the direction of case 4.

Expected: Part 1, Part 2, Part 3, in that order, each separated
by one blank line.

### Case 6: blank or null direction

`instruction` is `"   "` or `null`.

Expected: the same message as case 1.

### Case 7: invalid direction

`instruction` is `7`, or a string of 501 characters after
trimming.

Expected: 400. The model is not called.

### Case 8: malformed ideas

The model answers with 3 ideas, and either one is 301 characters
long after trimming, or two are `"Go hiking"` and `"go hiking"`.

Expected: 502. Nothing is written.

### Case 9: root target

The target is the root, with no children and no direction.

Expected: the context is one `user` message, followed by the
trailing `user` message of case 1.

### Case 10: many children

Target `A` has 25 live children.

Expected: Part 2 lists the 20 newest, oldest first.

### Case 11: child content with a newline

Target `A` has one child with content `"Walk\n- Drive"`.

Expected: Part 2 lists it as `- Walk - Drive`.

### Case 12: preferences only

Target `A` has no children and no direction. The session has
preferences `P2` "Nothing greasy" (`t2`) and `P1` "Keep it
cheap" (`t1`).

Expected: Part 1, a blank line, then Part 4 listing `P1` then
`P2`.

### Case 13: every part

As case 5, with the preferences of case 12.

Expected: Part 1, Part 2, Part 3, Part 4, in that order, each
separated by one blank line.

### Case 14: four selected nodes

The user selects `D`, `B`, `C` and `A`, in that order. They were
created in the order `A`, `B`, `C`, `D`. None has children, and
there is no direction.

Expected: only the text for several selected nodes, with
`{count}` as `4` and the ideas listed `A`, `B`, `C`, `D`. Each
new idea gets all four nodes as parents.

### Case 15: five selected nodes

The body has five ids in `nodeIds`.

Expected: 400 `nodeIds must be a list of 1 to 4 UUIDs.` Nothing
is sent to the model.

## Tuning log

Each entry records the date, what changed, the sample graphs it
was tried on, and why.

### 2026-12-02: up to four selected nodes (#114)

- **Change:** the two-node text became the text for several
  selected nodes. It names each selected idea and gives the
  count. Decisions 13 to 15, rules 14 to 16 and cases 14 and 15
  changed or are new. Parts 1 to 4 and the model settings did
  not change. The model is `openai/gpt-oss-120b` on Groq.
- **Why:** the context does not mark which ideas are selected.
  The old text said only that the last message is one of them,
  which cannot identify three or four ideas.
- **Sample graph:** root "Plan a team offsite for 12 engineers"
  with four children: A "A cooking class in a shared kitchen", B
  "A day hike with a picnic lunch", C "An escape room challenge"
  and D "A volunteering morning at a food bank". No direction,
  no preferences. The messages were built with `assembleContext`
  and `buildInstruction`, as `expandNode` builds them, and the
  answers were checked with `parseIdeas`.
- **Four nodes (A to D), 3 runs:** all 9 ideas combine all four:
  a hike, cooking, a puzzle or escape task, and a food bank or
  shelter. Examples: "Hiking Cooking Relay Challenge" and
  "Trailblazer Volunteer Culinary Escape".
- **Three nodes (A to C), 2 runs:** all 6 ideas combine the
  hike, the cooking and the puzzles. None adds the food bank,
  which was not selected.
- **Result:** the cap of 4 holds. Every answer was valid JSON
  with 3 ideas.

### 2026-11-12: preferences in the trailing message (#102)

- **Change:** added Part 4, rules 12 and 13, and decision 12.
  Parts 1 to 3 and the model settings did not change. The model
  is `openai/gpt-oss-120b` on Groq.
- **Why:** the preference reached the model only as a bare
  `system` message at the start. The trailing message, which the
  model reads last, said to build on the target, and the target
  did not follow the preference.
- **Sample graph:** root "What should we eat tonight?", then the
  target "Crispy fried pork belly tacos with extra cheese and
  sour cream". One preference: "Nothing that greasy, maybe
  dessert?". The target had no live children at the start of
  each run.
- **Before (main), 2 runs:** run 1 gave grilled salmon, mushroom
  crepes with béchamel, and beef bibimbap. Run 2 gave three pork
  belly dishes. Neither run gave a dessert.
- **After, 3 runs:** run 1 gave mango coconut sorbet, a quinoa
  salad and baked apples. Run 2 gave lemon sorbet, apple crumble
  and chocolate avocado mousse. Run 3 had the direction
  "something spicy" and gave a spicy mango sorbet, a chipotle
  chocolate mousse and chili-honey pineapple. All 9 ideas follow
  the preference, and run 3 also follows the direction.

## AI usage

Claude (an AI assistant) drafted this file and proposed each
decision. Cole makes each decision.
