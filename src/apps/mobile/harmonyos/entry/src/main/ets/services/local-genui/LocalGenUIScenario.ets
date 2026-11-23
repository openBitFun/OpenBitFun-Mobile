/** Scenario selection is deliberately small and data-only so it can run before
 * the OpenUI generation turn without depending on the renderer. */
export const LOCAL_GENUI_SCENARIOS: string[] = ['none', 'general', 'tracker', 'planner', 'game', 'learning'];

export interface LocalGenUIScenarioSelection {
  scenario: string;
  warning: string;
}

export function normalizeLocalGenUIScenario(value: string): string {
  const normalized = value.trim().toLowerCase();
  return LOCAL_GENUI_SCENARIOS.indexOf(normalized) >= 0 ? normalized : 'general';
}

export function parseLocalGenUIScenario(raw: string): LocalGenUIScenarioSelection {
  if (raw.trim().length === 0) {
    return { scenario: 'general', warning: 'scenario selector returned no arguments' };
  }
  try {
    const value = JSON.parse(raw) as Record<string, Object>;
    const candidate = value['scenario'];
    if (typeof candidate !== 'string') {
      return { scenario: 'general', warning: 'scenario selector did not return a scenario' };
    }
    const scenario = normalizeLocalGenUIScenario(candidate as string);
    return {
      scenario,
      warning: scenario === 'general' && (candidate as string).trim().toLowerCase() !== 'general'
        ? `unknown scenario ${candidate as string}` : ''
    };
  } catch (_err) {
    return { scenario: 'general', warning: 'scenario selector returned invalid JSON' };
  }
}
