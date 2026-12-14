module.exports = ({ config }) => {
  return {
    ...config,
    plugins: [
      ...(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ? [[
        '@react-native-google-signin/google-signin',
        { iosUrlScheme: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID.split('.').reverse().join('.') },
      ]] : []),
      "expo-sqlite",
      "expo-router",
      [
        "expo-splash-screen",
        {
          image: "./assets/images/splash-icon.png",
          imageWidth: 200,
          resizeMode: "contain",
          backgroundColor: "#ffffff",
          dark: {
            backgroundColor: "#000000",
          },
        },
      ],
      [
        "react-native-google-mobile-ads",
        {
          androidAppId: "ca-app-pub-5942901200629242~1274274321",
          iosAppId: "ca-app-pub-5942901200629242~1274274321",
        },
      ],
      "./plugins/withAndroidManifestFix",
      "./plugins/withWorkManagerProguardFix",
      "./plugins/withSQLiteFix",
      "expo-video",
      [
        "expo-audio",
        {
          microphonePermission: "Permitir o uso do microfone para gravar sua voz nos hinos da Harpa.",
          enableBackgroundPlayback: true,
        },
      ],
    ],
  };
};
