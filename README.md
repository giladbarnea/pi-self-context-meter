<div align="center">

# Context Meter

> **Your agent knows how much runway it has left.**

[![Pi extension](https://shieldcn.dev/badge/pi-extension.svg?variant=secondary)](https://github.com/earendil-works/pi)
[![npm version](https://shieldcn.dev/npm/%40giladbarnea%2Fpi-self-context-meter.svg?variant=secondary)](https://www.npmjs.com/package/@giladbarnea/pi-self-context-meter)
[![CI tests](https://shieldcn.dev/github/ci/giladbarnea/pi-self-context-meter.svg?workflow=test.yml&branch=main&variant=secondary)](https://github.com/giladbarnea/pi-self-context-meter/actions/workflows/test.yml)
[![Pi 1.7 and 1.8](https://shieldcn.dev/badge/Pi-1.7_%7C_1.8.svg?variant=secondary)](https://github.com/earendil-works/pi)
[![TypeScript](https://shieldcn.dev/badge/typescript.svg?logo=typescript&variant=secondary)](https://www.typescriptlang.org/)
[![MIT license](https://shieldcn.dev/github/license/giladbarnea/pi-self-context-meter.svg?variant=secondary)](https://github.com/giladbarnea/pi-self-context-meter/blob/main/LICENSE)

</div>

---

## Install

```sh
pi install npm:@giladbarnea/pi-self-context-meter
```

Pi 1.7 & 1.8 · zero config.

---

## One question, one sentence

The agent calls `context_meter` and gets Pi's own reading against the model's full window:

> You have used 87k tokens out of 272k available (used 32%).

You get one line in the transcript, wide or on a phone:

```text
● 32% used · 185k left
● Context Meter  ━━━━━━━━────────────────  32% used · 87k of 272k · 185k left
```

- **Theme-native heat:** the meter stays a quiet green when empty and warms through yellow to red as it fills.
- **Fits any width:** narrow panes shrink the meter, then drop it, keeping the used percent and what is left.
- **Old sessions too:** results of the tool's former name, `how_much_context`, render the same way.

---

## Works well with

- [`@giladbarnea/pi-simple-team`](https://github.com/giladbarnea/pi-simple-team): `get_context_window_usage` reads teammates' context too; Context Meter is the single-agent version.
- [`@giladbarnea/pi-self-edit-context`](https://github.com/giladbarnea/pi-self-edit-context): when the meter runs high, the agent folds its own context instead of starting over.
- [`@giladbarnea/pi-context-auto-heads-up`](https://github.com/giladbarnea/pi-context-auto-heads-up): tells the agent unprompted at 50%, 75% and 90% by default.
- [`@giladbarnea/pi-custom-footer`](https://github.com/giladbarnea/custom-footer): the same context ramp, in your footer.

---

## Development

```sh
npm ci
npm test
```
