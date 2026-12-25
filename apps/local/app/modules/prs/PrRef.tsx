import { PrRefs } from "../../shared/PrMark";
import { isWorkspace } from "../../shared/prs";
import type { Pr } from "../../types";
import { CheckDot } from "./Prs";

/**
 * A PR small, in a list or beside others: how its merging stands, its number, its repo's name before it in a workspace; its checks' dot
 * while they fail or run, as passing ones ask for nothing; `state`, its state said where that's another than open.
 */
export const PrRef = ({ p, state }: { p: Pr; state: boolean }) => (
  <>
    <PrRefs prs={[p]} named={isWorkspace()} size={13} />
    {(p.state === "open" || p.state === "draft") &&
      p.checks?.state !== "pass" && <CheckDot c={p.checks} />}
    {state && p.state !== "open" && <i>{p.state}</i>}
  </>
);
