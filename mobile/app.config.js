// Local Personal Team builds cannot sign the APNs entitlement. Production
// capability is explicitly selected by the signing pipeline, never by JS.
module.exports = ({ config }) => {
  const mode = process.env.VSPOMIN_APNS_ENV;
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  if (mode && !["development","production"].includes(mode)) throw Error("Invalid VSPOMIN_APNS_ENV");
  return {
    ...config,
    plugins: [
      ...config.plugins,
      ["expo-notifications", {
        defaultChannel: "vspomin",
        enableRemoteNotifications: Boolean(mode),
        ...(mode ? {mode} : {}),
      }],
    ],
    android: {...config.android, ...(googleServicesFile ? {googleServicesFile} : {})},
    extra: {...config.extra, fcmConfigured: Boolean(googleServicesFile), apnsMode: mode || null},
  };
};
