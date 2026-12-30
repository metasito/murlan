// The esquery selectors eslint.config.js enforces, declared once.
//
// They live here rather than inline in the config so that tests/ui-rules/spacingLint
// can assert against the string the linter actually runs. A test that restates
// a selector is a copy, and a copy drifts — which is the same silent hole this
// rule exists to close, in a new place.
//
// React Native renders an invalid colour as nothing at all — no warning, no
// fallback, just an invisible element. Every selector here targets a way to
// produce one that neither TypeScript nor a render test catches.

const TOKEN_OBJECTS =
  'Colors|Spacing|Radius|FontSize|Type|Motion|Reading|Scrim|Highlight|Shadow|FeltGradient|FeltGradients|CardBacks|Beaten|LastCard|CardShadow';

// Every edge shorthand React Native accepts, built from the two prefixes and
// the edge suffixes rather than enumerated.
const SPACING_PROPS =
  '(padding|margin)(Top|Bottom|Left|Right|Start|End|Vertical|Horizontal|(Block|Inline)(Start|End)?)?|gap|rowGap|columnGap';
const SCALED_PROPS = `fontSize|borderRadius|${SPACING_PROPS}`;

// `raw`, not `value`: esquery only regex-matches an attribute that is already a
// string, so a numeric `value` matches nothing at all and the rule reports
// green. `-8` parses as a UnaryExpression over the literal, hence the second
// selector — one alone leaves half the scale unguarded.
const BARE_NUMBER = 'Literal[raw=/^[1-9][0-9.]*$/]';
// A divisor or factor is a ratio, not a step: `size / 2` is a circle's radius at any size.
const COMPUTED_VALUE = ':matches(ConditionalExpression, LogicalExpression, BinaryExpression)';
const OFFSET_NUMBER = `${BARE_NUMBER}:not(BinaryExpression[operator=/^[*\/%]$/] > Literal)`;
const SCALED_LITERAL =
  `Property[key.name=/^(${SCALED_PROPS})$/] > ${BARE_NUMBER}, ` +
  `Property[key.name=/^(${SCALED_PROPS})$/] > UnaryExpression > ${BARE_NUMBER}, ` +
  `Property[key.name=/^(${SCALED_PROPS})$/] > ${COMPUTED_VALUE} ${OFFSET_NUMBER}`;

// The single value, not the whole scale: banning bare numbers on these properties
// outright would flag `minWidth: 0` (the flex truncation idiom), a 28pt badge and
// a 120pt text area, none of which belong on a scale. A decorative box that is 44
// for its own reasons takes the named-module-constant escape the design system
// already allows.
const SIZE_PROPS = 'minHeight|minWidth|height|width';
const TOUCH_TARGET_LITERAL = `Property[key.name=/^(${SIZE_PROPS})$/] > Literal[raw="44"]`;
const TOUCH_TARGET_LITERAL_MESSAGE =
  'This is TOUCH_TARGET_MIN written as a bare number, and tests/ui-rules/touchTargets.test.ts reads the token. Import it from @/lib/theme, or — if this box is not a touch target — give it a named module constant that says so.';

// Timing, on the same footing as the other scales. `duration` and `delay` are
// deliberately their own selector rather than another entry in SCALED_PROPS:
// they carry a different message, because the scale they belong to is `Motion`
// and the escape for a value that is not motion at all — a reading budget, a
// deliberately unsynchronised scatter — is a named constant rather than a step.
// Reanimated spells a timing two ways — `withTiming(v, { duration })` and the
// layout-animation builder's `FadeIn.duration(n)` — and a rule that knows only
// the first leaves the second free to drift, which is where `FadeIn.duration(280)`
// survived the migration that swept every object property in the same file.
const TIMING_PROPS = 'duration|delay';
// A particle's `life` is in seconds, so a fraction is a timing too; the `as const` it skips is
// particles.ts's field-index table `P`, where `life` is a slot, not a time.
const BARE_SECONDS = 'Literal[raw=/^([1-9][0-9.]*|0\\.[0-9]*[1-9][0-9]*)$/]';
const PARTICLE_LIFE = 'ObjectExpression:not(TSAsExpression > ObjectExpression) > Property[key.name="life"]';
const TIMING_LITERAL =
  `Property[key.name=/^(${TIMING_PROPS})$/] > ${BARE_NUMBER}, ` +
  `CallExpression[callee.property.name=/^(${TIMING_PROPS})$/] > ${BARE_NUMBER}, ` +
  `${PARTICLE_LIFE} > ${BARE_SECONDS}, ${PARTICLE_LIFE} > CallExpression > ${BARE_SECONDS}`;
