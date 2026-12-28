/**
 * Drives the person's own Chrome, Chromium or Edge, headless, over the
 * Chrome DevTools Protocol with Node's built-in WebSocket. No Playwright,
 * no Puppeteer, no npm dependencies.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const PATH_NAMES = [
  "google-chrome",
  "google-chrome-stable",
  "chromium",
  "chromium-browser",
  "microsoft-edge",
  "microsoft-edge-stable",
  "chrome",
];

/** Where Chrome, Chromium and Edge install themselves on each OS. */
export function chromeCandidates(
  platform = process.platform,
  env = process.env,
) {
  if (platform === "darwin") {
    const apps = [
      "Google Chrome.app/Contents/MacOS/Google Chrome",
      "Chromium.app/Contents/MacOS/Chromium",
      "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ];
    const roots = ["/Applications"];
    if (env.HOME) roots.push(path.join(env.HOME, "Applications"));
    return roots.flatMap((r) => apps.map((a) => path.join(r, a)));
  }
  if (platform === "win32") {
    const roots = [
      env.PROGRAMFILES,
      env["PROGRAMFILES(X86)"],
      env.LOCALAPPDATA,
    ].filter(Boolean);
    const exes = [
      ["Google", "Chrome", "Application", "chrome.exe"],
      ["Chromium", "Application", "chrome.exe"],
      ["Microsoft", "Edge", "Application", "msedge.exe"],
    ];
    return roots.flatMap((r) => exes.map((e) => path.win32.join(r, ...e)));
  }
  return [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
    "/usr/bin/microsoft-edge",
    "/opt/google/chrome/chrome",
  ];
}

/**
 * The browser to record with: --chrome, then CHROME_PATH, then the standard
 * install locations, then PATH. Null when none is found.
 */
export function findChrome({
  explicit = null,
  env = process.env,
  platform = process.platform,
  exists = (p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  },
  onPath = () => null,
} = {}) {
  if (explicit) return exists(explicit) ? explicit : null;
  if (env.CHROME_PATH && exists(env.CHROME_PATH)) return env.CHROME_PATH;
  for (const c of chromeCandidates(platform, env)) if (exists(c)) return c;
  for (const name of PATH_NAMES) {
    const found = onPath(name);
    if (found) return found;
  }
  return null;
}

/** What to install, in this OS's words. */
export function toolGuidance(missing, platform = process.platform) {
  const lines = [];
  if (missing.includes("chrome")) {
    lines.push(
      "video records the deck in a headless Chrome, Chromium or Edge, and none was found.",
    );
    if (platform === "darwin")
      lines.push(
        "  Install Google Chrome (https://www.google.com/chrome/ or `brew install --cask google-chrome`).",
      );
    else if (platform === "win32")
      lines.push(
        "  Install Google Chrome (`winget install Google.Chrome`); Microsoft Edge also works.",
      );
    else
      lines.push(
        "  Install Chromium (`sudo apt install chromium`, or your distribution's package) or Google Chrome.",
      );
    lines.push(
      "  Or point at one you have: --chrome <path to the browser> or the CHROME_PATH environment variable.",
    );
  }
  if (missing.includes("ffmpeg")) {
    lines.push("video encodes MP4s with ffmpeg, and it was not found on PATH.");
    if (platform === "darwin")
      lines.push("  Install it: `brew install ffmpeg`.");
    else if (platform === "win32")
      lines.push(
        "  Install it: `winget install Gyan.FFmpeg`, then open a new terminal.",
      );
    else
      lines.push(
        "  Install it: `sudo apt install ffmpeg` (or your distribution's package).",
      );
  }
  lines.push("Nothing was written. The deck's index.html is unaffected.");
  return lines.join("\n");
}

/** Chrome flags for a quiet, offline, repeatable headless run. */
export function chromeArgs(
  userDataDir,
  { platform = process.platform, isRoot = false } = {},
) {
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    // Keep the cookie key out of the person's macOS keychain.
    "--use-mock-keychain",
    "--disable-extensions",
    "--disable-sync",
    "--disable-default-apps",
    "--disable-component-update",
    "--disable-background-networking",
    "--disable-features=Translate,MediaRouter,OptimizationHints",
    // Every tab records frames, so none may be throttled as a background tab.
    "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    // The page is offline by audit; this makes sure nothing resolves anyway.
    "--host-resolver-rules=MAP * ~NOTFOUND",
    "--mute-audio",
    "--hide-scrollbars",
    "--force-color-profile=srgb",
    "--font-render-hinting=none",
    "--disable-lcd-text",
    "--autoplay-policy=no-user-gesture-required",
    "about:blank",
  ];
  // Chrome refuses to sandbox as root, which containers often are.
  if (platform === "linux" && isRoot) args.unshift("--no-sandbox");
  return args;
}

