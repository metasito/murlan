import { useRef, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { mountedDecks, subscribeDecks, type DeckElement, type DeckRequest } from "./deckStore";

function Deck({ Tag, uri, context, ready, failed }: DeckRequest) {
  const element = useRef<DeckElement>(null);
  return <Tag ref={element} source={uri} context={context} preload="auto" loop onLoad={() => ready(element.current!)} onError={failed} />;
}

/** Mounted once, at the root: without it no loop opens on iOS or Android. The web engine lists none. */
export function MusicHost() {
  const decks = useSyncExternalStore(subscribeDecks, mountedDecks, mountedDecks);
  return (
    <View style={styles.hidden}>
      {decks.map((d) => (
        <Deck {...d} key={d.key} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ hidden: { position: "absolute", width: 0, height: 0, overflow: "hidden" } });
