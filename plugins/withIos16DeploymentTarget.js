const {
  IOSConfig,
  withPodfile,
  withPodfileProperties,
  withXcodeProject,
} = require('@expo/config-plugins');
const {
  mergeContents,
} = require('@expo/config-plugins/build/utils/generateCode');

const AUTOLINKING_PLATFORM = '16.4';
const MINIMUM_DEPLOYMENT_TARGET = '16.0';
const PLATFORM_ANCHOR =
  /^platform :ios, podfile_properties\['ios\.deploymentTarget'\]/;
const POST_INSTALL_ANCHOR = /post_install do \|installer\|/;

// Expo SDK 58 declares iOS 16.4 in its podspecs, but React Native 0.88 supports
// iOS 15.1, ExpoModulesCore's precompiled xcframework targets iOS 16.0, and the
// SDK 58 native sources guard 16.4-only APIs with #available. Align every pod
// target with the app's 16.0 deployment target so generated xcconfigs and object
// files can link into an iOS 16.0 app.
const PRE_INSTALL_SNIPPET = `pre_install do |installer|
  (installer.pod_targets + installer.aggregate_targets).each do |target|
    platform = target.platform
    next unless platform && platform.name == :ios
    if Gem::Version.new(platform.deployment_target.to_s) > Gem::Version.new('${MINIMUM_DEPLOYMENT_TARGET}')
      target.instance_variable_set(:@platform, Pod::Platform.new(:ios, '${MINIMUM_DEPLOYMENT_TARGET}'))
    end
  end
end`;

const POST_INSTALL_SNIPPET = `    installer.pods_project.targets.each do |pod_target|
      pod_target.build_configurations.each do |build_config|
        build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '${MINIMUM_DEPLOYMENT_TARGET}'
      end
    end`;

function updateXcodeDeploymentTarget(project, deploymentTarget) {
  const { Target, XcodeUtils } = IOSConfig;
  const targetBuildConfigListIds = Target.getNativeTargets(project)
    .filter(([, target]) =>
      Target.isTargetOfType(target, Target.TargetType.APPLICATION),
    )
    .map(([, target]) => target.buildConfigurationList);
  for (const buildConfigListId of targetBuildConfigListIds) {
    for (const [, configurations] of XcodeUtils.getBuildConfigurationsForListId(
      project,
      buildConfigListId,
    )) {
      const { buildSettings } = configurations;
      if (buildSettings?.IPHONEOS_DEPLOYMENT_TARGET) {
        buildSettings.IPHONEOS_DEPLOYMENT_TARGET = deploymentTarget;
      }
    }
  }
  return project;
}

function withIos16DeploymentTarget(config) {
  // expo-build-properties validates deploymentTarget >= 16.4 for SDK 58, so set
  // the native deployment target directly instead. Expo autolinking skips any
  // podspec requiring iOS 16.4 when the Podfile platform is lower, so keep the
  // Podfile platform at 16.4 to link all SDK 58 pods and lower the resolved pod
  // targets and the app target to 16.0 in pre_install / post_install / Xcode.
  config = withPodfileProperties(config, (podfileConfig) => {
    podfileConfig.modResults['ios.deploymentTarget'] = AUTOLINKING_PLATFORM;
    return podfileConfig;
  });

  config = withXcodeProject(config, (xcodeConfig) => {
    xcodeConfig.modResults = updateXcodeDeploymentTarget(
      xcodeConfig.modResults,
      MINIMUM_DEPLOYMENT_TARGET,
    );
    return xcodeConfig;
  });

  return withPodfile(config, (podfileConfig) => {
    let contents = podfileConfig.modResults.contents;

    contents = mergeContents({
      src: contents,
      newSrc: PRE_INSTALL_SNIPPET,
      tag: 'ios-16-deployment-target-pre-install',
      anchor: PLATFORM_ANCHOR,
      offset: 1,
      comment: '#',
    }).contents;

    contents = mergeContents({
      src: contents,
      newSrc: POST_INSTALL_SNIPPET,
      tag: 'ios-pods-deployment-target',
      anchor: POST_INSTALL_ANCHOR,
      offset: 1,
      comment: '#',
    }).contents;

    podfileConfig.modResults.contents = contents;
    return podfileConfig;
  });
}

module.exports = withIos16DeploymentTarget;
