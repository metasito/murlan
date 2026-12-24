import React, { type ReactNode } from "react";
import { Image, type ImageProps } from "react-native";
import { usePicture, type PictureSource } from "@/lib/pictures";

/** A picture of the menu's: one that did not come is asked for again, and until it is there `instead` stands in its place. */
export function Picture({ source, instead, onLoad, ...rest }: Omit<ImageProps, "source" | "onError"> & { source: PictureSource; instead?: ReactNode }) {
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
