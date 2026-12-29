jest.mock('@expo/config-plugins', () => {
  const run = (mod) => (config, action) => {
    if (config.modRequest.mod !== mod) return config;
    return action(config);
  };
  return {
    withPodfile: run('podfile'),
    withPodfileProperties: run('podfileProperties'),
    withXcodeProject: run('xcodeproj'),
    IOSConfig: {
      Target: {
        TargetType: { APPLICATION: 'com.apple.product-type.application' },
        getNativeTargets: (project) => Object.entries(project.targets),
        isTargetOfType: (target, type) => target.productType === type,
      },
      XcodeUtils: {
        getBuildConfigurationsForListId: (project, listId) =>
          Object.entries(project.buildConfigurations[listId]),
      },
    },
  };
});

const withIos16DeploymentTarget = require('../plugins/withIos16DeploymentTarget');

const PODFILE = `require 'json'
podfile_properties = JSON.parse(File.read(File.join(__dir__, 'Podfile.properties.json'))) rescue {}
platform :ios, podfile_properties['ios.deploymentTarget'] || '16.4'
prepare_react_native_project!

target 'ZhihuMinusMinus' do
  use_expo_modules!
  post_install do |installer|
    react_native_post_install(installer)
  end
end
`;

function apply(mod, modResults) {
  return withIos16DeploymentTarget({
    modResults,
    modRequest: { platform: 'ios', mod },
  }).modResults;
}

function applyPodfile(contents) {
  return apply('podfile', { contents }).contents;
}

test('keeps autolinking platform at 16.4 and sets the Xcode app target to 16.0', () => {
  expect(
    apply('podfileProperties', {
      'ios.useFrameworks': 'static',
      'ios.deploymentTarget': '16.0',
    }),
  ).toEqual({ 'ios.useFrameworks': 'static', 'ios.deploymentTarget': '16.4' });

  const project = {
    targets: {
      app: {
        productType: 'com.apple.product-type.application',
        buildConfigurationList: 'cfg-app',
      },
      extension: {
        productType: 'com.apple.product-type.app-extension',
        buildConfigurationList: 'cfg-ext',
      },
    },
    buildConfigurations: {
      'cfg-app': {
        Debug: { buildSettings: { IPHONEOS_DEPLOYMENT_TARGET: '16.4' } },
        Release: { buildSettings: { IPHONEOS_DEPLOYMENT_TARGET: '16.4' } },
      },
      'cfg-ext': {
        Debug: { buildSettings: { IPHONEOS_DEPLOYMENT_TARGET: '16.4' } },
      },
    },
  };
  const updated = apply('xcodeproj', project);
  expect(
    updated.buildConfigurations['cfg-app'].Debug.buildSettings
      .IPHONEOS_DEPLOYMENT_TARGET,
  ).toBe('16.0');
  expect(
    updated.buildConfigurations['cfg-app'].Release.buildSettings
      .IPHONEOS_DEPLOYMENT_TARGET,
  ).toBe('16.0');
  expect(
    updated.buildConfigurations['cfg-ext'].Debug.buildSettings
      .IPHONEOS_DEPLOYMENT_TARGET,
  ).toBe('16.4');
});

test('lowers all pod targets to 16.0 while keeping the autolinking platform idempotently', () => {
  const result = applyPodfile(PODFILE);
  expect(result).toContain(
    "platform :ios, podfile_properties['ios.deploymentTarget'] || '16.4'",
  );
  expect(result).toContain('pre_install do |installer|');
  expect(result).toContain("Pod::Platform.new(:ios, '16.0')");
  expect(result).toContain(
    "build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '16.0'",
  );
  expect(result).toContain('react_native_post_install(installer)');
  expect(applyPodfile(result)).toEqual(result);
  expect(result.match(/pre_install do \|installer\|/g)).toHaveLength(1);
  expect(
    result.match(/@generated begin ios-pods-deployment-target/g),
  ).toHaveLength(1);
});
