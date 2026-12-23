# Policy wizard

The wizard builds one `.rexp` policy per kind of device from answers to questions, and scores the built
policies against Grundschutz++, the IT-Grundschutz 2023 checklists, the CIS Benchmarks and vendor guidance.
Every catalogue item that applies to the chosen devices ends up with a recorded answer: the user gives it, or
the chosen mode gives the recommended one and records it as a default.

It runs in the workbench (section **Wizard**) and headless as `rexp wizard`. Both use the same catalogue,
the same answers file and the same code.

## The four steps

1. **Devices.** Tick the device kinds: supervised iPad, Mac, Apple TV, Android fully managed, Android work
   profile on a company-owned device, Windows. Give the newest OS version in the fleet (it selects the CIS
   benchmark), the protection need (normal or raised: Level 2 and optional items are asked and scored only
   when raised), the protection level (essential, managed or high: it decides the recommended answers) and the
   catalogues to answer, in your order. A device kind may have departments, and the institution questionnaire
   can be ticked here (both below).
2. **Questions.** Pick a mode. *Quick* asks what cannot be defaulted, mostly as bundles that answer a group of
   items. *Normal* asks one question per setting that several sources share or that people notice. *Detailed*
   asks every item. Items a mode does not ask take the recommended answer for the protection level and are
   listed before the build. A longer mode keeps all answers and asks only what is still open. A device kind can
   have its own mode.
3. **Build.** One policy per device kind (or a base and one package per department), validated against the
   field catalogue of the Relution release, packed and verified. The build is refused while device items are
   open, unless it is built as a draft. A built archive can be opened in the Policies section.
4. **Score.** A table of device kinds (or departments) against catalogues. It is computed from the built
   policies, not from the answers, and says so.

## Answers

| Kind of item | Answers |
|---|---|
| Setting | comply (sets the fields; where the source states a limit, a stricter value can be given), deviate (with a reason), in place by other means (with a reason: the operating system or another function does it) |
| Attestation (no setting can do it) | in place, planned, not in place, not relevant (with a reason) |
| Every item | not applicable to this device (with a reason), later (stays open) |

Items whose comply answers set exactly the same fields are linked and answered together. A Grundschutz++
control that is mapped on several platforms links to the single-platform items for the same field, so one
question covers the control and its CIS or vendor rows on every chosen device kind. Items that share only some
fields (a checklist row that sets ten restrictions, next to ten single rows) stay separate questions and are
recorded as partial links. Where sources ask different values for one field, the value that satisfies both is
built. Where no value does, a linked group asks which source to follow and records the others as deviations;
between separate questions the build is refused and names the two items.

An item whose mapping to a Relution field is only a candidate can be answered, but the answer sets nothing and
the item scores as "cannot be built yet". Only mappings that are validated (`exact`) or confirmed by a person
(`verified`) are built.

## Verdicts and score

| Verdict | Meaning | Points |
|---|---|---|
| met | the policy sets the asked state or a stricter one | 1 |
| met by default | nothing is set and the platform default is the asked state | 0.5 |
| attested | answered "in place"; no setting exists | 1, shown apart from built points |
| deviation | not met, decided otherwise with a reason | 0 |
| cannot be built yet | answered comply, mapping not confirmed | 0 |
| planned, not in place | attestation answered so; listed as a task | 0 |
| unanswered | "later", or a draft build | 0 |
| not applicable | outside the count | – |

Compliance per device kind and catalogue is points divided by applicable items. The overall number per device
kind is the mean of its catalogue scores weighted 35 % Grundschutz++, 15 % IT-Grundschutz 2023, 35 % CIS, 15 %
vendor (adjustable). While a mandatory item is not met, the overall number is capped at 50 % and the items are
named. The number for the run is the mean over the device kinds, weighted by fleet size where given. Every
score carries the digests of the catalogue files it was computed against, and says so when the answers were
given for an earlier catalogue or when no CIS benchmark matches the OS version of a kind.

The score can be lower than the answers suggest, because it counts what the built files set. An item answered
"comply" whose mapping is not confirmed counts nothing, and an item met only by the system's default counts
half. While either applies, or while the cap applies, the score page and `rexp wizard` say so with the run's
counts and with the total the same answers would reach if those settings were built and set. The note
disappears when none of them applies.

