import { VIEWS } from "../../shared/from";
import { tip } from "../../shared/Tip";
import { route } from "../../store";
import { zen } from "./zen";

/** The pages by their names; a drawn tree's has no bars, so no tab either. */
const PAGES = { ...VIEWS, draw: "", time: "Timesheet" };

/**
 * Zen's own tab at the top's middle, there in zen alone (ADR-170): the page's name, which the tabs would say, and under the pointer or
 * the keys what a press of it does. It lies in the slim bar that's left of the two, so over nothing.
 */
export function ZenTab() {
  const on = PAGES[route.value.view];
  return (
    <button
      type="button"
      class="zentab"
      inert={!zen.value}
      onClick={() => (zen.value = false)}
      {...tip("The top bar and the tabs back", "zen")}
      aria-label={`${on}: leave zen`}
    >
      <span>Leave zen</span>
      <b>{on}</b>
    </button>
  );
}
