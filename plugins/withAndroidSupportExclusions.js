const { createRunOncePlugin, withAppBuildGradle } = require('@expo/config-plugins');

const PLUGIN_NAME = 'with-android-support-exclusions';
const PLUGIN_VERSION = '1.0.0';

const INJECTION_BLOCK = `
configurations.configureEach {
    // Prevent legacy support libraries from older dependencies (e.g. @react-native-voice/voice)
    // from conflicting with AndroidX artifacts used by Expo/RN.
    exclude group: "com.android.support"
}
`;

function withAndroidSupportExclusions(config) {
  return withAppBuildGradle(config, (config) => {
    if (config.modResults.language !== 'groovy') {
      return config;
    }

    if (config.modResults.contents.includes('exclude group: "com.android.support"')) {
      return config;
    }

    const anchor = '\nandroid {';
    if (!config.modResults.contents.includes(anchor)) {
      throw new Error(`${PLUGIN_NAME}: could not find android block in app/build.gradle`);
    }

    config.modResults.contents = config.modResults.contents.replace(anchor, `${INJECTION_BLOCK}${anchor}`);
    return config;
  });
}

module.exports = createRunOncePlugin(withAndroidSupportExclusions, PLUGIN_NAME, PLUGIN_VERSION);
