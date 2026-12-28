import { createContext, useContext, useEffect, useId, useState } from "react";
import { Platform, StyleSheet, Text } from "react-native";
import type { AccessibilityProps, AccessibilityRole, AccessibilityState } from "react-native";

// react-native-web 0.21's forwarded-prop allow-list
// (modules/forwardedProps/index.js) carries no `accessibilityState`, no
// `accessibilityHint`, no `accessibilityElementsHidden` and no
// `importantForAccessibility`. A control that declares any of those reaches
// the DOM with none of it, so every helper here emits the `aria-*` twin
// alongside the React Native prop.
const isWeb = Platform.OS === "web";

/** Roles whose selectedness is `aria-selected` (ARIA 1.2 allows it nowhere else). */
const SELECTABLE_ROLES = new Set<AccessibilityRole>(["tab", "menuitem"]);
/** Roles whose selectedness is `aria-checked`. */
const CHECKABLE_ROLES = new Set<AccessibilityRole>(["radio", "checkbox", "switch"]);

type StateProps = AccessibilityState & { role?: AccessibilityRole };

/** Accessibility state for a control, on both React Native and the DOM. */
export function a11yState({ role, ...state }: StateProps): AccessibilityProps {
  const props: AccessibilityProps = role ? { accessibilityState: state, accessibilityRole: role } : { accessibilityState: state };
  if (!isWeb) return props;

  const web = props as Record<string, unknown>;
  if (state.disabled !== undefined) web["aria-disabled"] = state.disabled;
  if (state.busy !== undefined) web["aria-busy"] = state.busy;
  if (state.expanded !== undefined) web["aria-expanded"] = state.expanded;
  if (state.checked !== undefined) web["aria-checked"] = state.checked;
  // A role-less node has the implicit role `generic`, which takes no state at
  // all; anything set on it is invalid rather than merely unheard.
  if (state.selected !== undefined && role) {
    if (CHECKABLE_ROLES.has(role)) web["aria-checked"] = state.selected;
    else if (SELECTABLE_ROLES.has(role)) web["aria-selected"] = state.selected;
    // Everything else is a toggle button, and pressed is what a button carries.
    else web["accessibilityPressed"] = state.selected;
  }
  return props;
}

/**
 * A continuous control's current position, on both React Native and the DOM.
 *
 * `min`, `max` and `now` must be whole numbers. That is Fabric's constraint
 * rather than any control's: it declares them `int`
 * (ReactCommon/react/renderer/components/view/AccessibilityPrimitives.h:127)
 * and converts them in C++ while mounting the view. A control whose position
 * is a fraction reports it over a wider range — percent, say — rather than
 * rounding against a narrow one, which would collapse it to three values.
 * `tests/native/setup.ts` is what enforces this.
 */
export function a11yValue(v: {
  min: number;
  max: number;
  now: number;
  text: string;
}): AccessibilityProps {
  const props: AccessibilityProps = { accessibilityValue: v };
  if (!isWeb) return props;

  const web = props as Record<string, unknown>;
  web["aria-valuemin"] = v.min;
  web["aria-valuemax"] = v.max;
  web["aria-valuenow"] = v.now;
  web["aria-valuetext"] = v.text;
  return props;
}

/**
 * Names a layer as a dialog. Web only, and deliberately without `aria-modal`:
 * that marks everything outside the dialog inert to assistive technology, and
 * a layer whose own close control sits outside its box would go with it.
 */
export function a11yDialog(label: string): AccessibilityProps {
  if (!isWeb) return {};
  return { role: "dialog", "aria-label": label } as AccessibilityProps;
}

/** Names a row of controls that one tab stop reaches and the arrow keys walk. Web only: a phone has no Tab. */
export function a11yToolbar(label: string): AccessibilityProps {
  if (!isWeb) return {};
  return { role: "toolbar", "aria-label": label, "aria-orientation": "horizontal" } as AccessibilityProps;
}

/** The keys that stand in for a control, told to a screen reader on the web. */
export function a11yShortcuts(keys: string): AccessibilityProps {
  return isWeb ? ({ "aria-keyshortcuts": keys } as AccessibilityProps) : {};
}

/** Whether Tab stops on a control one of whose siblings holds the stop; undefined leaves it to react-native-web. */
export function a11yTabStop(stop: boolean | undefined): AccessibilityProps {
  return isWeb && stop !== undefined ? ({ tabIndex: stop ? 0 : -1 } as AccessibilityProps) : {};
}

