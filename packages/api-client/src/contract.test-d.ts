import { describe, expectTypeOf, it } from "vitest";

import type {
  ApiClient,
  InferRequestType,
  InferResponseType,
} from "./index.ts";

/** Compile-time contract: if the API's routes change shape, this file stops typechecking. */
describe("api client contract", () => {
  it("types responses from the API's schemas", () => {
    type Events = InferResponseType<
      ApiClient["api"]["admin"]["stats"]["events"]["$get"],
      200
    >;

    expectTypeOf<Events["events"][number]["name"]>().toEqualTypeOf<
      "download" | "repo" | "copy_command" | "preview_open"
    >();
  });

  it("types request bodies", () => {
    type Beacon = InferRequestType<ApiClient["api"]["track"]["$post"]>["json"];

    expectTypeOf<Beacon>().toHaveProperty("path");
    expectTypeOf<Beacon["type"]>().toEqualTypeOf<
      "pageview" | "vital" | "event"
    >();
  });
});