/** Reads `DevToolsActivePort` (port, then browser path) once Chrome writes it. */
export async function waitForDevToolsPort(
  userDataDir,
  child,
  timeoutMs = 30000,
) {
  const file = path.join(userDataDir, "DevToolsActivePort");
  const started = Date.now();
  for (;;) {
    if (child.spawnError)
      throw new Error(`cannot start the browser: ${child.spawnError.message}`);
    if (child.exitCode !== null)
      throw new Error(
        `the browser exited (code ${child.exitCode}) before it opened DevTools`,
      );
    try {
      const [port, wsPath] = fs.readFileSync(file, "utf8").split(/\r?\n/);
      if (port && wsPath) return { port: Number(port), wsPath };
    } catch {
      // not written yet
    }
    if (Date.now() - started > timeoutMs)
      throw new Error("the browser did not open DevTools within 30 s");
    await delay(50);
  }
}

/** A minimal CDP client over one WebSocket, flattened sessions. */
export function cdpClient(socket, { timeoutMs = 60000 } = {}) {
  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  // Once the browser is gone, every waiting and every later call fails, so a
  // browser that dies mid-recording is an error, never a run that just stops.
  let gone = null;
  const goneError = (method) =>
    Object.assign(new Error(`${method}: ${gone}`), { browserGone: true });
  const fail = (why) => {
    if (gone) return;
    gone = why;
    for (const { reject, method } of pending.values())
      reject(goneError(method));
    pending.clear();
    for (const l of listeners) l.fail?.();
  };
  socket.addEventListener("message", (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject, method } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
      else resolve(msg.result ?? {});
    } else if (msg.method) {
      for (const l of listeners) l(msg);
    }
  });
  socket.addEventListener("close", () =>
    fail("the browser closed the connection"),
  );
  return {
    send(method, params = {}, sessionId) {
      if (gone) return Promise.reject(goneError(method));
      const id = nextId++;
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      return new Promise((resolve, reject) => {
        // A command that never answers is an error, not a silent hang.
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(
            new Error(
              `${method}: no answer from the browser in ${timeoutMs / 1000} s`,
            ),
          );
        }, timeoutMs);
        timer.unref?.();
        pending.set(id, {
          resolve: (v) => {
            clearTimeout(timer);
            resolve(v);
          },
          reject: (e) => {
            clearTimeout(timer);
            reject(e);
          },
          method,
        });
      });
    },
    once(method, sessionId) {
      // A wait the caller has not reached yet (it is still awaiting a command
      // that failed first) must not crash the process as an unhandled
      // rejection: whoever awaits it still gets the error.
      const settle = (p) => {
        p.catch(() => {});
        return p;
      };
      if (gone) return settle(Promise.reject(goneError(method)));
      return settle(
        new Promise((resolve, reject) => {
          const l = (msg) => {
            if (msg.method === method && msg.sessionId === sessionId) {
              listeners.delete(l);
              resolve(msg.params);
            }
          };
          l.fail = () => {
            listeners.delete(l);
            reject(goneError(method));
          };
          listeners.add(l);
        }),
      );
    },
    /** Fails every waiting and later call with `why` (the browser exited). */
    abort(why) {
      fail(why);
    },
    close() {
      socket.close();
    },
  };
}

