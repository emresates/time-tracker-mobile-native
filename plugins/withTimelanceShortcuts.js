/* global __dirname */
// Siri, Shortcuts and the Control Center control (iOS).
//
// - App target (iOS 17+): the App Intents (plugins/shortcuts/TimelanceShared.swift + TimelanceIntents.swift) and their
//   Turkish strings (Localizable.xcstrings for intent titles, AppShortcuts.xcstrings for Siri phrases).
// - Widget extension (created by expo-widgets): the control (TimelanceControl.swift) and the shared code are appended
//   to its index.swift, which is already compiled in that target, and the control is added to its widget bundle.
//
// List this plugin BEFORE 'expo-widgets' in app.config.ts: mods of earlier plugins run later, and the widget
// extension's files must exist (expo-widgets rewrites them on every prebuild) before they are patched here.
const fs = require('fs');
const path = require('path');
const { IOSConfig, withDangerousMod, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

const SOURCE = path.join(__dirname, 'shortcuts');
const APP_SOURCES = ['TimelanceShared.swift', 'TimelanceIntents.swift'];
const APP_RESOURCES = ['Localizable.xcstrings', 'AppShortcuts.xcstrings'];
const WIDGET_TARGET = 'ExpoWidgetsTarget';
const MIN_IOS = '17.0';
const MARKER = '// Timelance shortcuts (plugins/withTimelanceShortcuts.js)';

const read = file => fs.readFileSync(path.join(SOURCE, file), 'utf8');
const imports = text => text.split('\n').filter(line => line.startsWith('import '));
const withoutImports = text => text.split('\n').filter(line => !line.startsWith('import ')).join('\n');

function patchWidgetIndex(indexPath) {
  let source = fs.readFileSync(indexPath, 'utf8');
  if (source.includes(MARKER)) return;
  const bundled = source.replace(/^(\s*)WidgetLiveActivity\(\)$/m,
    (line, indent) => `${line}\n${indent}if #available(iOS 18.0, *) {\n${indent}  TimelanceTimerControl()\n${indent}}`);
  if (bundled === source) throw new Error(`withTimelanceShortcuts: could not find the widget bundle in ${indexPath}`);
  source = bundled;
  const extra = [read('TimelanceShared.swift'), read('TimelanceControl.swift')];
  const existing = new Set(imports(source));
  const missing = [...new Set(extra.flatMap(imports))].filter(line => !existing.has(line));
  source = [...missing, source].join('\n');
  source += `\n${MARKER}\n${extra.map(withoutImports).join('\n')}`;
  fs.writeFileSync(indexPath, source);
}

module.exports = function withTimelanceShortcuts(config) {
  // The app speaks English and Turkish: Siri phrases and intent titles are localized, and iOS offers a per-app language.
  config = withInfoPlist(config, mod => {
    mod.modResults.CFBundleLocalizations = ['en', 'tr'];
    return mod;
  });

  config = withDangerousMod(config, ['ios', async mod => {
    const iosRoot = mod.modRequest.platformProjectRoot;
    const projectName = IOSConfig.XcodeUtils.getProjectName(mod.modRequest.projectRoot);
    for (const file of [...APP_SOURCES, ...APP_RESOURCES]) {
      fs.copyFileSync(path.join(SOURCE, file), path.join(iosRoot, projectName, file));
    }
    const indexPath = path.join(iosRoot, WIDGET_TARGET, 'index.swift');
    if (fs.existsSync(indexPath)) patchWidgetIndex(indexPath);
    return mod;
  }]);

  config = withXcodeProject(config, mod => {
    const project = mod.modResults;
    const projectName = IOSConfig.XcodeUtils.getProjectName(mod.modRequest.projectRoot);
    for (const file of APP_SOURCES) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${projectName}/${file}`, groupName: projectName, project });
    }
    for (const file of APP_RESOURCES) {
      IOSConfig.XcodeUtils.addResourceFileToGroup({ filepath: `${projectName}/${file}`, groupName: projectName, project, isBuildFile: true });
    }
    project.addKnownRegion('tr');
    // AppShortcuts.xcstrings (localized Siri phrases) needs iOS 17, like the widgets (expo-widgets: iOS 17).
    const app = project.getTarget('com.apple.product-type.application');
    for (const [, buildConfig] of IOSConfig.XcodeUtils.getBuildConfigurationsForListId(project, app.target.buildConfigurationList)) {
      buildConfig.buildSettings.IPHONEOS_DEPLOYMENT_TARGET = MIN_IOS;
    }
    return mod;
  });

  return config;
};
