/**
 * Class names for the injected card.
 *
 * These used to be string literals duplicated between content.js and
 * styles.css with nothing tying them together — renaming one silently unstyled
 * the other. Now the JS side has one source, and because card.css is bundled as
 * a string in the same file, a development build can actually check that every
 * name here has a rule (see card.js).
 *
 * Variant state lives on data attributes rather than modifier classes, so there
 * is one name per element instead of one per element per state.
 */

export const CLASS = Object.freeze({
  card: 'cm-card',
  spine: 'cm-card__spine',
  main: 'cm-card__main',

  result: 'cm-result',
  resultFrom: 'cm-result__from',
  resultArrow: 'cm-result__arrow',
  resultTo: 'cm-result__to',

  meta: 'cm-meta',
  metaRate: 'cm-meta__rate',
  metaAge: 'cm-meta__age',

  note: 'cm-note',
  skeleton: 'cm-skeleton',

  error: 'cm-error',
  errorText: 'cm-error__text',

  actions: 'cm-actions',
  select: 'cm-select',
  button: 'cm-button',
  close: 'cm-close',

  live: 'cm-live',
  srOnly: 'cm-sr-only'
});
