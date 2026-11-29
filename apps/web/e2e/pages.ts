/** Public pages and the admin sign-in, as served by the local build. */
export const pages = [
  { name: "landing page", path: "/" },
  { name: "license", path: "/license" },
  { name: "404", path: "/this-page-does-not-exist" },
  { name: "admin sign-in", path: "/admin" },
] as const;