## Headless use

```sh
rexp wizard init --kinds ipados-supervised,macos --mode quick --out answers.json
rexp wizard --answers answers.json --score-only            # score, nothing written
rexp wizard --answers answers.json --out out --draft       # build although items are open
rexp wizard --answers answers.json --mode detailed --out out
rexp wizard --answers answers.json --out out --set-aside-unknown   # after a catalogue update
```

`--out` receives `<kind>.rexp` per device kind (and `<kind>--<department>.rexp` per department), `answers.json` (with the defaults recorded), `score.json`,
`tasks.json` (attestations that are planned or not in place, items that cannot be built yet, and what a built
setting needs on the device first, such as Microsoft Edge's policy definitions for an Edge setting; a record
lists these under `needs`, and an entry that starts with a platform id, `WINDOWS: …`, counts only on that platform) and
`device-checks.json`. The archive passphrase comes from `--key` or `RELUTION_REXP_KEY`. The answers file is the
durable record: the same file gives the same policies and the same score.

A catalogue update can drop an item that was answered. Such a file is refused until its unknown answers are set
aside: with `--set-aside-unknown`, or with the button under "Problems in the answers" in the studio. They stay
in the answers file under `setAside` and are not built or scored.

## The question catalogue

`example/recommendation-coverage/question-catalog.json` holds one record per catalogue item. It is generated;
do not edit it by hand.

```sh
python3 tools/build_question_catalog.py          # regenerate
python3 tools/build_question_catalog.py --check  # fails when the file is out of date
rexp wizard check                                # gate: fields, structure, mode budgets
```

- The builder drafts a question from every record of the assurance catalogue and from all 1,000 Grundschutz++
  controls: 90 that a device setting or an MDM function can serve, and 910 organizational and infrastructure
  controls for the institution questionnaire.
- The files in `example/recommendation-coverage/question-overrides/` (one per platform or topic) hold the
  curated part: wording, answer labels, effects, quick-mode bundles, confirmed mappings (`sets` with
  `"mapping": "verified"`, per platform for controls that span platforms), platform defaults (`defaultMeets`)
  and items no setting can serve (`attest`). Each override pins the digest of the source text it was written
  for; the builder fails when that text changes.
- The builder fails when an item has no record, no answer options or an unknown recommended answer. The gate
  `rexp wizard check` fails when an answer sets a field the Relution release does not have, or when quick mode
  asks more than 30 questions or normal mode more than 80 for any device kind (100 for Windows, which has
  about five times the items of the other kinds).
- Generated wording is marked as a draft, and the gate reports how many drafts and unconfirmed mappings remain.

## Departments

A device kind may list `departments`. A department answers differently only where the answers file says so
(`departmentAnswers`); everything else follows the kind's answer. The build then writes `<kind>.rexp` (the
base), `<kind>--<department>.rexp` per department and `import-sheet.md` with the import order. The split
follows how Relution combines the policies assigned to one device:

- Apple restriction keys that every department sets equally go to the base, the other keys to the packages of
  the departments that have them.
- Windows custom settings (`WINDOWS_CUSTOM_CSP`) are split entry by entry: an entry that all departments share is
  in the base, any other in the packages. This assumes that Relution adds up the entries of all assigned
  policies; confirm it once on your server.
- Every other configuration type stays in the base when all departments write it equally, and otherwise goes
  whole into each department's package, because the device takes such a configuration from one policy only.
- A device gets the base and exactly one package, and the package must rank better than the base.

The score has one row per department. `rexp wizard init --departments "<kind>=<id>:<name>,<id>:<name>;<kind>=…"`
sets the departments headless.

## Institution questionnaire

The device kind `institution` holds the organizational and infrastructure Grundschutz++ controls as
attestations. It is answered once, asked in detailed mode unless it is given another mode, scored in its own
row and builds no archive. Its open questions do not block a device build. The score reports Grundschutz++ for
the devices, for the organization and for the whole catalogue.

## Checked on a device

`verified` in the answers file records a manual device check per item (`pass` or `fail`, with a date). A pass
on an item that is met counts as verified in the score; a fail is reported. Reading values back from a
Relution server is not built.

## Not built yet

Scenario and exception policies on top of the department packages, and reading values back from a Relution
server for the "checked on a device" tier.
