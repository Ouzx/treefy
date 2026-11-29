/** What a reader did to one tree block, kept in `$.state` for the session. */
export type View = {
  /** Lines closed by hand, by id: every line starts open. */
  flip: string[];
  /** The line marked as where you are reading, by id. */
  at?: string;
  /** Only the lines with this marker show, and the lines above them. */
  marker?: string;
  /** The text view, for a tree too long to draw whole: the source as written. */
  text?: boolean;
};

declare module "claude-code" {
  interface PluginState {
    treefy: {
      views: StateFamily<View>;
    };
  }
}
