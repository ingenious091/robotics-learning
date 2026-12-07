# Documentation index

This folder holds **durable context** from the warehouse AMR learning path so it travels with the repo between machines.

## For you

1. Read [context/PROJECT.md](context/PROJECT.md) for goals, phase status, and anchor project.
2. For the **Docker / Rancher Desktop setup**, read [context/environment-work-laptop.md](context/environment-work-laptop.md) before Phase 2+.
3. Follow phase plans in order:
   - [canvases/phase0-mac-m2-setup-plan.canvas.tsx](canvases/phase0-mac-m2-setup-plan.canvas.tsx) — Docker (updated for bind mount + noVNC; not VM)
   - [canvases/phase1-manual-control-sensing-plan.canvas.tsx](canvases/phase1-manual-control-sensing-plan.canvas.tsx)
   - [canvases/phase2-mapping-localization-plan.canvas.tsx](canvases/phase2-mapping-localization-plan.canvas.tsx)
   - [phase3-nav2-autonomous-navigation-reference.md](phase3-nav2-autonomous-navigation-reference.md) — Nav2 stack revision notes (Phase 3)
   - [canvases/phase3-nav2-autonomous-navigation-plan.canvas.tsx](canvases/phase3-nav2-autonomous-navigation-plan.canvas.tsx)
   - [canvases/phase4-dynamic-obstacles-recovery-plan.canvas.tsx](canvases/phase4-dynamic-obstacles-recovery-plan.canvas.tsx) — unmapped/moving obstacles + recovery tuning on the fake sim
   - [canvases/phase5-custom-ros2-application-node-plan.canvas.tsx](canvases/phase5-custom-ros2-application-node-plan.canvas.tsx) — patrol node, failure policy, redirect service, one-command launch
   - [phase5-patrol-node-revision.md](phase5-patrol-node-revision.md) — Phase 5 core learning complete (5.1–5.4): actions, failure policy, redirects, configuration, launch modes, final baseline results and remaining validation/deferred work
   - [canvases/warehouse-amr-execution-plan.canvas.tsx](canvases/warehouse-amr-execution-plan.canvas.tsx) — Phases 3–6 overview

## For Cursor agents

- Prefer **`@docs/context/PROJECT.md`** and **`@docs/context/environment-work-laptop.md`** as source of truth for setup and progress.

## Opening `.canvas.tsx` files in the IDE

Cursor compiles canvases only from the **managed** project directory:

`~/.cursor/projects/<workspace-hash>/canvases/*.canvas.tsx`

After cloning/copying this repo on a new machine:

1. Open **`Robotics-learning`** as the workspace root in Cursor.
2. **Hard-link** files from **`docs/canvases/`** into that project’s `canvases/` folder once Cursor has created it (open any canvas or ask the agent to create one). Use `ln src dst` — **not** `ln -s`; symlinks often fail with “Canvas couldn’t load” because the bundler won’t follow paths outside the managed folder.

Alternatively, ask the agent to read the `.canvas.tsx` in `docs/canvases/` as plain source — the markdown-style content is in the TSX strings.

## Repo layout

```
Robotics-learning/
├── docs/
│   ├── README.md          ← this file
│   ├── context/           ← consolidated narrative for agents
│   └── canvases/          ← version-controlled copies of learning canvases
├── ros2_ws/               ← ROS 2 workspace (bind-mount into container)
│   ├── src/
│   └── maps/              ← saved SLAM maps (high value when switching machines)
└── output/                ← revision PDF / DOCX for phases 1–4
```
