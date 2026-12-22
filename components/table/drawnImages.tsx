// Who frees an image the felt's canvas draws. Skia commits a canvas's children in a React root of its own, a task or
// more after the page's commit, and until then draws the tree before: an image the page has dropped may still be in it.
import { useEffect, useLayoutEffect, useState } from "react";
import type { SkImage } from "@shopify/react-native-skia";
import { DISPOSE_PATHS, disposeAfterReactions } from "./skiaDispose";

type Tree = readonly SkImage[];

const dispose = (image: SkImage) => (DISPOSE_PATHS ? disposeAfterReactions(() => image.dispose()) : image.dispose());

class DrawnImages {
  /** The tree Skia draws, then those handed to it since, by the images each holds. */
  private trees: Tree[] = [];
  private dropped = new Set<SkImage>();

  /** Disposes `image` once no tree the canvas draws or may yet draw holds it. */
  free = (image: SkImage) => {
    this.dropped.add(image);
    this.sweep();
  };

  hand(tree: Tree) {
    this.trees.push(tree);
  }

  committed = (tree: Tree) => {
    this.trees.splice(0, Math.max(0, this.trees.lastIndexOf(tree)));
    this.sweep();
  };

  /** The canvas has gone, and its mapper's stop is queued. */
  release() {
    this.trees = [];
    this.sweep();
  }

  private sweep() {
    for (const image of this.dropped) {
      if (this.trees.some((tree) => tree.includes(image))) continue;
      this.dropped.delete(image);
      dispose(image);
    }
  }
}

/** What frees the images one canvas draws, for as long as the caller is mounted. */
export function useDrawnImages(): DrawnImages {
  const [images] = useState(() => new DrawnImages());
  useEffect(() => () => images.release(), [images]);
  return images;
}

/** Hands the canvas `tree`, every image its children draw and a new array when one changes; the element returned goes inside the canvas. */
export function useTree(images: DrawnImages, tree: Tree) {
  useLayoutEffect(() => images.hand(tree), [images, tree]);
  return <Committed tree={tree} onCommit={images.committed} />;
}

/** Its effect runs in Skia's root, behind the stop of what the last tree drew. */
function Committed({ tree, onCommit }: { tree: Tree; onCommit: (tree: Tree) => void }) {
  useEffect(() => onCommit(tree), [tree, onCommit]);
  return null;
}
