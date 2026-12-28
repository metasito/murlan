import React, { type ReactNode } from "react";
import { Image, StyleSheet, type ImageProps } from "react-native";
import { usePicture, type PictureSource } from "@/lib/pictures";
import { useSharpest } from "@/lib/sharp";

/** A picture of the menu's: one that did not come is asked for again, and until it is there `instead` stands in its place. */
export function Picture({ source: of, w, instead, onLoad, ...rest }: Omit<ImageProps, "source" | "onError"> & { source: PictureSource; /** How wide it is drawn, where its style gives no number. */ w?: number; instead?: ReactNode }) {
  const { width } = StyleSheet.flatten(rest.style) ?? {};
  const source = useSharpest(of, w ?? (typeof width === "number" ? width : 0));
  const { asked, missing, onError, onLoad: came } = usePicture(source);
  return (
    <>
      {missing && instead}
      <Image
        key={asked}
        source={source}
        resizeMode="stretch"
        fadeDuration={0}
        onError={onError}
        onLoad={
          came || onLoad
            ? (event) => {
                came?.();
                onLoad?.(event);
              }
            : undefined
        }
        {...rest}
      />
    </>
  );
}
