import { afterAll } from "vitest";

import { clean } from "./fixture";

// Each package's Vitest setup file: the fixture repos a test file made are removed after it
afterAll(clean);
