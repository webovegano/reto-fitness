// Android 11+ esconde otras apps salvo que se declaren en <queries>.
// Sin esto, el botón "Abrir Garmin Connect" no la encuentra y manda a Play Store.
const { withAndroidManifest } = require('expo/config-plugins');

const PACKAGES = ['com.garmin.android.apps.connectmobile'];

module.exports = function withGarminQuery(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.queries = manifest.queries || [{}];
    const q = manifest.queries[0];
    q.package = q.package || [];
    for (const name of PACKAGES) {
      if (!q.package.some((p) => p.$?.['android:name'] === name)) {
        q.package.push({ $: { 'android:name': name } });
      }
    }
    return cfg;
  });
};
