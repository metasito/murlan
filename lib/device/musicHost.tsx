import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { mountedDecks, subscribeDecks, type DeckElement, type DeckRequest } from "./deckStore";

/** Only a child of the tag can read the length it loaded. */
function Loaded({ useTag, report }: { useTag: DeckRequest["useTag"]; report(seconds: number): void }) {
  const { duration } = useTag();
  useEffect(() => report(duration), [duration, report]);
  return null;
}

function Deck({ Tag, useTag, uri, context, ready, failed }: DeckRequest) {
  const element = useRef<DeckElement>(null);
  const [loaded, setLoaded] = useState(false);
  const report = useCallback((seconds: number) => ready(element.current!, seconds), [ready]);
  return (
    <Tag ref={element} source={uri} context={context} preload="auto" loop onLoad={() => setLoaded(true)} onError={failed}>
      {loaded && <Loaded useTag={useTag} report={report} />}
    </Tag>
  );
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