/**
 * Names a container and makes it one node on both platforms. Its contents are
 * hidden at the call site, which `tests/ui-rules/a11yOneNode.test.ts` enforces.
 *
 * `accessible` is what makes a View an accessibility element on iOS, and
 * react-native-web forwards it nowhere — the label would land on a role-less
 * `<div>`, whose role is `generic` and for which a name is prohibited. The web
 * half is the role, which is why this is not two props at the call site. Not
 * `accessibilityRole`: React Native's role union has no `group`, and its
 * nearest, `summary`, reaches the DOM as the landmark `region`.
 */
export function a11yGroup(label: string): AccessibilityProps {
  const props: AccessibilityProps = { accessible: true, accessibilityLabel: label };
  return isWeb ? { ...props, role: "group" } : props;
}

const ARROW_STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

function rove(e: React.KeyboardEvent<HTMLElement>) {
  const item = e.currentTarget;
  const step = ARROW_STEPS[e.key];
  if (step === undefined && e.key !== " ") return;
  e.preventDefault();
  if (step === undefined) {
    item.click();
    return;
  }
  const role = item.getAttribute("role");
  const set = Array.from(item.parentElement?.children ?? []).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.getAttribute("role") === role && el.getAttribute("aria-disabled") !== "true"
  );
  const next = set[(set.indexOf(item) + step + set.length) % set.length];
  next?.focus();
  next?.click();
}

/**
 * The keyboard half of a set where one item is chosen (radios, tabs), for each of its items, which
 * share one parent. The set is one tab stop, the item `stop` is true on; arrows move the choice and
 * Space takes it. react-native-web's Pressable answers Space on a button alone. A phone needs none of it.
 */
export function a11yRoving(stop: boolean): object {
  return isWeb ? { tabIndex: stop ? 0 : -1, onKeyDown: rove } : {};
}

/** Marks a field whose value was refused. Web only: React Native has no counterpart. */
export function a11yInvalid(invalid: boolean): object {
  return isWeb && invalid ? { "aria-invalid": true } : {};
}

/** Hides a decorative subtree from assistive technology on both platforms. */
export function a11yHidden(hidden = true): AccessibilityProps {
  return {
    accessibilityElementsHidden: hidden,
    importantForAccessibility: hidden ? "no-hide-descendants" : "auto",
    "aria-hidden": hidden || undefined,
  };
}

/**
 * Puts a subtree behind a veil: rendered, but reachable by nobody.
 *
 * `inert` withdraws focus as well as the accessibility tree, so the DOM never
 * holds a focusable element inside an `aria-hidden` region — the one
 * arrangement ARIA has no answer for. It reaches the DOM through
 * react-native-web's forwarded props; React Native has none, hence the pair
 * above. Not `a11yHidden`, which dresses decorative children of controls,
 * where withdrawing hit-testing would take the control with it.
 */
export function a11yVeiled(veiled: boolean): AccessibilityProps {
  const props = a11yHidden(veiled);
  if (isWeb) (props as Record<string, unknown>).inert = veiled || undefined;
  return props;
}

const VeilContext = createContext(false);

/**
 * Tells the live regions inside a veiled subtree that they are withdrawn, which
 * nothing in the accessibility props themselves can: they hide descendants the
 * platform never reports back down the tree. Renders no view, so it costs the
 * layout nothing. `veil` is the object being spread onto the subtree's own
 * element, so the condition stays written once.
 */
export function A11yVeil({
  veil,
  children,
}: {
  veil: AccessibilityProps;
  children: React.ReactNode;
}) {
  const above = useContext(VeilContext);
  return (
    <VeilContext.Provider value={above || veil.accessibilityElementsHidden === true}>
      {children}
    </VeilContext.Provider>
  );
}

/**
 * A control's hint. `props` goes on the control, `node` beside it — the DOM
 * carries a description only by reference, so the text has to exist somewhere.
 * react-native-web's `Switch` spreads unknown props onto its wrapper rather
 * than the focusable input, so there the hint reaches native only.
 */
export function useA11yHint(hint: string | undefined): {
  props: AccessibilityProps;
  node: React.ReactNode;
} {
  const id = useId();
  if (!hint) return { props: {}, node: null };
  const props: AccessibilityProps = { accessibilityHint: hint };
  if (isWeb) (props as Record<string, unknown>)["aria-describedby"] = id;
  return {
    props,
    node: isWeb ? (
      // Hidden and still announced: a node named directly by `aria-describedby`
      // is used for the description even when hidden, and half these hints
      // render inside the control they describe, where a reachable node is a
      // second stop.
      <Text nativeID={id} aria-hidden style={styles.srOnly}>
        {hint}
      </Text>
    ) : null,
  };
}

/** A page's name for a reader alone, where a sighted player has it from the page itself. */
export function A11yHeading({ children }: { children: string }) {
  return <Text accessibilityRole="header" style={styles.srOnly}>{children}</Text>;
}

