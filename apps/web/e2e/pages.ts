/** Public pages and the admin sign-in, as served by the local build. */
export const pages = [
  { name: "home", path: "/" },
  { name: "blog index", path: "/blog" },
  { name: "blog post", path: "/blog/edge-first-architecture" },
  { name: "contact", path: "/contact" },
  { name: "portfolio", path: "/portfolio" },
  { name: "404", path: "/this-page-does-not-exist" },
  { name: "admin sign-in", path: "/admin" },
] as const;
