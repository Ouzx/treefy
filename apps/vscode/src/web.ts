/** Where treefy web serves the app: the local server, on its port. */
export const SERVER = "http://127.0.0.1:8733/";

const attr = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

/** The webview's page: the app treefy web serves, in a frame filling it; nothing else may load there. */
export const webviewHtml = (src: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${attr(new URL(src).origin)}; style-src 'unsafe-inline'"><style>html,body{margin:0;padding:0;height:100%;overflow:hidden}iframe{border:0;width:100%;height:100%}</style></head><body><iframe src="${attr(src)}" title="treefy"></iframe></body></html>`;

/** The desktop app's link to a review: its repo and entry. */
export const deepLink = (repo: string, entry: string) =>
  `treefy://review?repo=${encodeURIComponent(repo)}&entry=${encodeURIComponent(entry)}`;
