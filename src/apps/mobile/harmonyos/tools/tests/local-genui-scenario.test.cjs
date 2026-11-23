const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.join(__dirname, '../../../../../..');
function load(name) {
  const source = fs.readFileSync(path.join(__dirname, '../../entry/src/main/ets/services/local-genui', `${name}.ets`), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(() => ({}), exports);
  return exports;
}

test('scenario selector normalizes supported packs and falls back safely', () => {
  const { normalizeLocalGenUIScenario, parseLocalGenUIScenario } = load('LocalGenUIScenario');
  assert.equal(normalizeLocalGenUIScenario('TRACKER'), 'tracker');
  assert.equal(normalizeLocalGenUIScenario('none'), 'none');
  assert.deepEqual(parseLocalGenUIScenario('{"scenario":"planner"}'), { scenario: 'planner', warning: '' });
  assert.equal(parseLocalGenUIScenario('{"scenario":"unknown"}').scenario, 'general');
  assert.equal(parseLocalGenUIScenario('broken').scenario, 'general');
});

test('generated Harmony contract exposes a narrow scenario selector', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(root, 'src/apps/mobile/harmonyos/entry/src/main/resources/rawfile/genui/scenario-tool-schema.json'), 'utf8'));
  assert.equal(schema.name, 'selectScenario');
  assert.deepEqual(schema.input_schema.required, ['scenario']);
  assert.deepEqual(schema.input_schema.properties.scenario.enum, ['none', 'general', 'tracker', 'planner', 'game', 'learning']);
  const packs = JSON.parse(fs.readFileSync(path.join(root, 'src/apps/mobile/harmonyos/entry/src/main/resources/rawfile/genui/scenario-packs.json'), 'utf8'));
  assert.match(packs.tracker, /sample: true/);
  assert.match(packs.tracker, /Chart/);
  assert.match(packs.game, /HtmlView/);
  const selectionPrompt = fs.readFileSync(path.join(root, 'src/apps/mobile/harmonyos/entry/src/main/resources/rawfile/genui/scenario-selection-prompt.txt'), 'utf8');
  assert.ok(selectionPrompt.length < 1000, 'routing must not resend the full component prompt');
});

test('tracker semantic checks enforce durable record primitives', () => {
  const { evaluateLocalScenarioSemantics } = load('LocalGenUISemantics');
  const failed = evaluateLocalScenarioSemantics('tracker', 'root = Page([])');
  assert.equal(failed.result, 'failed');
  assert.match(failed.detail, /\$entries/);
  const passed = evaluateLocalScenarioSemantics('tracker', '$entries = []\nwhen = @Today()\nadd = @Append($entries, {})\nsample = Text("sample")\nclear = @Filter($entries, "sample", false)\nchart = Chart([])');
  assert.equal(passed.result, 'passed', passed.detail);
});

test('the generation parser accepts and validates the selected scenario', () => {
  const { assembleLocalGeneration } = load('LocalGenUIStreamParser');
  const accepted = assembleLocalGeneration(JSON.stringify({
    title: 'Water',
    scenario: 'tracker',
    source: 'root = Page([])'
  }), ['id', 'template']);
  assert.equal(accepted.ok, true, accepted.error);
  assert.equal(accepted.scenario, 'tracker');
  const rejected = assembleLocalGeneration(JSON.stringify({
    title: 'Water',
    scenario: 'not-a-pack',
    source: 'root = Page([])'
  }), ['id', 'template']);
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /scenario/);
});
