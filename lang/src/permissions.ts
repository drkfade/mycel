import type { Grants, RunPolicy, Switch } from "./environments";

export function narrowingFlags(policy: RunPolicy): string[] {
  const flags = Object.keys(policy.disabled).map((key) => `--${key}=false`);
  if (policy.readOnly) flags.push("--files=read");
  return flags;
}

export function permissionHint(policy: RunPolicy, kind: Switch, key: keyof Grants, value: string | number | boolean): string {
  const name = policy.kind === "plain" ? "plain run" : policy.kind;
  const narrowing = policy.disabled[kind] ? `--${kind}=false` : key === "write" && policy.readOnly ? "--files=read" : undefined;
  if (narrowing)
    return `E0702: this ${name} blocks ${kind} access; remove ${narrowing}${policy.kind === "isv" ? " (env.json limits still apply)" : ""}`;
  const grant = typeof value === "boolean" ? value : [value];
  return `E0701: this isv blocks ${kind} access; add ${JSON.stringify(key)}: ${JSON.stringify(grant)} under "allow" in ${policy.config}`;
}
