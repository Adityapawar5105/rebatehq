// The open Playground (blueprint section 22, item 44). Files ending in .try.tsx are routes only in the static Playground
// build (PLAYGROUND_BUILD=1, see next.config.ts); the app's own build ignores them.
import { PlaygroundPage } from "@/components/local/PlaygroundPage";

export default function Playground() {
  return <PlaygroundPage/>;
}