/** What a keyboard can land on, as react-native-web renders this app. */
const FOCUSABLE = 'a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])';
/** A react-native-web `Modal`, which brings a focus trap of its own. */
const MODAL_DIALOG = '[role="dialog"][aria-modal="true"]';

/**
 * Keeps Tab inside the subtrees carrying `testIDs` for as long as the caller
 * is mounted. React Native's `Modal` buys this on web for free
 * (exports/Modal/ModalFocusTrap.js); a layer that deliberately is not one has
 * to carry it itself. A phone has no Tab key, so there is nothing to trap.
 */
export function useFocusTrap(testIDs: string[]) {
  const within = testIDs.map((id) => `[data-testid="${id}"]`).join(",");
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      // A Modal that opened over the trapped layer traps focus itself, and two
      // traps on one keypress drag focus back under the dialog on top.
      const above = Array.from(document.querySelectorAll(MODAL_DIALOG));
      if (above.some((el) => el.closest(within) === null)) return;
      const stops = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.closest(within) !== null && !el.hasAttribute("disabled")
      );
      if (stops.length === 0) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      // Focus outside the trap stands before the first stop, so Tab enters at
      // the top of the order and Shift+Tab at the bottom.
      const next =
        at === -1
          ? e.shiftKey
            ? stops.length - 1
            : 0
          : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      e.preventDefault();
      stops[next]?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [within]);
}

/** An `A11yStatus` for what comes with its words in it: the region stands empty for a task first, for one that mounts already saying something announces nothing. */
export function A11yArriving({ label, ...status }: React.ComponentProps<typeof A11yStatus>) {
  const [said, setSaid] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setSaid(label), 0);
    return () => clearTimeout(id);
  }, [label]);
  return <A11yStatus {...status} label={said} />;
}

/**
 * A live status sentence for a container that cannot be `accessible` itself
 * without collapsing its controls into one unreachable leaf. Its *text* names
 * it, which a bare `aria-label` on a role-less `<div>` does not: that role is
 * `generic`, for which a name is prohibited.
 */
export function A11yStatus({
  label,
  veiled = false,
  role = "text",
  live = "polite",
  nonce,
  testID,
}: {
  label: string;
  veiled?: boolean;
  testID?: string;
  /** A new value re-arms the region, so the same sentence arriving again is announced again. */
  nonce?: number;
  /** `alert` for a layer that arrives unbidden rather than a running commentary. */
  role?: "text" | "alert";
  /** Whether it waits for a pause. Separate from `role`, because `alert`'s
   *  implicit assertiveness is not always what a layer wants. `off` is text to be read when
   *  it is found, and never announced. */
  live?: "polite" | "assertive" | "off";
}) {
  const veiledAbove = useContext(VeilContext);
  const hidden = veiled || veiledAbove;
  const [armed, setArmed] = useState(!hidden);
  const [veilSeen, setVeilSeen] = useState(hidden);
  const [nonceSeen, setNonceSeen] = useState(nonce);
  if (veilSeen !== hidden || nonceSeen !== nonce) {
    setVeilSeen(hidden);
    setNonceSeen(nonce);
    setArmed(false);
  }
  useEffect(() => {
    if (hidden) return;
    // A region re-exposed with its text already in it announces nothing, so the
    // empty frame has to reach the platform on its own before the sentence
    // does. A task rather than React's next commit: the same one can carry both.
    const id = setTimeout(() => setArmed(true), 0);
    return () => clearTimeout(id);
  }, [hidden, nonce]);
  const spoken = hidden || !armed ? "" : label;

  return (
    <Text
      testID={testID}
      accessible
      accessibilityRole={role}
      accessibilityLabel={spoken}
      {...(isWeb
        ? // `text` is one of the roles react-native-web maps to nothing, which
          // would leave the sentence on a role-less node — `generic`, for which
          // a name is prohibited. `status` is the live region's own role.
          { role: role === "alert" ? "alert" : "status", "aria-live": live }
        : { accessibilityLiveRegion: live === "off" ? "none" : live })}
      {...a11yVeiled(veiled)}
      style={styles.srOnly}
    >
      {spoken}
    </Text>
  );
}

// One pixel, out of flow, all but transparent. iOS drops a view with alpha 0
// from the accessibility hierarchy exactly as it drops `display: none`, so the
// opacity has to stay above zero for the node to exist at all.
const SR_ONLY_SIZE = 1;
const SR_ONLY_OPACITY = 0.01;

const styles = StyleSheet.create({
  srOnly: {
    position: "absolute",
    width: SR_ONLY_SIZE,
    height: SR_ONLY_SIZE,
    overflow: "hidden",
    opacity: SR_ONLY_OPACITY,
  },
});
