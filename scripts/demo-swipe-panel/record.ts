#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import -- prepares a scratch workspace and output folder.
/** Films the demo thread on one booted simulator, on the mobile:behavior server, Metro and probe. */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import { Command, Flag } from "effect/cli";

import { DeviceError } from "../mobile-behavior/device.ts";
import { startSession } from "../mobile-behavior/session.ts";
import { DEMO_CHANGES, DEMO_PROMPT, DEMO_RELEASE_KEY, DEMO_TITLE } from "./agents.ts";

const REPO_ROOT = NodePath.resolve(import.meta.dirname, "../..");
const FINISHED_AGENT = "Local draft store";

const command = Command.make(
  "demo-swipe-panel",
  {
    out: Flag.String("out"),
    device: Flag.String("device").pipe(Flag.withDescription("UDID of a booted simulator.")),
    take: Flag.Literals("take", ["before", "after"]),
    build: Flag.Literals("build", ["dev", "release"]).pipe(Flag.withDefault("dev" as const)),
  },
  Effect.fn("demoSwipePanel.main")(function* (flags) {
    const out = NodePath.resolve(flags.out);
    const runDir = NodePath.join(out, `${flags.take}-run`);
    NodeFS.mkdirSync(runDir, { recursive: true });

    const { env, device } = yield* startSession({
      out: runDir,
      host: "127.0.0.1",
      agentDevice: NodePath.join(
        REPO_ROOT,
        "scripts/node_modules/agent-device/bin/agent-device.mjs",
      ),
      targetArgs: ["--platform", "ios", "--udid", flags.device, "--session", "demo"],
      deviceName: "",
      forgetOtherEnvironments: true,
      longTurns: 1,
      build: flags.build,
      environment: {
        serverEnv: { T3CODE_ENVIRONMENT_LABEL: "Demo Mac" },
        prepareWorkspace: (workspace) =>
          Effect.sync(() => {
            for (const [file, text] of Object.entries(DEMO_CHANGES)) {
              const path = NodePath.join(workspace, file);
              NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
              NodeFS.writeFileSync(path, text);
            }
          }),
      },
    });

    const still = (name: string) =>
      device.run(["screenshot", NodePath.join(out, `${flags.take}-${name}.png`)]);
    const onThread = (threadId: string) =>
      device.waitFor(
        `thread ${threadId}`,
        (state) => state.route?.params.threadId === threadId && state.feed?.ready === true,
        30_000,
      );

    const threadId = yield* env.launch(DEMO_TITLE, DEMO_PROMPT);
    yield* env.waitForSubagents(threadId);
    yield* device.open(
      `threads/${encodeURIComponent(env.environmentId)}/${encodeURIComponent(threadId)}`,
    );
    yield* onThread(threadId);
    yield* Effect.sleep("20 seconds");

    const { width, height } = yield* device.nodes.pipe(
      Effect.map((nodes) => nodes[0]?.rect ?? { width: 402, height: 874 }),
    );
    const y = Math.round(height * 0.52);
    const travel = Math.round(width * 0.78);
    const swipe = Effect.fnUntraced(function* (direction: "left" | "right") {
      const start = yield* Clock.currentTimeMillis;
      yield* device.run([
        "gesture",
        "pan",
        String(direction === "left" ? Math.round(width * 0.92) : Math.round(width * 0.2)),
        String(y),
        String(direction === "left" ? -travel : travel),
        "0",
        "650",
      ]);
      yield* Console.log(`swipe ${direction} ${start} ${yield* Clock.currentTimeMillis}`);
    });

    yield* still("0-thread");
    yield* device.run([
      "record",
      "start",
      NodePath.join(out, `${flags.take}.mp4`),
      "--scope",
      "device",
      "--quality",
      "high",
      "--hide-touches",
    ]);
    yield* Console.log(`recording ${yield* Clock.currentTimeMillis}`);
    const film = Effect.gen(function* () {
      yield* Effect.sleep("2 seconds");
      yield* swipe("left");
      yield* Effect.sleep("3 seconds");
      yield* still("1-swiped-left");
      if (flags.take === "before") {
        yield* swipe("left");
        yield* Effect.sleep("2 seconds");
        return;
      }
      const row = (yield* device.nodes).find(
        (node) =>
          node.rect !== undefined &&
          node.rect.x > width * 0.16 &&
          node.label?.startsWith(FINISHED_AGENT),
      );
      if (!row) return yield* new DeviceError({ message: "The panel shows no finished agent." });
      const { x, y: rowY } = device.center(row);
      yield* device.pressAt(x, rowY);
      yield* device.waitFor(
        "the agent's own thread",
        (state) => state.route?.name === "Thread" && state.route.params.threadId !== threadId,
      );
      yield* Effect.sleep("3 seconds");
      yield* still("2-agent-thread");
      yield* swipe("right");
      yield* onThread(threadId);
      yield* Effect.sleep("2 seconds");
      yield* swipe("left");
      yield* Effect.sleep("2 seconds");
      yield* swipe("right");
      yield* Effect.sleep("2 seconds");
      yield* still("3-closed");
    });
    yield* film.pipe(
      Effect.tapError(() => still("failed").pipe(Effect.ignore)),
      Effect.ensuring(device.run(["record", "stop"], 300_000).pipe(Effect.ignore)),
    );
    yield* env.release(DEMO_RELEASE_KEY);
    yield* Console.log(`Recorded ${flags.take}.mp4 in ${out}`);
  }, Effect.scoped),
);

Command.run(command, { version: "0.0.0" }).pipe(
  Effect.provide([NodeServices.layer, NodeCrypto.layer]),
  NodeRuntime.runMain,
);
