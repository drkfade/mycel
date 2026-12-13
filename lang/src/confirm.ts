// The one y/n (and numbered-pick) helper. Every Mycel confirmation menu goes through here so that
// `--dangerously-skip-confirmation` / `-dsc` can remove ALL of them in one place, and so that a run with no terminal
// (CI, a pipe) can never hang waiting for an answer nobody can type.
import * as readline from "readline";

export interface Prompter {
  /** true when a person can answer (stdin is a terminal) */
  interactive: boolean;
  /** show a question and return the typed line, or null at end of input */
  ask(question: string): Promise<string | null>;
  say(line: string): void;
}

export type YesNo = "yes" | "no" | "unavailable";
export type Pick = number | "skip" | "unavailable";

/** Terminal prompter: prompts go to stderr so a program's stdout stays clean in pipes. */
export function terminalPrompter(): Prompter {
  return {
    interactive: !!process.stdin.isTTY,
    say: (line) => console.error(line),
    ask: (question) => new Promise((resolve) => {
      const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
      let done = false;
      rl.once("close", () => { if (!done) resolve(null); });
      rl.question(question, (answer) => { done = true; rl.close(); resolve(answer); });
    }),
  };
}

export const SKIP_WARNING = "warning: --dangerously-skip-confirmation is on: every confirmation menu is answered yes (the first candidate is picked), nothing will ask you.";

export class Confirmer {
  private warned = false;
  constructor(readonly io: Prompter, readonly skipAll = false) {}

  /** Print the skip warning once (call before the first question). */
  warnIfSkipping(): void {
    if (this.skipAll && !this.warned) { this.warned = true; this.io.say(SKIP_WARNING); }
  }

  /** `Apply "x"? [y/N]` — default No. "unavailable" = nobody can answer (no terminal and no -dsc). */
  async yesNo(question: string): Promise<YesNo> {
    if (this.skipAll) { this.warnIfSkipping(); return "yes"; }
    if (!this.io.interactive) return "unavailable";
    const answer = await this.io.ask(`${question} [y/N] `);
    return answer !== null && /^y(?:es)?$/i.test(answer.trim()) ? "yes" : "no";
  }

  /** Numbered pick of one candidate, plus "skip" (the default). Index 0 is the first candidate. */
  async pick(question: string, options: string[]): Promise<Pick> {
    if (this.skipAll) { this.warnIfSkipping(); return 0; }
    if (!this.io.interactive) return "unavailable";
    this.io.say(question);
    options.forEach((o, i) => this.io.say(`  ${i + 1}) ${o}`));
    this.io.say(`  s) skip`);
    const answer = (await this.io.ask(`pick 1-${options.length}, or s to skip [s] `))?.trim() ?? "";
    const n = Number(answer);
    return Number.isInteger(n) && n >= 1 && n <= options.length ? n - 1 : "skip";
  }
}
