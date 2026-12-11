import { LocalGenUIVerificationCheck } from './LocalGenUIModels';

/**
 * Source-level checks for the first durable mini-app scenario. These checks
 * intentionally inspect only the generated program, never user state.
 */
export function evaluateLocalScenarioSemantics(scenario: string, source: string): LocalGenUIVerificationCheck {
  if (scenario !== 'tracker') {
    return { name: 'scenario-semantics', result: 'passed', detail: 'no scenario-specific rules' };
  }
  const required: string[] = [
    '$entries',
    '@Today()',
    '@Append(',
    'sample',
    '@Filter(',
    'Chart'
  ];
  const missing = required.filter((token: string): boolean => source.indexOf(token) < 0);
  if (missing.length > 0) {
    return {
      name: 'scenario-semantics',
      result: 'failed',
      detail: `tracker source is missing ${missing.join(', ')}`
    };
  }
  return {
    name: 'scenario-semantics',
    result: 'passed',
    detail: 'tracker records, date, sample marker, filtering and trend summary are declared'
  };
}