const TIMING_LITERAL_MESSAGE =
  'Use a Motion step from @/lib/theme, picked by the role it plays (flash, tap, shift, travel, reveal, dwell). A duration that is not motion — how long something stays readable, a scatter that must not synchronise — takes a named module constant that says so, never a bare number.';

// A JSX prop rather than a style property, so none of the selectors above sees
// it. It is a distance on the same scale as a padding — the reach of a control
// past its own box — and it was written as 4, 8, 10 and 12 across seven screens
// while the rest of the app took it from `Spacing`.
const HIT_SLOP_LITERAL =
  `JSXAttribute[name.name="hitSlop"] > JSXExpressionContainer > ${BARE_NUMBER}`;
const HIT_SLOP_LITERAL_MESSAGE =
  "Use a Spacing token from @/lib/theme: hitSlop is a distance on the same scale as a padding. Note that react-native-web reads hitSlop on nothing but the legacy Touchable, so on web the control's own box is the whole target — if this is the only thing making it reachable, give the box a real size instead.";

const TOKEN_AS_STRING = `Literal[value=/^(${TOKEN_OBJECTS})\\.[A-Za-z0-9_]+$/]`;
const TOKEN_AS_TEMPLATE = `TemplateElement[value.raw=/^(${TOKEN_OBJECTS})\\.[A-Za-z0-9_]+$/]`;

const STRING_TOKEN_MESSAGE =
  'This is a design token written as a string, so it resolves to no colour at all. Drop the quotes and reference the token directly.';
const SCALED_LITERAL_MESSAGE =
  'Use a FontSize, Radius or Spacing token. A one-off that fits no step may be a named module constant, but not a bare number in a style object.';

const TYPE_KEY = ':matches(Property[key.name=/^(fontFamily|letterSpacing)$/], Property[key.value=/^(fontFamily|letterSpacing)$/])';
const TYPE_VALUE = ':matches(Literal, TemplateLiteral, UnaryExpression[argument.type="Literal"])';
const TYPE_LITERAL = `${TYPE_KEY} > ${TYPE_VALUE}, ${TYPE_KEY} > ConditionalExpression > ${TYPE_VALUE}`;
const TYPE_LITERAL_MESSAGE =
  'Use Font and Tracking from @/lib/theme (Tracking.caps is a share of the font size). A face or a tracking written out is one the type scale cannot see, and so is a named constant holding one: derive it from Tracking.';

const NOTICE_PAINT_PROPS = '/^(backgroundColor|border\\w*(Color|Width|Radius)|shadow\\w*|elevation|boxShadow)$/';
const NOTICE_PAINT =
  `Property[key.name=${NOTICE_PAINT_PROPS}], Property[key.value=${NOTICE_PAINT_PROPS}], ` +
  'JSXOpeningElement[name.name="LinearGradient"], ' +
  'CallExpression[callee.name=/^make(Layered)?Shadow$/]';
const NOTICE_PAINT_MESSAGE =
  'components/table/notices/ lays out only: a fill, edge, radius or shadow is painted by TableNotice (components/table/TableNotice.tsx), from the notice palette.';
const NOTICE_PAINT_IMPORTS = ['Scrim', 'Shadow', 'Radius', 'NoticePalette', 'makeShadow', 'makeLayeredShadow'];

module.exports = {
  NOTICE_PAINT,
  NOTICE_PAINT_MESSAGE,
  NOTICE_PAINT_IMPORTS,
  SCALED_LITERAL,
  TIMING_LITERAL,
  TIMING_LITERAL_MESSAGE,
  TOUCH_TARGET_LITERAL,
  TOUCH_TARGET_LITERAL_MESSAGE,
  HIT_SLOP_LITERAL,
  HIT_SLOP_LITERAL_MESSAGE,
  TOKEN_AS_STRING,
  TOKEN_AS_TEMPLATE,
  STRING_TOKEN_MESSAGE,
  SCALED_LITERAL_MESSAGE,
  TYPE_LITERAL,
  TYPE_LITERAL_MESSAGE,
};