/** Opens the deck in a new tab of a connected browser. Resolves to a tab driver. */
async function openTab(client, { htmlFile, viewport, scale }) {
  // A window of its own per tab: headless Chrome draws no frames for a
  // background tab, so its screenshots would never come back.
  const { targetId } = await client.send("Target.createTarget", {
    url: "about:blank",
    newWindow: true,
  });
  const { sessionId } = await client.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const send = (method, params) => client.send(method, params, sessionId);
  await send("Page.enable");
  await send("Network.enable");
  await send("Network.setBlockedURLs", {
    urls: ["http://*", "https://*", "ws://*", "wss://*", "ftp://*"],
  });
  await send("Emulation.setDeviceMetricsOverride", {
    width: viewport.width / scale,
    height: viewport.height / scale,
    deviceScaleFactor: scale,
    mobile: false,
  });
  // The page skips motion under reduced motion; a recording always animates.
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  const loaded = client.once("Page.loadEventFired", sessionId);
  await send("Page.navigate", { url: pathToFileURL(htmlFile).href });
  await loaded;
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails)
      throw new Error(
        `the deck page threw: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`,
      );
    return r.result?.value;
  };
  const info = await evaluate(
    `(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const w = window.__wrapped;
      if (!w) return null;
      return { slideCount: w.slideCount, durations: [...w.durations] };
    })()`,
  );
  if (!info)
    throw new Error(
      "the page has no window.__wrapped: render it with this skill's render command",
    );
  return {
    info,
    setMode: (mode) =>
      evaluate(`window.__wrapped.setMode(${JSON.stringify(mode)})`),
    hideProgress: () =>
      evaluate(
        `(() => { const b = document.getElementById("bars"); if (b) b.style.visibility = "hidden"; })()`,
      ),
    seek: (i, ms) =>
      evaluate(
        `window.__wrapped.seek(${Number(i)}, ${Number(ms)}).then(() => true)`,
      ),
    async capture() {
      const { data } = await send("Page.captureScreenshot", {
        format: "png",
        optimizeForSpeed: true,
      });
      return Buffer.from(data, "base64");
    },
  };
}

/**
 * Launches the browser and opens the deck file in `tabs` tabs, which record
 * frames side by side (every frame is a pure function of slide and time, so
 * which tab draws it does not matter). Resolves to
 * { info, tabs: [{ seek, capture }], setMode, hideProgress, close }.
 */
export async function openDeck({
  chromePath,
  htmlFile,
  userDataDir,
  viewport,
  scale = 2,
  tabs = 1,
  onChild = () => {},
}) {
  const child = spawn(
    chromePath,
    chromeArgs(userDataDir, {
      isRoot: typeof process.getuid === "function" && process.getuid() === 0,
    }),
    { stdio: ["ignore", "ignore", "pipe"], windowsHide: true },
  );
  const exited = new Promise((resolve) => {
    child.once("exit", resolve);
    child.once("error", resolve);
  });
  // On Ctrl-C: stop at once (the profile is throwaway) and say when it is gone.
  onChild(() => {
    child.kill("SIGKILL");
    return exited;
  });
  // A browser that cannot start (not executable, say) is an error, not a crash.
  child.once("error", (error) => {
    child.spawnError = error;
  });
  let stderr = "";
  child.stderr?.on("data", (d) => {
    stderr = (stderr + d).slice(-4000);
  });
  // Asks the browser to quit, forces it after 5 s, and returns once it is gone,
  // so its temp folder is removed only after it has stopped writing there.
  const closeChild = async () => {
    if (
      child.exitCode !== null ||
      child.signalCode !== null ||
      child.spawnError
    )
      return;
    child.kill();
    const quit = await Promise.race([
      exited.then(() => true),
      delay(5000, false, { ref: false }),
    ]);
    if (quit) return;
    child.kill("SIGKILL");
    await Promise.race([exited, delay(5000, null, { ref: false })]);
  };
  let client;
  try {
    const { port, wsPath } = await waitForDevToolsPort(userDataDir, child);
    const socket = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener(
        "error",
        () => reject(new Error("cannot connect to the browser's DevTools")),
        { once: true },
      );
    });
    client = cdpClient(socket);
    exited.then(() => client.abort("the browser exited"));
    const opened = [];
    for (let k = 0; k < Math.max(1, tabs); k += 1)
      opened.push(await openTab(client, { htmlFile, viewport, scale }));
    const all = (fn) => Promise.all(opened.map(fn));
    return {
      info: opened[0].info,
      tabs: opened,
      setMode: (mode) => all((t) => t.setMode(mode)),
      hideProgress: () => all((t) => t.hideProgress()),
      /** Synchronous stop, for a process that is itself being interrupted. */
      kill() {
        child.kill("SIGKILL");
        return exited;
      },
      async close() {
        try {
          await client.send("Browser.close");
        } catch {
          // already gone
        }
        client.close();
        await closeChild();
      },
    };
  } catch (error) {
    client?.close();
    await closeChild();
    const tail = stderr.trim().split("\n").slice(-3).join("\n");
    throw new Error(`${error.message}${tail ? `\n${tail}` : ""}`);
  }
}
