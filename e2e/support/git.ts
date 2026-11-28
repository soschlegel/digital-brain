/**
 * git-Client für E2E-Specs: eigene, leere Konfiguration (kein Credential-
 * Helper, keine Nutzer-Einstellungen) in einem temporären Arbeitsordner.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect } from "@playwright/test";

export function gitWorkspace(prefix: string) {
  const work = mkdtempSync(path.join(tmpdir(), prefix));
  const home = path.join(work, "home");
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = E2E\n\temail = e2e@example.invalid\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n");
  const env = {
    PATH: process.env.PATH,
    Path: process.env.Path,
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    HOME: home,
    USERPROFILE: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig"),
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
  } as unknown as NodeJS.ProcessEnv;

  function git(args: string[], cwd = work): Promise<{ code: number | null; out: string; err: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn("git", args, { cwd, env });
      let out = "";
      let err = "";
      child.stdout.on("data", (d: Buffer) => (out += d.toString()));
      child.stderr.on("data", (d: Buffer) => (err += d.toString()));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, out, err }));
    });
  }

  async function gitOk(args: string[], cwd = work) {
    const r = await git(args, cwd);
    expect(r.code, `git ${args.join(" ")}\n${r.err}`).toBe(0);
    return r;
  }

  function write(dir: string, file: string, content: string | Buffer) {
    const p = path.join(dir, file);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, content);
  }

  return { work, git, gitOk, write, cleanup: () => rmSync(work, { recursive: true, force: true }) };
}
